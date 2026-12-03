import { type CircuitBreaker, MemoizedCircuitBreakers } from "../../shared/lib/circuit-breaker.lib";
import { ApplicationService, type FaultDTOs, type ForReportingProgress } from "../../shared/module";
import { CachingSourcePolicy } from "../domain/models/caching-source/caching-source-policy.value-object";
import {
  FailedSharedSourceRequestFault,
  InvalidVinFault,
  LateSourceAnswerFault,
  MalformedSourceDocumentFault,
  OpenSourceBreakerFault,
  UnavailableSourceFault,
  UnavailableSourcesFault,
} from "../domain/models/doc-viewer.fault";
import { FetchingSourcePolicy } from "../domain/models/fetching-source/fetching-source-policy.value-object";
import { SearchDurationMetric, SearchResultMetric } from "../domain/models/metrics/search-metric";
import { SearchResult } from "../domain/models/metrics/search-result.value-object";
import {
  FailedSourceMetric,
  SourceFromCacheMetric,
  SourceFromOriginMetric,
} from "../domain/models/metrics/source-metric";
import { SourceBreakerPolicy } from "../domain/models/source-breaker/source-breaker-policy.value-object";
import type { SourceDocument } from "../domain/models/source-document/source-document";
import { SourceDocumentFactory } from "../domain/models/source-document/source-document.factory";
import { SourceSystem } from "../domain/models/source-document/source-system.value-object";
import { Vin } from "../domain/models/source-document/vin.value-object";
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
import type { ForManagingSourceDocumentCache } from "./port/out/managing-source-document-cache.port";
import type { ForReadingClock } from "./port/out/reading-clock.port";
import type { ForRecordingApm } from "./port/out/recording-apm.port";

/** How a source system fared in a search: its documents, fetched now or, `fromCache`, from its cache, or why it yields none. */
type SourceSystemAnswer =
  | { sourceSystem: SourceSystem; sourceDocuments: SourceDocument[]; fromCache: boolean }
  | { sourceSystem: SourceSystem; unavailableSourceFault: UnavailableSourceFault };

/** A source system a search asks: how it is asked, how long its API is given to answer a request, how its answers are cached, this instance's circuit breaker of it, and the adapter's fetch of a VIN's documents, each as every source system's document is handed over. */
type SourceFetcher = {
  sourceSystem: SourceSystem;
  fetchPolicy: FetchingSourcePolicy;
  requestTimeoutMs: number;
  cachePolicy: CachingSourcePolicy;
  sourceCircuitBreaker: CircuitBreaker;
  fetch: (vinText: string) => Promise<RawSourceDocument[]>;
};

export class SearchingDocuments extends ApplicationService implements SearchingDocumentsUseCase {
  readonly #saleApi: ForFetchingSaleApi;
  readonly #serviceSystemApi: ForFetchingServiceSystemApi;
  readonly #sourceCacheRepository: ForManagingSourceDocumentCache;
  readonly #sourceRequestLock: ForLockingSourceRequest;
  readonly #clock: ForReadingClock;
  readonly #apm: ForRecordingApm;
  /** This instance's circuit breaker of each source system, made the first time it is asked for, its state and trial its own alone. */
  readonly #sourceMemoizedCircuitBreakers: MemoizedCircuitBreakers;

  constructor({
    saleApi,
    serviceSystemApi,
    sourceCacheRepository,
    sourceRequestLock,
    clock,
    reporter,
    apm,
  }: {
    saleApi: ForFetchingSaleApi;
    serviceSystemApi: ForFetchingServiceSystemApi;
    sourceCacheRepository: ForManagingSourceDocumentCache;
    sourceRequestLock: ForLockingSourceRequest;
    clock: ForReadingClock;
    reporter: ForReportingProgress;
    apm: ForRecordingApm;
  }) {
    super(reporter);
    this.#saleApi = saleApi;
    this.#serviceSystemApi = serviceSystemApi;
    this.#sourceCacheRepository = sourceCacheRepository;
    this.#sourceRequestLock = sourceRequestLock;
    this.#clock = clock;
    this.#apm = apm;
    // each source's breaker is this instance's alone, reported once as it opens
    this.#sourceMemoizedCircuitBreakers = new MemoizedCircuitBreakers(new SourceBreakerPolicy(), {
      onCircuitBreakerOpened: (sourceKey) => {
        // the source system whose breaker opened, by its name
        const openedSourceSystem = SourceSystem.of(sourceKey);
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
        sourceCircuitBreaker: this.#sourceMemoizedCircuitBreakers.findOrCreateCircuitBreaker(
          SourceSystem.SALES.name,
        ),
        fetch: this.#saleApi.fetchVehicleDocuments.bind(this.#saleApi),
      },
      {
        sourceSystem: SourceSystem.SERVICE,
        fetchPolicy: new FetchingSourcePolicy(),
        requestTimeoutMs: this.#serviceSystemApi.requestTimeoutMs,
        cachePolicy: new CachingSourcePolicy(),
        sourceCircuitBreaker: this.#sourceMemoizedCircuitBreakers.findOrCreateCircuitBreaker(
          SourceSystem.SERVICE.name,
        ),
        fetch: this.#serviceSystemApi.fetchVehicleRecords.bind(this.#serviceSystemApi),
      },
    ];
  }

  /** Every document of the vehicle; the search's VIN labelled on the transaction the agent keeps for the request it serves — whose trace holds each request to a source system and each command to Redis, and so each source system's outcome and time — and counted and timed by result and by source system (DOCVIEWER-FR-015, DOCVIEWER-FR-016). */
  async searchVehicleDocuments(
    vinText: string,
  ): Promise<DocViewerDTOs.SearchDocumentsOutcome | FaultDTOs.Fault> {
    const searchStartedAt = this.#clock.readCurrentTime();
    this.#apm.nameCurrentTransaction("search documents by VIN");
    // what was typed is recorded only once it is a VIN: refused, it may be anything, a customer's name too
    return this.answerWithFaultDTO(async () => {
      // refused only for its VIN; any other fault fails the search
      let searchResult = SearchResult.FAILED;
      try {
        const vin = Vin.of(vinText);
        this.#apm.addLabelsToCurrentTransaction({ vin: vin.value });
        const sourceSystemAnswers = await Promise.all(
          this.#prepareSources().map((sourceFetcher) =>
            this.#awaitSourceAnswer(
              vin,
              sourceFetcher,
              this.#fetchSourceDocuments(vin, sourceFetcher),
            ),
          ),
        );
        // each source system's outcome counted: from its origin; failed, then from its cache; or failed
        for (const sourceSystemAnswer of sourceSystemAnswers) {
          const { sourceSystem } = sourceSystemAnswer;
          if ("unavailableSourceFault" in sourceSystemAnswer || sourceSystemAnswer.fromCache) {
            this.#apm.addToCounter(FailedSourceMetric.of(sourceSystem));
          }
          if ("sourceDocuments" in sourceSystemAnswer) {
            this.#apm.addToCounter(
              sourceSystemAnswer.fromCache
                ? SourceFromCacheMetric.of(sourceSystem)
                : SourceFromOriginMetric.of(sourceSystem),
            );
          }
        }
        const unavailableSourceSystemAnswers = sourceSystemAnswers.filter(
          (sourceSystemAnswer) => "unavailableSourceFault" in sourceSystemAnswer,
        );
        const answeredSourceSystemAnswers = sourceSystemAnswers.filter(
          (sourceSystemAnswer) => "sourceDocuments" in sourceSystemAnswer,
        );
        if (answeredSourceSystemAnswers.length === 0) {
          throw new UnavailableSourcesFault({
            message: `None of the source systems yields documents for this VIN: ${unavailableSourceSystemAnswers
              .map(({ sourceSystem }) => `the ${sourceSystem.title}`)
              .join(", ")}.`,
            fix: "Try again in a moment; if it keeps failing, tell whoever runs the Document Viewer.",
            internal: false,
          });
        }
        searchResult =
          unavailableSourceSystemAnswers.length === 0
            ? SearchResult.ANSWERED
            : SearchResult.PARTIAL;
        return this.#searchDocumentsOutcomeDTOOf(vin, sourceSystemAnswers);
      } catch (searchError) {
        if (searchError instanceof InvalidVinFault) {
          searchResult = SearchResult.REFUSED;
        }
        throw searchError;
      } finally {
        const searchDurationMs =
          this.#clock.readCurrentTime().getTime() - searchStartedAt.getTime();
        this.#apm.addToCounter(SearchResultMetric.of(searchResult));
        this.#apm.recordInHistogram(SearchDurationMetric.of(searchResult, searchDurationMs));
      }
    });
  }

  /** The source system's documents for the VIN: none while its breaker is open after failing again and again (DOCVIEWER-FR-026); of the request to it on its way, read from the cache once it is answered, where another search sent one (DOCVIEWER-FR-025), else fetched now; the searches waiting on it are told once its cache is written, and the search does not wait for that write, even when the answer comes too late for it (NOTE-008). */
  async #fetchSourceDocuments(vin: Vin, sourceFetcher: SourceFetcher): Promise<SourceDocument[]> {
    const { sourceSystem, fetchPolicy, cachePolicy, fetch, sourceCircuitBreaker } = sourceFetcher;
    // a search locks again only until the time it waits for the source system is over (DOCVIEWER-FR-009)
    const searchDeadlineAt = fetchPolicy.answerDeadlineOf(this.#clock.readCurrentTime());
    // this instance's breaker is read before the lock: open, the search neither waits on another
    // instance's request nor holds a lock that would tell its waiters a request failed unsent
    sourceCircuitBreaker.throwIfOpen();
    let heldSourceRequestLock = await this.#lockSourceRequest(vin, sourceFetcher);
    while (heldSourceRequestLock?.holder === SourceRequestLockHolder.others) {
      let sourceRequestEnding: SourceRequestEnding | undefined;
      try {
        // the deadline counts from when the request was sent, not from when this search came
        sourceRequestEnding = await this.#sourceRequestLock.waitForSourceRequest(
          heldSourceRequestLock,
          fetchPolicy.answerDeadlineOf(heldSourceRequestLock.lockedAt),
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
        const answeredSourceDocuments = await this.#loadCachedDocuments(vin, sourceFetcher);
        if (answeredSourceDocuments === undefined) {
          throw new FailedSharedSourceRequestFault({
            message: `The ${sourceSystem.title} answered the request another search sent, but its cache could not be read.`,
            fix: "Check that the cache of the source systems' last answers can be reached.",
          });
        }
        return answeredSourceDocuments;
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
    let sourceDocuments: SourceDocument[];
    let fetchedAt: Date;
    try {
      // the breaker lets the request through, closed or as its one trial, and counts how it ends,
      // past the time the search waits for it, up to its API's timeout
      ({ sourceDocuments, fetchedAt } = await sourceCircuitBreaker.execute(async () => {
        const rawSourceDocuments = await fetch(vin.value);
        return {
          fetchedAt: this.#clock.readCurrentTime(),
          sourceDocuments: rawSourceDocuments.map((rawSourceDocument) =>
            SourceDocumentFactory.create(rawSourceDocument, sourceSystem),
          ),
        };
      }));
    } catch (sourceError) {
      this.#unlockSourceRequest(heldSourceRequestLock, false);
      throw sourceError;
    }
    this.#sourceCacheRepository
      .storeSourceCache(
        { sourceSystem, vin, sourceDocuments },
        // counted from the fetch, not the write, so no cache is served past its lifetime
        cachePolicy.cacheExpiryOf(fetchedAt),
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
    return sourceDocuments;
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

  /** The source system's documents as `sourceDocuments` — fetched now, else its cache — or why it yields none as `unavailableSourceFault`: it failed, answered with what cannot be read, or not within the deadline, whose late answer is then ignored, or could not be fetched for any other fault, which only the internal log tells apart; its outcome counted by the search (DOCVIEWER-FR-016). */
  async #awaitSourceAnswer(
    vin: Vin,
    sourceFetcher: SourceFetcher,
    sourceDocumentsPromise: Promise<SourceDocument[]>,
  ): Promise<SourceSystemAnswer> {
    const { sourceSystem, fetchPolicy } = sourceFetcher;
    // ends the wait for the deadline once the source system's answer is in
    const deadlineAbortController = new AbortController();
    try {
      const originSourceDocuments = await Promise.race([
        sourceDocumentsPromise,
        this.#clock
          .waitForDuration(fetchPolicy.answerDeadlineMs, deadlineAbortController.signal)
          .then(() => {
            throw new LateSourceAnswerFault({
              message: `The ${sourceSystem.title} did not answer within ${fetchPolicy.answerDeadlineMs / 1_000} seconds.`,
              fix: `Check why the ${sourceSystem.title} is slow to answer.`,
            });
          }),
      ]);
      return {
        sourceSystem,
        sourceDocuments: originSourceDocuments,
        fromCache: false,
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
      const cachedSourceDocuments = await this.#loadCachedDocuments(vin, sourceFetcher);
      if (cachedSourceDocuments !== undefined) {
        return {
          sourceSystem,
          sourceDocuments: cachedSourceDocuments,
          fromCache: true,
        };
      }
      return {
        sourceSystem,
        unavailableSourceFault: new UnavailableSourceFault({
          message: `The ${sourceSystem.title} ${unavailableReasonText}.`,
          fix: "Try again in a moment; the other source system's documents are still listed.",
          internal: false,
        }),
      };
    } finally {
      deadlineAbortController.abort();
    }
  }

  /** The documents of the source system's cache for the VIN, each with the time it was fetched; none where no cache is kept — the cache expires with its lifetime — or it cannot be read. */
  async #loadCachedDocuments(
    vin: Vin,
    { sourceSystem }: SourceFetcher,
  ): Promise<SourceDocument[] | undefined> {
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
        SourceDocumentFactory.create(rawCachedDocument, sourceSystem),
      );
    } catch (loadError) {
      this.reportProblem(loadError instanceof Error ? loadError : new Error(String(loadError)));
      return undefined;
    }
  }

  #searchDocumentsOutcomeDTOOf(
    vin: Vin,
    sourceSystemAnswers: readonly SourceSystemAnswer[],
  ): DocViewerDTOs.SearchDocumentsOutcome {
    const answeredSourceSystemAnswers = sourceSystemAnswers.flatMap((sourceSystemAnswer) =>
      "sourceDocuments" in sourceSystemAnswer ? [sourceSystemAnswer] : [],
    );
    const unavailableSourceSystemAnswers = sourceSystemAnswers.flatMap((sourceSystemAnswer) =>
      "unavailableSourceFault" in sourceSystemAnswer ? [sourceSystemAnswer] : [],
    );
    return DocViewerDTOs.SearchDocumentsOutcome.of({
      searchInput: { source: "vehicle", vin: vin.value },
      sources: Object.fromEntries(
        answeredSourceSystemAnswers.map(({ sourceSystem, sourceDocuments, fromCache }) => [
          sourceSystem.name,
          {
            fromCache,
            documents: sourceDocuments.map((sourceDocument) => ({
              metadata: {
                source: sourceDocument.metadata.source.name,
                id: sourceDocument.metadata.id,
                type: sourceDocument.metadata.type,
                title: sourceDocument.metadata.title,
                fetchedAt: sourceDocument.metadata.fetchedAt.toISOString(),
                url: sourceDocument.metadata.url,
              },
              content: { ...sourceDocument.content },
            })),
          },
        ]),
      ),
      ...(unavailableSourceSystemAnswers.length > 0 && {
        unavailableSources: Object.fromEntries(
          unavailableSourceSystemAnswers.map(({ sourceSystem, unavailableSourceFault }) => [
            sourceSystem.name,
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
