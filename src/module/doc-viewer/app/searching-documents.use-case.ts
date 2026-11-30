import { ApplicationService, type FaultDTOs, type ForReportingProgress } from "../../shared/module";
import {
  LateSourceAnswerFault,
  MalformedSourceDocumentFault,
  UnavailableSourceFault,
  UnavailableSourcesFault,
} from "../domain/models/doc-viewer.fault";
import { FetchingSourcePolicy } from "../domain/models/fetching-source/fetching-source-policy.value-object";
import { SaleDocumentFactory } from "../domain/models/vehicle-document/sale-document.factory";
import { ServiceRecordFactory } from "../domain/models/vehicle-document/service-record.factory";
import { SourceSystem } from "../domain/models/vehicle-document/source-system.value-object";
import { VehicleDocumentList } from "../domain/models/vehicle-document/vehicle-document-list";
import { Vin } from "../domain/models/vehicle-document/vin.value-object";
import { DocViewerDTOs, type SearchingDocumentsUseCase } from "./port/in/searching-documents.port";
import {
  FailedSourceApiFault,
  type ForFetchingSaleApi,
  MalformedSourceApiAnswerFault,
} from "./port/out/fetching-sale-api.port";
import type { ForFetchingServiceSystemApi } from "./port/out/fetching-service-system-api.port";

/** A source system a search asks: how it is asked, the adapter's fetch of a VIN's raw documents, and the factory reading each into the domain. */
type SourceFetcher = {
  sourceSystem: SourceSystem;
  fetchPolicy: FetchingSourcePolicy;
  fetch: (vin: string) => Promise<unknown[]>;
  factory: (rawDocument: unknown) => VehicleDocumentList["documents"][number];
};

export class SearchingDocuments extends ApplicationService implements SearchingDocumentsUseCase {
  readonly #saleApi: ForFetchingSaleApi;
  readonly #serviceSystemApi: ForFetchingServiceSystemApi;

  constructor({
    saleApi,
    serviceSystemApi,
    reporter,
  }: {
    saleApi: ForFetchingSaleApi;
    serviceSystemApi: ForFetchingServiceSystemApi;
    reporter: ForReportingProgress;
  }) {
    super(reporter);
    this.#saleApi = saleApi;
    this.#serviceSystemApi = serviceSystemApi;
  }

  /** The source systems a search asks, each with its fetch policy, its adapter's fetch and its factory; a source system added here is asked by every search. */
  #prepareSources(): readonly SourceFetcher[] {
    return [
      {
        sourceSystem: SourceSystem.SALES,
        fetchPolicy: new FetchingSourcePolicy(),
        fetch: this.#saleApi.fetchVehicleDocuments.bind(this.#saleApi),
        factory: SaleDocumentFactory.create,
      },
      {
        sourceSystem: SourceSystem.SERVICE,
        fetchPolicy: new FetchingSourcePolicy(),
        fetch: this.#serviceSystemApi.fetchVehicleRecords.bind(this.#serviceSystemApi),
        factory: ServiceRecordFactory.create,
      },
    ];
  }

  searchDocuments(vinText: string): Promise<DocViewerDTOs.VehicleDocumentList | FaultDTOs.Fault> {
    return this.answerWithFaultDTO(async () => {
      const vin = Vin.of(vinText);
      const sourceAnswers = await Promise.all(
        this.#prepareSources().map(({ sourceSystem, fetchPolicy, fetch, factory }) =>
          this.#awaitSourceAnswer(
            sourceSystem,
            fetchPolicy,
            fetch(vin.value).then((rawDocuments) =>
              rawDocuments.map((rawDocument) => factory(rawDocument)),
            ),
          ),
        ),
      );
      const faultAnswers = sourceAnswers.filter(
        (sourceSystemAnswer) => "faultAnswer" in sourceSystemAnswer,
      );
      const goodAnswers = sourceAnswers.filter(
        (sourceSystemAnswer) => "sourceAnswer" in sourceSystemAnswer,
      );
      if (goodAnswers.length === 0) {
        throw new UnavailableSourcesFault({
          message: `None of the source systems yields documents for this VIN: ${faultAnswers
            .map(({ sourceSystem }) => `the ${sourceSystem.title}`)
            .join(", ")}.`,
          fix: "Try again in a moment; if it keeps failing, tell whoever runs the Document Viewer.",
          internal: false,
        });
      }
      return this.#vehicleDocumentListDTOOf(
        VehicleDocumentList.of(
          vin,
          goodAnswers.flatMap(({ sourceAnswer }) => sourceAnswer),
        ),
        Object.fromEntries(
          faultAnswers.map(
            ({ sourceSystem, faultAnswer }) => [sourceSystem.name, faultAnswer] as const,
          ),
        ),
      );
    });
  }

  /** The source system's documents as `sourceAnswer`, or why it yields none as `faultAnswer`: it failed, answered with what cannot be read, or not within the deadline, whose late answer is then ignored. */
  async #awaitSourceAnswer(
    sourceSystem: SourceSystem,
    fetchPolicy: FetchingSourcePolicy,
    sourceDocumentsPromise: Promise<VehicleDocumentList["documents"]>,
  ): Promise<
    | { sourceSystem: SourceSystem; sourceAnswer: VehicleDocumentList["documents"] }
    | { sourceSystem: SourceSystem; faultAnswer: UnavailableSourceFault }
  > {
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      return {
        sourceSystem,
        sourceAnswer: await Promise.race([
          sourceDocumentsPromise,
          new Promise<never>((_resolve, reject) => {
            deadlineTimer = setTimeout(
              () =>
                reject(
                  new LateSourceAnswerFault({
                    message: `The ${sourceSystem.title} did not answer within ${fetchPolicy.answerDeadlineMs / 1_000} seconds.`,
                    fix: `Check why the ${sourceSystem.title} is slow to answer.`,
                  }),
                ),
              fetchPolicy.answerDeadlineMs,
            );
          }),
        ]),
      };
    } catch (sourceError) {
      const unavailableReasonText =
        sourceError instanceof LateSourceAnswerFault
          ? `did not answer within ${fetchPolicy.answerDeadlineMs / 1_000} seconds`
          : sourceError instanceof FailedSourceApiFault
            ? "could not be reached, or answered with an error"
            : sourceError instanceof MalformedSourceApiAnswerFault ||
                sourceError instanceof MalformedSourceDocumentFault
              ? "answered with something that cannot be read as documents"
              : undefined;
      if (unavailableReasonText === undefined) {
        throw sourceError;
      }
      this.reportProblem(sourceError as Error);
      return {
        sourceSystem,
        faultAnswer: new UnavailableSourceFault({
          message: `The ${sourceSystem.title} ${unavailableReasonText}.`,
          fix: "Try again in a moment; the other source system's documents are still listed.",
          internal: false,
        }),
      };
    } finally {
      clearTimeout(deadlineTimer);
    }
  }

  #vehicleDocumentListDTOOf(
    vehicleDocumentList: VehicleDocumentList,
    unavailableSourceFaultBySourceName: Partial<
      Record<SourceSystem["name"], UnavailableSourceFault>
    >,
  ): DocViewerDTOs.VehicleDocumentList {
    const unavailableSourceFaultEntries = Object.entries(unavailableSourceFaultBySourceName);
    return DocViewerDTOs.VehicleDocumentList.of({
      vin: vehicleDocumentList.vin.value,
      documents: vehicleDocumentList.documents.map((vehicleDocument) => ({
        source: vehicleDocument.source.name,
        id: vehicleDocument.id,
        type: vehicleDocument.type,
        title: vehicleDocument.title,
        date: vehicleDocument.date.toISOString(),
        url: vehicleDocument.url,
        content: { ...vehicleDocument.content },
      })),
      ...(unavailableSourceFaultEntries.length > 0 && {
        unavailableSources: Object.fromEntries(
          unavailableSourceFaultEntries.map(([sourceName, unavailableSourceFault]) => [
            sourceName,
            {
              name: unavailableSourceFault.name,
              message: unavailableSourceFault.message,
              fix: unavailableSourceFault.fix,
            },
          ]),
        ),
      }),
    });
  }
}
