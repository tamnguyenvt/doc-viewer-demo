export { FailedSourceRequestLockFault } from "../../../../shared/domain/models/adapter.fault";

/** How the request of a lock held by another search ended, as told to the searches waiting on it: answered, its documents in the cache; failed; or missed, ended before the waiting search listened. */
export enum SourceRequestEnding {
  answered = 1,
  failed = 2,
  missed = 3,
}

/** Who holds the lock of a request key: this search, which sends the request, or another search, whose request this one waits on. */
export enum SourceRequestLockHolder {
  me = 1,
  others = 2,
}

/** The lock of a request key, held by `holder` since `lockedAt`, for the request `requestId`. */
export type SourceRequestLock = {
  holder: SourceRequestLockHolder;
  requestKey: string;
  requestId: string;
  lockedAt: Date;
};

/** The lock on each request on its way to a source system, by its key, shared by every instance of the Doc Viewer Service. */
export interface ForLockingSourceRequest {
  /** Locks the key until `expiresAt`: held by `me` where it was free, else by `others`, with the request holding it, each with when it was locked; none where the lock cannot be reached, so the search sends its own request, shared with none; a sender that stops holding it leaves it no longer than the lock's own lifetime. */
  lockSourceRequest(requestKey: string, expiresAt: Date): Promise<SourceRequestLock | undefined>;

  /** Frees the lock this search holds, telling every search waiting on it whether its request was answered. */
  unlockSourceRequest(sourceRequestLock: SourceRequestLock, isAnswered: boolean): Promise<void>;

  /** How the request another search holds the lock of ended; none where it does not end by `waitDeadlineAt`. */
  waitForSourceRequest(
    sourceRequestLock: SourceRequestLock,
    waitDeadlineAt: Date,
  ): Promise<SourceRequestEnding | undefined>;
}
