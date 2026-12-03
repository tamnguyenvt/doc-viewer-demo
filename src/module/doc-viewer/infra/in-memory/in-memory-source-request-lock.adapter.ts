import { randomUUID } from "node:crypto";
import {
  type ForLockingSourceRequest,
  SourceRequestEnding,
  SourceRequestLockHolder,
} from "../../app/port/out/locking-source-request.port";
import type { InMemoryClock } from "./in-memory-clock.adapter";

export class InMemorySourceRequestLock implements ForLockingSourceRequest {
  /** Raised in place of locking, while it is set. */
  answerError: Error | undefined;
  /** Raised in place of waiting, while it is set. */
  waitError: Error | undefined;
  /** While set, the request waited on ends, its lock freed, before the waiting search listens. */
  isEndedBeforeWait = false;
  /** How long each wait lasts on the clock before it ends so, while `isEndedBeforeWait` is set. */
  endedBeforeWaitMs = 0;
  /** Each lock of these request keys is found held by another search's request, a new one each time. */
  readonly othersHeldRequestKeys = new Set<string>();
  /** The request key of each lock asked for, in order. */
  readonly askedLockRequestKeys: string[] = [];

  readonly #heldLockByRequestKey = new Map<
    string,
    { requestId: string; lockedAt: Date; expiresAt: Date }
  >();
  readonly #endingListenersByRequestId = new Map<
    string,
    ((sourceRequestEnding: SourceRequestEnding) => void)[]
  >();
  readonly #clock: InMemoryClock;

  /** Expires each lock by the clock, as Redis does by its own. */
  constructor(clock: InMemoryClock) {
    this.#clock = clock;
  }

  async lockSourceRequest(
    ...[requestKey, expiresAt]: Parameters<ForLockingSourceRequest["lockSourceRequest"]>
  ): ReturnType<ForLockingSourceRequest["lockSourceRequest"]> {
    if (this.answerError) {
      throw this.answerError;
    }
    this.askedLockRequestKeys.push(requestKey);
    if (this.othersHeldRequestKeys.has(requestKey)) {
      return {
        holder: SourceRequestLockHolder.others,
        requestKey,
        requestId: randomUUID(),
        lockedAt: this.#clock.readCurrentTime(),
      };
    }
    const heldLock = this.#heldLockByRequestKey.get(requestKey);
    if (heldLock !== undefined && this.#clock.readCurrentTime() < heldLock.expiresAt) {
      return {
        holder: SourceRequestLockHolder.others,
        requestKey,
        requestId: heldLock.requestId,
        lockedAt: heldLock.lockedAt,
      };
    }
    const requestId = randomUUID();
    const lockedAt = this.#clock.readCurrentTime();
    this.#heldLockByRequestKey.set(requestKey, { requestId, lockedAt, expiresAt });
    return { holder: SourceRequestLockHolder.me, requestKey, requestId, lockedAt };
  }

  async unlockSourceRequest(
    ...[{ requestKey, requestId }, isAnswered]: Parameters<
      ForLockingSourceRequest["unlockSourceRequest"]
    >
  ): Promise<void> {
    if (this.#heldLockByRequestKey.get(requestKey)?.requestId === requestId) {
      this.#heldLockByRequestKey.delete(requestKey);
    }
    for (const endingListener of this.#endingListenersByRequestId.get(requestId) ?? []) {
      endingListener(isAnswered ? SourceRequestEnding.answered : SourceRequestEnding.failed);
    }
    this.#endingListenersByRequestId.delete(requestId);
  }

  async waitForSourceRequest(
    ...[{ requestKey, requestId }, waitDeadlineAt]: Parameters<
      ForLockingSourceRequest["waitForSourceRequest"]
    >
  ): Promise<SourceRequestEnding | undefined> {
    if (this.waitError) {
      throw this.waitError;
    }
    if (this.isEndedBeforeWait) {
      this.#clock.currentTime = new Date(
        this.#clock.currentTime.getTime() + this.endedBeforeWaitMs,
      );
      this.#heldLockByRequestKey.delete(requestKey);
    }
    // a lock no longer this request's is a request that ended before the search listened
    if (this.#heldLockByRequestKey.get(requestKey)?.requestId !== requestId) {
      return SourceRequestEnding.missed;
    }
    return new Promise((resolve) => {
      const endingListener = (sourceRequestEnding: SourceRequestEnding) => {
        clearTimeout(waitDeadlineTimer);
        resolve(sourceRequestEnding);
      };
      // past its deadline a waiter stops listening, as it unsubscribes from Redis
      const waitDeadlineTimer = setTimeout(() => {
        this.#endingListenersByRequestId.set(
          requestId,
          (this.#endingListenersByRequestId.get(requestId) ?? []).filter(
            (heldListener) => heldListener !== endingListener,
          ),
        );
        resolve(undefined);
      }, waitDeadlineAt.getTime() - this.#clock.readCurrentTime().getTime());
      this.#endingListenersByRequestId.set(requestId, [
        ...(this.#endingListenersByRequestId.get(requestId) ?? []),
        endingListener,
      ]);
    });
  }
}
