import { type CircuitBreaker, CircuitBreakerFactory } from "../../shared/lib/circuit-breaker.lib";
import { ApplicationService, type FaultDTOs, type ForReportingProgress } from "../../shared/module";
import { CachingSourcePolicy } from "../domain/models/caching-source/caching-source-policy.value-object";
import {
  FailedSharedSourceRequestFault,
  LateSourceAnswerFault,
  MalformedSourceDocumentFault,
  OpenSourceBreakerFault,
  UnavailableSourceFault,
  UnavailableSourcesFault,
} from "../domain/models/doc-viewer.fault";
import { FetchingSourcePolicy } from "../domain/models/fetching-source/fetching-source-policy.value-object";
import { SourceBreakerPolicy } from "../domain/models/source-breaker/source-breaker-policy.value-object";
import { SourceSystem } from "../domain/models/vehicle-document/source-system.value-object";
import { VehicleDocumentFactory } from "../domain/models/vehicle-document/vehicle-document.factory";
import { VehicleDocumentList } from "../domain/models/vehicle-document/vehicle-document-list";
import { Vin } from "../domain/models/vehicle-document/vin.value-object";
import { DocViewerDTOs, type SearchingDocumentsUseCase } from "./port/in/searching-documents.port";
import type { ForFetchingSaleApi } from "./port/out/fetching-sale-api.port";
import type { ForFetchingServiceSystemApi } from "./port/out/fetching-service-system-api.port";
import type { RawSourceDocument } from "./port/out/fetching-source-api.port";
import {
  FailedSourceRequestLockFault,
  type ForLockingSourceRequest,
  SourceRequestEnding,
  type SourceRequestLock,
  SourceRequestLockHolder,
} from "./port/out/locking-source-request.port";
import type { ForManagingVehicleDocumentCache } from "./port/out/managing-vehicle-document-cache.port";
import type { ForReadingClock } from "./port/out/reading-clock.port";

/** A source system a search asks: how it is asked, how long its API is given to answer a request, how its answers are cached, this instance's circuit breaker of it, and the adapter's fetch of a VIN's documents, each as every source system's document is handed over. */
type SourceFetcher = {
  sourceSystem: SourceSystem;
  fetchPolicy: FetchingSourcePolicy;
  requestTimeoutMs: number;
  cachePolicy: CachingSourcePolicy;
  sourceCircuitBreaker: CircuitBreaker;
  fetch: (vin: string) => Promise<RawSourceDocument[]>;
};

export class SearchingDocuments extends ApplicationService implements SearchingDocumentsUseCase {
  readonly #saleApi: ForFetchingSaleApi;
  readonly #serviceSystemApi: ForFetchingServiceSystemApi;
  readonly #sourceCacheRepository: ForManagingVehicleDocumentCache;
  readonly #sourceRequestLock: ForLockingSourceRequest;
  readonly #clock: ForReadingClock;
  /** This instance's circuit breaker of each source system, made the first time it is asked for, its state and trial its own alone. */
  readonly #sourceCircuitBreakerFactory: CircuitBreakerFactory;

  constructor({
    saleApi,
    serviceSystemApi,
    sourceCacheRepository,
    sourceRequestLock,
    clock,
    reporter,
  }: {
    saleApi: ForFetchingSaleApi;
    serviceSystemApi: ForFetchingServiceSystemApi;
    sourceCacheRepository: ForManagingVehicleDocumentCache;
    sourceRequestLock: ForLockingSourceRequest;
    clock: ForReadingClock;
    reporter: ForReportingProgress;
  }) {
    super(reporter);
    this.#saleApi = saleApi;
    this.#serviceSystemApi = serviceSystemApi;
    this.#sourceCacheRepository = sourceCacheRepository;
    this.#sourceRequestLock = sourceRequestLock;
    this.#clock = clock;
    // each source's breaker is this instance's alone, reported once as it opens
    this.#sourceCircuitBreakerFactory = new CircuitBreakerFactory(new SourceBreakerPolicy(), {
      onCircuitBreakerOpened: (sourceKey) => {
        // the source system whose breaker opened, among those a search asks
        const openedSourceSystem = this.#prepareSources().find(
          ({ sourceSystem }) => sourceSystem.name === sourceKey,
        )?.sourceSystem;
        if (openedSourceSystem === undefined) {
          return;
        }
        this.reportProblem(
          new OpenSourceBreakerFault({
            message: `The ${openedSourceSystem.title} is not asked for a while: its last requests failed.`,
            fix: `Check why the ${openedSourceSystem.title} keeps failing.`,
          }),
        );
      },
    });
  }

  /** The source systems a search asks, each with its fetch policy and its adapter's fetch; a source system added here is asked by every search. */
  #prepareSources(): readonly SourceFetcher[] {
    return [
      {
        sourceSystem: SourceSystem.SALES,
        fetchPolicy: new FetchingSourcePolicy(),
        requestTimeoutMs: this.#saleApi.requestTimeoutMs,
        cachePolicy: new CachingSourcePolicy(),
        sourceCircuitBreaker: this.#sourceCircuitBreakerFactory.findOrCreateCircuitBreaker(
          SourceSystem.SALES.name,
        ),
        fetch: this.#saleApi.fetchVehicleDocuments.bind(this.#saleApi),
      },
      {
        sourceSystem: SourceSystem.SERVICE,
        fetchPolicy: new FetchingSourcePolicy(),
        requestTimeoutMs: this.#serviceSystemApi.requestTimeoutMs,
        cachePolicy: new CachingSourcePolicy(),
        sourceCircuitBreaker: this.#sourceCircuitBreakerFactory.findOrCreateCircuitBreaker(
          SourceSystem.SERVICE.name,
        ),
        fetch: this.#serviceSystemApi.fetchVehicleRecords.bind(this.#serviceSystemApi),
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

  /** The source system's documents for the VIN: none while its breaker is open after failing again and again (DOCVIEWER-FR-026); of the request to it on its way, read from the cache once it is answered, where another search sent one (DOCVIEWER-FR-025), else fetched now; the searches waiting on it are told once its cache is written, and the search does not wait for that write, even when the answer comes too late for it (NOTE-008). */
  async #fetchSourceDocuments(
    vin: Vin,
    sourceFetcher: SourceFetcher,
  ): Promise<VehicleDocumentList["documents"]> {
    const { sourceSystem, fetchPolicy, cachePolicy, fetch, sourceCircuitBreaker } = sourceFetcher;
    // a search locks again only until the time it waits for the source system is over (DOCVIEWER-FR-009)
    const searchDeadlineAt = new Date(
      this.#clock.readCurrentTime().getTime() + fetchPolicy.answerDeadlineMs,
    );
    let heldSourceRequestLock = await this.#lockSourceRequest(vin, sourceFetcher);
    while (heldSourceRequestLock?.holder === SourceRequestLockHolder.others) {
      let sourceRequestEnding: SourceRequestEnding | undefined;
      try {
        // the deadline counts from when the request was sent, not from when this search came
        sourceRequestEnding = await this.#sourceRequestLock.waitForSourceRequest(
          heldSourceRequestLock,
          new Date(heldSourceRequestLock.lockedAt.getTime() + fetchPolicy.answerDeadlineMs),
        );
      } catch (waitError) {
        if (!(waitError instanceof FailedSourceRequestLockFault)) {
          throw waitError;
        }
        // the lock out of reach while waiting costs the search its sharing, never its answer
        this.reportProblem(waitError);
        heldSourceRequestLock = undefined;
        break;
      }
      if (sourceRequestEnding === undefined) {
        throw new LateSourceAnswerFault({
          message: `The ${sourceSystem.title} did not answer within ${fetchPolicy.answerDeadlineMs / 1_000} seconds of the request another search sent.`,
          fix: `Check why the ${sourceSystem.title} is slow to answer.`,
        });
      }
      if (sourceRequestEnding === SourceRequestEnding.failed) {
        throw new FailedSharedSourceRequestFault({
          message: `The request to the ${sourceSystem.title} another search sent failed.`,
          fix: `Check why the ${sourceSystem.title} fails; the search that sent it reported why.`,
        });
      }
      if (sourceRequestEnding === SourceRequestEnding.answered) {
        const answeredVehicleDocuments = await this.#loadCachedDocuments(vin, sourceFetcher, false);
        if (answeredVehicleDocuments === undefined) {
          throw new FailedSharedSourceRequestFault({
            message: `The ${sourceSystem.title} answered the request another search sent, but its cache could not be read.`,
            fix: "Check that the cache of the source systems' last answers can be reached.",
          });
        }
        return answeredVehicleDocuments;
      }
      // it ended before this search listened: no request is on its way now, so it is locked again,
      // unless the search has waited all its time, so the loop ends
      if (this.#clock.readCurrentTime() >= searchDeadlineAt) {
        throw new LateSourceAnswerFault({
          message: `The ${sourceSystem.title} did not answer within ${fetchPolicy.answerDeadlineMs / 1_000} seconds: each request another search sent ended before this search heard it.`,
          fix: `Check why the ${sourceSystem.title} is slow to answer.`,
        });
      }
      heldSourceRequestLock = await this.#lockSourceRequest(vin, sourceFetcher);
    }
    let vehicleDocuments: VehicleDocumentList["documents"];
    let fetchedAt: Date;
    try {
      // the breaker lets the request through, closed or as its one trial, and counts how it ends,
      // past the time the search waits for it, up to its API's timeout
      ({ vehicleDocuments, fetchedAt } = await sourceCircuitBreaker.execute(async () => {
        const rawSourceDocuments = await fetch(vin.value);
        return {
          fetchedAt: this.#clock.readCurrentTime(),
          vehicleDocuments: rawSourceDocuments.map((rawSourceDocument) =>
            VehicleDocumentFactory.create(rawSourceDocument, sourceSystem, false),
          ),
        };
      }));
    } catch (sourceError) {
      this.#unlockSourceRequest(heldSourceRequestLock, false);
      throw sourceError;
    }
    this.#sourceCacheRepository
      .storeSourceCache(
        { sourceSystem, vin, vehicleDocuments },
        // counted from the fetch, not the write, so no cache is served past its lifetime
        new Date(fetchedAt.getTime() + cachePolicy.cacheLifetimeMs),
      )
      // the searches waiting read the cache, so they are told it is answered only once it is written
      .then(
        () => this.#unlockSourceRequest(heldSourceRequestLock, true),
        (storeError: unknown) => {
          this.reportProblem(
            storeError instanceof Error ? storeError : new Error(String(storeError)),
          );
          this.#unlockSourceRequest(heldSourceRequestLock, false);
        },
      );
    return vehicleDocuments;
  }

  /** Locks the request to the source system for the VIN, on its way until its API's own timeout drops it; none where the lock cannot be reached, the search then sending its own request. */
  #lockSourceRequest(
    vin: Vin,
    { sourceSystem, requestTimeoutMs }: SourceFetcher,
  ): Promise<SourceRequestLock | undefined> {
    return this.#sourceRequestLock
      .lockSourceRequest(
        `${sourceSystem.name}:${vin.value}`,
        new Date(this.#clock.readCurrentTime().getTime() + requestTimeoutMs),
      )
      .catch((lockError: unknown) => {
        this.reportProblem(lockError instanceof Error ? lockError : new Error(String(lockError)));
        return undefined;
      });
  }

  /** Frees the lock this search holds, telling the searches waiting on it whether its request was answered, without waiting for it; a request not locked has none waiting. */
  #unlockSourceRequest(
    heldSourceRequestLock: SourceRequestLock | undefined,
    isAnswered: boolean,
  ): void {
    if (heldSourceRequestLock?.holder !== SourceRequestLockHolder.me) {
      return;
    }
    this.#sourceRequestLock
      .unlockSourceRequest(heldSourceRequestLock, isAnswered)
      .catch((unlockError: unknown) =>
        this.reportProblem(
          unlockError instanceof Error ? unlockError : new Error(String(unlockError)),
        ),
      );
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
      const cachedVehicleDocuments = await this.#loadCachedDocuments(vin, sourceFetcher, true);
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

  /** The documents of the source system's cache for the VIN, each with the time it was fetched, marked as from the cache where `isFromCache` — not where its source system has just answered with them; none where no cache is kept — the cache expires with its lifetime — or it cannot be read. */
  async #loadCachedDocuments(
    vin: Vin,
    { sourceSystem }: SourceFetcher,
    isFromCache: boolean,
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
        VehicleDocumentFactory.create(rawCachedDocument, sourceSystem, isFromCache),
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
        },
        ...(vehicleDocument.fromCache && { fromCache: true as const }),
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
