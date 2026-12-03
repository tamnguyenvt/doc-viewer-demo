import { randomUUID } from "node:crypto";
import type { RedisClientType } from "@redis/client";
import type { ForReportingProgress } from "../../../shared/app/port/out/reporting-progress.port";
import {
  FailedSourceRequestLockFault,
  type ForLockingSourceRequest,
  SourceRequestEnding,
  SourceRequestLockHolder,
} from "../../app/port/out/locking-source-request.port";

const SOURCE_REQUEST_LOCK_FIX = "Check that Redis runs at the address REDIS_URL names.";

/** How long a lock lives unless its sender renews it, so a sender that dies blocks its key no longer. */
const SOURCE_REQUEST_LOCK_LIFETIME_MS = 10_000;

/** How often a sender renews its lock, well within its lifetime. */
const SOURCE_REQUEST_LOCK_RENEWAL_MS = 5_000;

/** Renews a lock to the time given only while it is still the sender's. */
const RENEW_SENDER_LOCK_COMMAND = `local heldLockText = redis.call("GET", KEYS[1]) if heldLockText and cjson.decode(heldLockText).requestId == ARGV[1] then return redis.call("PEXPIREAT", KEYS[1], ARGV[2]) end return 0`;

/** Frees a lock only while it is still the sender's — one expired and locked again is another's — and tells the searches waiting on it how its request ended, in one step. */
const UNLOCK_AND_PUBLISH_COMMAND = `local heldLockText = redis.call("GET", KEYS[1]) if heldLockText and cjson.decode(heldLockText).requestId == ARGV[1] then redis.call("DEL", KEYS[1]) end return redis.call("PUBLISH", KEYS[1], ARGV[2])`;

/** The commands of a Redis client this adapter sends, and whether it is connected. */
type RedisLockClient = Pick<RedisClientType, "get" | "set" | "eval" | "isReady">;

/** A Redis client of its own for subscribing, as a subscribed connection sends no other command. */
type RedisLockSubscriber = Pick<RedisClientType, "subscribe" | "unsubscribe" | "isReady">;

// no fault names the request key: it holds the VIN a search was called with, which no log carries
/** The lock on each request key, shared by every instance: the lock under `inflight:<requestKey>`, living 10 s and renewed by its sender every 5 s until it is unlocked or its `expiresAt`, how its request ended, `{ requestId, isAnswered }`, published on the channel `inflight:<requestKey>` (NOTE-004). */
export class RedisSourceRequestLock implements ForLockingSourceRequest {
  readonly #redisClient: RedisLockClient;
  readonly #redisSubscriber: RedisLockSubscriber;
  readonly #lockRenewalTimerByRequestId = new Map<string, ReturnType<typeof setInterval>>();
  readonly #reporter: ForReportingProgress;

  /** Reports a renewal Redis refuses as it happens: a renewal runs in no call of the search to raise it in. */
  constructor(
    redisClient: RedisLockClient,
    redisSubscriber: RedisLockSubscriber,
    reporter: ForReportingProgress,
  ) {
    this.#redisClient = redisClient;
    this.#redisSubscriber = redisSubscriber;
    this.#reporter = reporter;
  }

  async lockSourceRequest(
    ...[requestKey, expiresAt]: Parameters<ForLockingSourceRequest["lockSourceRequest"]>
  ): ReturnType<ForLockingSourceRequest["lockSourceRequest"]> {
    // while Redis is out of reach no command is sent: the client reports the outage once
    if (!this.#redisClient.isReady || !this.#redisSubscriber.isReady) {
      return undefined;
    }
    const lockKey = `inflight:${requestKey}`;
    const requestId = randomUUID();
    const lockedAt = new Date();
    // one command locks the key, or reads the lock already held
    const heldLockText = await this.#redisClient
      .set(lockKey, JSON.stringify({ requestId, lockedAt: lockedAt.toISOString() }), {
        condition: "NX",
        GET: true,
        expiration: {
          type: "PXAT",
          value: Math.min(Date.now() + SOURCE_REQUEST_LOCK_LIFETIME_MS, expiresAt.getTime()),
        },
      })
      .catch((lockError: unknown) => {
        // a SET that timed out on this side may still have locked the key: freed, its waiters told
        // it failed, without the search waiting for it; refused too, the lock expires within 10 s
        this.#redisClient
          .eval(UNLOCK_AND_PUBLISH_COMMAND, {
            keys: [lockKey],
            arguments: [requestId, JSON.stringify({ requestId, isAnswered: false })],
          })
          .catch(() => undefined);
        throw new FailedSourceRequestLockFault({
          message: "Redis did not lock a request to a source system.",
          fix: SOURCE_REQUEST_LOCK_FIX,
          cause: lockError,
        });
      });
    if (heldLockText === null) {
      const lockRenewalTimer = setInterval(() => {
        if (Date.now() >= expiresAt.getTime()) {
          clearInterval(lockRenewalTimer);
          this.#lockRenewalTimerByRequestId.delete(requestId);
          return;
        }
        // a renewal Redis misses only shortens the lock, the next one or its expiry following
        this.#redisClient
          .eval(RENEW_SENDER_LOCK_COMMAND, {
            keys: [lockKey],
            arguments: [
              requestId,
              String(Math.min(Date.now() + SOURCE_REQUEST_LOCK_LIFETIME_MS, expiresAt.getTime())),
            ],
          })
          .catch((renewalError: unknown) => {
            this.#reporter.reportProblem(
              new FailedSourceRequestLockFault({
                message: "Redis did not renew the lock of a request to a source system.",
                fix: SOURCE_REQUEST_LOCK_FIX,
                cause: renewalError,
              }),
            );
          });
      }, SOURCE_REQUEST_LOCK_RENEWAL_MS);
      // a renewal keeps no process alive
      lockRenewalTimer.unref();
      this.#lockRenewalTimerByRequestId.set(requestId, lockRenewalTimer);
      return { holder: SourceRequestLockHolder.me, requestKey, requestId, lockedAt };
    }
    let heldLock: { requestId?: unknown; lockedAt?: unknown } | undefined;
    try {
      heldLock = JSON.parse(String(heldLockText));
    } catch {
      heldLock = undefined;
    }
    if (
      typeof heldLock?.requestId !== "string" ||
      typeof heldLock.lockedAt !== "string" ||
      Number.isNaN(Date.parse(heldLock.lockedAt))
    ) {
      throw new FailedSourceRequestLockFault({
        message: "Redis holds a lock of a request to a source system that cannot be read.",
        fix: SOURCE_REQUEST_LOCK_FIX,
      });
    }
    return {
      holder: SourceRequestLockHolder.others,
      requestKey,
      requestId: heldLock.requestId,
      lockedAt: new Date(heldLock.lockedAt),
    };
  }

  async unlockSourceRequest(
    ...[{ requestKey, requestId }, isAnswered]: Parameters<
      ForLockingSourceRequest["unlockSourceRequest"]
    >
  ): Promise<void> {
    clearInterval(this.#lockRenewalTimerByRequestId.get(requestId));
    this.#lockRenewalTimerByRequestId.delete(requestId);
    if (!this.#redisClient.isReady) {
      return;
    }
    const lockKey = `inflight:${requestKey}`;
    // freed and told in one script: a waiter that listens after it finds no lock, one before it hears
    await this.#redisClient
      .eval(UNLOCK_AND_PUBLISH_COMMAND, {
        keys: [lockKey],
        arguments: [requestId, JSON.stringify({ requestId, isAnswered })],
      })
      .catch((unlockError: unknown) => {
        throw new FailedSourceRequestLockFault({
          message:
            "Redis did not free the lock of a request to a source system, nor tell the searches waiting on it that it ended.",
          fix: SOURCE_REQUEST_LOCK_FIX,
          cause: unlockError,
        });
      });
  }

  async waitForSourceRequest(
    ...[{ requestKey, requestId }, waitDeadlineAt]: Parameters<
      ForLockingSourceRequest["waitForSourceRequest"]
    >
  ): Promise<SourceRequestEnding | undefined> {
    const lockKey = `inflight:${requestKey}`;
    let waitDeadlineTimer: ReturnType<typeof setTimeout> | undefined;
    let endingListener: ((endingMessage: string) => void) | undefined;
    let heardSourceRequestEnding: SourceRequestEnding | undefined;
    const sourceRequestEndingPromise = new Promise<SourceRequestEnding | undefined>((resolve) => {
      waitDeadlineTimer = setTimeout(
        () => resolve(undefined),
        waitDeadlineAt.getTime() - Date.now(),
      );
      endingListener = (endingMessage) => {
        let endedRequest: { requestId?: unknown; isAnswered?: unknown } | undefined;
        try {
          endedRequest = JSON.parse(endingMessage);
        } catch {
          return;
        }
        if (endedRequest?.requestId === requestId) {
          heardSourceRequestEnding =
            endedRequest.isAnswered === true
              ? SourceRequestEnding.answered
              : SourceRequestEnding.failed;
          resolve(heardSourceRequestEnding);
        }
      };
    });
    try {
      await this.#redisSubscriber.subscribe(lockKey, endingListener as () => void);
      // pub/sub keeps no message for a subscriber that came late: a lock no longer this
      // request's is a request that ended before the search listened
      const heldLockText = await this.#redisClient.get(lockKey);
      let heldRequestId: unknown;
      try {
        heldRequestId = heldLockText === null ? undefined : JSON.parse(heldLockText).requestId;
      } catch {
        heldRequestId = undefined;
      }
      // an ending heard between the subscribe and the read is the request's, not one missed
      if (heldRequestId !== requestId) {
        return heardSourceRequestEnding ?? SourceRequestEnding.missed;
      }
      return await sourceRequestEndingPromise;
    } catch (waitError) {
      throw new FailedSourceRequestLockFault({
        message: "Redis did not tell how a request to a source system ended.",
        fix: SOURCE_REQUEST_LOCK_FIX,
        cause: waitError,
      });
    } finally {
      clearTimeout(waitDeadlineTimer);
      // an unsubscribe Redis refuses leaves only a listener this instance no longer calls
      this.#redisSubscriber
        .unsubscribe(lockKey, endingListener as () => void)
        .catch(() => undefined);
    }
  }
}
