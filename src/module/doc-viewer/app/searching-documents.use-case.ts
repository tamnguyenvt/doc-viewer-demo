import { ApplicationService, type FaultDTOs, type ForReportingProgress } from "../../shared/module";
import { CachingSourcePolicy } from "../domain/models/caching-source/caching-source-policy.value-object";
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
import type { VehicleDocumentMetadata } from "../domain/models/vehicle-document/vehicle-document-metadata.value-object";
import { Vin } from "../domain/models/vehicle-document/vin.value-object";
import { DocViewerDTOs, type SearchingDocumentsUseCase } from "./port/in/searching-documents.port";
import type { ForFetchingSaleApi } from "./port/out/fetching-sale-api.port";
import type { ForFetchingServiceSystemApi } from "./port/out/fetching-service-system-api.port";
import type { ForManagingVehicleDocumentCache } from "./port/out/managing-vehicle-document-cache.port";
import type { ForReadingClock } from "./port/out/reading-clock.port";

/** A source system a search asks: how it is asked, how its answers are cached, the adapter's fetch of a VIN's raw documents, and the factories reading each into the domain, as fetched and as cached. */
type SourceFetcher = {
  sourceSystem: SourceSystem;
  fetchPolicy: FetchingSourcePolicy;
  cachePolicy: CachingSourcePolicy;
  fetch: (vin: string) => Promise<unknown[]>;
  factory: (
    rawDocument: unknown,
    fetchingMetadata: Pick<VehicleDocumentMetadata, "fetchedAt" | "fromCache">,
  ) => VehicleDocumentList["documents"][number];
  cachedDocumentFactory: (rawCachedDocument: unknown) => VehicleDocumentList["documents"][number];
};

export class SearchingDocuments extends ApplicationService implements SearchingDocumentsUseCase {
  readonly #saleApi: ForFetchingSaleApi;
  readonly #serviceSystemApi: ForFetchingServiceSystemApi;
  readonly #sourceCacheRepository: ForManagingVehicleDocumentCache;
  readonly #clock: ForReadingClock;

  constructor({
    saleApi,
    serviceSystemApi,
    sourceCacheRepository,
    clock,
    reporter,
  }: {
    saleApi: ForFetchingSaleApi;
    serviceSystemApi: ForFetchingServiceSystemApi;
    sourceCacheRepository: ForManagingVehicleDocumentCache;
    clock: ForReadingClock;
    reporter: ForReportingProgress;
  }) {
    super(reporter);
    this.#saleApi = saleApi;
    this.#serviceSystemApi = serviceSystemApi;
    this.#sourceCacheRepository = sourceCacheRepository;
    this.#clock = clock;
  }

  /** The source systems a search asks, each with its fetch policy, its adapter's fetch and its factory; a source system added here is asked by every search. */
  #prepareSources(): readonly SourceFetcher[] {
    return [
      {
        sourceSystem: SourceSystem.SALES,
        fetchPolicy: new FetchingSourcePolicy(),
        cachePolicy: new CachingSourcePolicy(),
        fetch: this.#saleApi.fetchVehicleDocuments.bind(this.#saleApi),
        factory: SaleDocumentFactory.create,
        cachedDocumentFactory: SaleDocumentFactory.createFromCache,
      },
      {
        sourceSystem: SourceSystem.SERVICE,
        fetchPolicy: new FetchingSourcePolicy(),
        cachePolicy: new CachingSourcePolicy(),
        fetch: this.#serviceSystemApi.fetchVehicleRecords.bind(this.#serviceSystemApi),
        factory: ServiceRecordFactory.create,
        cachedDocumentFactory: ServiceRecordFactory.createFromCache,
      },
    ];
  }

  searchDocuments(vinText: string): Promise<DocViewerDTOs.VehicleDocumentList | FaultDTOs.Fault> {
    return this.answerWithFaultDTO(async () => {
      const vin = Vin.of(vinText);
      const sourceAnswers = await Promise.all(
        this.#prepareSources().map((sourceFetcher) =>
          this.#awaitSourceAnswer(
            vin,
            sourceFetcher,
            this.#fetchSourceDocuments(vin, sourceFetcher),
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

  /** The source system's documents for the VIN, fetched now; their cache is written without the search waiting for it, even when the answer comes too late for this search (NOTE-008). */
  async #fetchSourceDocuments(
    vin: Vin,
    { sourceSystem, cachePolicy, fetch, factory }: SourceFetcher,
  ): Promise<VehicleDocumentList["documents"]> {
    const rawDocuments = await fetch(vin.value);
    const fetchedAt = this.#clock.readCurrentTime();
    const vehicleDocuments = rawDocuments.map((rawDocument) =>
      factory(rawDocument, { fetchedAt, fromCache: false }),
    );
    this.#sourceCacheRepository
      .storeSourceCache(
        { sourceSystem, vin, vehicleDocuments },
        // counted from the fetch, not the write, so no cache is served past its lifetime
        new Date(fetchedAt.getTime() + cachePolicy.cacheLifetimeMs),
      )
      .catch((storeError: unknown) =>
        this.reportProblem(
          storeError instanceof Error ? storeError : new Error(String(storeError)),
        ),
      );
    return vehicleDocuments;
  }

  /** The source system's documents as `sourceAnswer` — fetched now, else its cache — or why it yields none as `faultAnswer`: it failed, answered with what cannot be read, or not within the deadline, whose late answer is then ignored, or could not be fetched for any other fault, which only the internal log tells apart. */
  async #awaitSourceAnswer(
    vin: Vin,
    sourceFetcher: SourceFetcher,
    sourceDocumentsPromise: Promise<VehicleDocumentList["documents"]>,
  ): Promise<
    | { sourceSystem: SourceSystem; sourceAnswer: VehicleDocumentList["documents"] }
    | { sourceSystem: SourceSystem; faultAnswer: UnavailableSourceFault }
  > {
    const { sourceSystem, fetchPolicy } = sourceFetcher;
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
      // only the use case's own fault is told apart; any other is for the internal log
      let unavailableReasonText = "could not be fetched";
      if (sourceError instanceof LateSourceAnswerFault) {
        unavailableReasonText = `did not answer within ${fetchPolicy.answerDeadlineMs / 1_000} seconds`;
      }
      this.reportProblem(
        sourceError instanceof Error ? sourceError : new Error(String(sourceError)),
      );
      const cachedVehicleDocuments = await this.#loadCachedDocuments(vin, sourceFetcher);
      if (cachedVehicleDocuments !== undefined) {
        return { sourceSystem, sourceAnswer: cachedVehicleDocuments };
      }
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

  /** The documents of the source system's cache for the VIN, each from the cache with the time it was fetched; none where no cache is kept — the cache expires with its lifetime — or it cannot be read. */
  async #loadCachedDocuments(
    vin: Vin,
    { sourceSystem, cachedDocumentFactory }: SourceFetcher,
  ): Promise<VehicleDocumentList["documents"] | undefined> {
    try {
      const rawCachedDocuments = await this.#sourceCacheRepository.loadSourceCache(
        sourceSystem,
        vin,
      );
      if (rawCachedDocuments === undefined) {
        return undefined;
      }
      if (!Array.isArray(rawCachedDocuments)) {
        throw new MalformedSourceDocumentFault({
          message: `The cache of the ${sourceSystem.title} holds no list of documents.`,
          fix: "Check what is written to the cache of the source systems' last answers.",
        });
      }
      return rawCachedDocuments.map((rawCachedDocument: unknown) =>
        cachedDocumentFactory(rawCachedDocument),
      );
    } catch (loadError) {
      this.reportProblem(loadError instanceof Error ? loadError : new Error(String(loadError)));
      return undefined;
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
        metadata: {
          source: vehicleDocument.metadata.source.name,
          id: vehicleDocument.metadata.id,
          type: vehicleDocument.metadata.type,
          title: vehicleDocument.metadata.title,
          fetchedAt: vehicleDocument.metadata.fetchedAt.toISOString(),
          url: vehicleDocument.metadata.url,
          ...(vehicleDocument.metadata.fromCache && { fromCache: true as const }),
        },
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
