import { jest } from "@jest/globals";
import { InMemoryReporter } from "../../../shared/infra";
import {
  FailedSourceRequestLockFault,
  SourceRequestEnding,
  SourceRequestLockHolder,
} from "../../app/port/out/locking-source-request.port";
import { RedisSourceRequestLock } from "../../infra/redis/redis-source-request-lock.adapter";

const SENT_AT = new Date("2026-11-30T10:00:00.000Z");

/** A Redis client and subscriber answering from a map, recording each command, a `publish` heard by every listener of its channel. */
function createRedisClients(redisValueByKey: Record<string, string> = {}, isReady = true) {
  const sentCommands: unknown[][] = [];
  const listenersByChannel = new Map<string, Set<(message: string) => void>>();
  const redisClient = {
    isReady,
    get: async (redisKey: string) => {
      sentCommands.push(["get", redisKey]);
      return redisValueByKey[redisKey] ?? null;
    },
    set: async (redisKey: string, redisValue: string, setOptions: { condition?: string }) => {
      sentCommands.push(["set", redisKey, redisValue, setOptions]);
      const heldValue = redisValueByKey[redisKey] ?? null;
      if (setOptions.condition === "NX" && heldValue !== null) {
        return heldValue;
      }
      redisValueByKey[redisKey] = redisValue;
      return setOptions.condition === "NX" ? null : "OK";
    },
    eval: async (...evalArguments: unknown[]) => {
      sentCommands.push(["eval", ...evalArguments]);
      const [luaScript, { keys, arguments: scriptArguments }] = evalArguments as [
        string,
        { keys: string[]; arguments: string[] },
      ];
      // the unlock script frees the lock and publishes in one step, as Redis runs it
      if (luaScript.includes("PUBLISH")) {
        delete redisValueByKey[keys[0]];
        for (const listener of listenersByChannel.get(keys[0]) ?? []) {
          listener(scriptArguments[1]);
        }
      }
      return 1;
    },
  };
  const redisSubscriber = {
    isReady,
    subscribe: async (channelName: string, listener: (message: string) => void) => {
      listenersByChannel.set(
        channelName,
        new Set([...(listenersByChannel.get(channelName) ?? []), listener]),
      );
    },
    unsubscribe: async (channelName: string, listener: (message: string) => void) => {
      listenersByChannel.get(channelName)?.delete(listener);
    },
  };
  const reporter = new InMemoryReporter();
  return {
    redisSourceRequestLock: new RedisSourceRequestLock(
      redisClient as unknown as ConstructorParameters<typeof RedisSourceRequestLock>[0],
      redisSubscriber as unknown as ConstructorParameters<typeof RedisSourceRequestLock>[1],
      reporter,
    ),
    redisClient,
    reporter,
    sentCommands,
    listenersByChannel,
  };
}

describe("RedisSourceRequestLock", () => {
  afterEach(() => jest.useRealTimers());

  it("locks the request key under inflight:<requestKey> in one command, for 10 s, then makes a second lock its waiter", async () => {
    jest.useFakeTimers({ now: SENT_AT });
    const { redisSourceRequestLock, sentCommands } = createRedisClients();

    const myLock = await redisSourceRequestLock.lockSourceRequest(
      "sales:1HGCM82633A004352",
      new Date(SENT_AT.getTime() + 30_000),
    );
    const othersLock = await redisSourceRequestLock.lockSourceRequest(
      "sales:1HGCM82633A004352",
      new Date(SENT_AT.getTime() + 33_000),
    );

    expect(myLock).toEqual(
      expect.objectContaining({
        holder: SourceRequestLockHolder.me,
        requestId: expect.any(String),
        lockedAt: SENT_AT,
      }),
    );
    expect(othersLock).toEqual(
      expect.objectContaining({
        holder: SourceRequestLockHolder.others,
        requestId: myLock?.holder === SourceRequestLockHolder.me && myLock.requestId,
        lockedAt: SENT_AT,
      }),
    );
    expect(sentCommands[0]).toEqual([
      "set",
      "inflight:sales:1HGCM82633A004352",
      expect.any(String),
      {
        condition: "NX",
        GET: true,
        expiration: { type: "PXAT", value: SENT_AT.getTime() + 10_000 },
      },
    ]);
    if (myLock?.holder === SourceRequestLockHolder.me) {
      await redisSourceRequestLock.unlockSourceRequest(myLock, false);
    }
  });

  it("renews a sender's lock every 5 s by 10 s, never past its expiresAt, until it is unlocked", async () => {
    jest.useFakeTimers({ now: SENT_AT });
    const { redisSourceRequestLock, sentCommands } = createRedisClients();
    const myLock = await redisSourceRequestLock.lockSourceRequest(
      "sales:1HGCM82633A004352",
      new Date(SENT_AT.getTime() + 12_000),
    );
    const listRenewedExpiries = () =>
      sentCommands
        .filter(
          ([commandName, luaScript]) =>
            commandName === "eval" && String(luaScript).includes("PEXPIREAT"),
        )
        .map(([, , evalOptions]) => (evalOptions as { arguments: string[] }).arguments[1]);

    await jest.advanceTimersByTimeAsync(10_000);

    expect(listRenewedExpiries()).toEqual([
      String(SENT_AT.getTime() + 12_000),
      String(SENT_AT.getTime() + 12_000),
    ]);
    if (myLock?.holder === SourceRequestLockHolder.me) {
      await redisSourceRequestLock.unlockSourceRequest(myLock, false);
    }
    await jest.advanceTimersByTimeAsync(10_000);
    expect(listRenewedExpiries()).toHaveLength(2);
  });

  it("stops renewing a lock once it is unlocked", async () => {
    jest.useFakeTimers({ now: SENT_AT });
    const { redisSourceRequestLock, sentCommands } = createRedisClients();
    const myLock = await redisSourceRequestLock.lockSourceRequest(
      "sales:1HGCM82633A004352",
      new Date(SENT_AT.getTime() + 30_000),
    );

    if (myLock?.holder === SourceRequestLockHolder.me) {
      await redisSourceRequestLock.unlockSourceRequest(myLock, false);
    }
    await jest.advanceTimersByTimeAsync(30_000);

    expect(sentCommands.filter(([, luaScript]) => String(luaScript).includes("PEXPIREAT"))).toEqual(
      [],
    );
  });

  it("frees the key it may have locked when its SET fails on this side, telling its waiters it failed, then refuses", async () => {
    const { redisSourceRequestLock, redisClient, sentCommands } = createRedisClients();
    redisClient.set = async () => {
      throw new Error("Command timed out");
    };

    const lockError = await redisSourceRequestLock
      .lockSourceRequest("sales:1HGCM82633A004352", new Date(Date.now() + 30_000))
      .catch((lockError: unknown) => lockError);

    expect(lockError).toBeInstanceOf(FailedSourceRequestLockFault);
    // the VIN a search was called with is never logged
    expect(String((lockError as Error).message)).not.toContain("1HGCM82633A004352");
    expect(sentCommands).toEqual([
      [
        "eval",
        expect.stringMatching(/DEL[\s\S]*PUBLISH/),
        {
          keys: ["inflight:sales:1HGCM82633A004352"],
          arguments: [expect.any(String), expect.stringContaining('"isAnswered":false')],
        },
      ],
    ]);
  });

  it("reports a renewal Redis refuses as it happens, the lock left to its expiry", async () => {
    jest.useFakeTimers({ now: SENT_AT });
    const { redisSourceRequestLock, redisClient, reporter } = createRedisClients();
    const myLock = await redisSourceRequestLock.lockSourceRequest(
      "sales:1HGCM82633A004352",
      new Date(SENT_AT.getTime() + 30_000),
    );
    const answeringEval = redisClient.eval;
    redisClient.eval = async () => {
      throw new Error("Command timed out");
    };
    await jest.advanceTimersByTimeAsync(5_000);
    redisClient.eval = answeringEval;

    expect(reporter.problemErrors.map((problemError) => problemError.message)).toEqual([
      "Redis did not renew the lock of a request to a source system.",
    ]);
    if (myLock?.holder === SourceRequestLockHolder.me) {
      await expect(
        redisSourceRequestLock.unlockSourceRequest(myLock, true),
      ).resolves.toBeUndefined();
    }
  });

  it("tells a waiter the ending it heard between its subscribe and its read of the lock, not that it missed it", async () => {
    const { redisSourceRequestLock, redisClient } = createRedisClients({
      "inflight:sales:1HGCM82633A004352": JSON.stringify({
        requestId: "R1",
        lockedAt: SENT_AT.toISOString(),
      }),
    });
    const othersLock = {
      holder: SourceRequestLockHolder.others,
      requestKey: "sales:1HGCM82633A004352",
      requestId: "R1",
      lockedAt: SENT_AT,
    };
    const answeringGet = redisClient.get;
    redisClient.get = async (redisKey: string) => {
      // the holder unlocks, publishing its ending, after the waiter subscribed and before it reads
      await redisSourceRequestLock.unlockSourceRequest(
        { ...othersLock, holder: SourceRequestLockHolder.me },
        true,
      );
      return answeringGet(redisKey);
    };

    await expect(
      redisSourceRequestLock.waitForSourceRequest(othersLock, new Date(Date.now() + 1_000)),
    ).resolves.toBe(SourceRequestEnding.answered);
  });

  it("leaves a request unshared, sending no command, while Redis is out of reach", async () => {
    const { redisSourceRequestLock, sentCommands } = createRedisClients({}, false);

    await expect(
      redisSourceRequestLock.lockSourceRequest("sales:1HGCM82633A004352", SENT_AT),
    ).resolves.toBeUndefined();
    expect(sentCommands).toEqual([]);
  });

  it("frees the lock and publishes how its request ended in one script", async () => {
    const { redisSourceRequestLock, sentCommands } = createRedisClients();

    await redisSourceRequestLock.unlockSourceRequest(
      {
        holder: SourceRequestLockHolder.me,
        requestKey: "service:1HGCM82633A004352",
        requestId: "R1",
        lockedAt: SENT_AT,
      },
      true,
    );

    expect(sentCommands).toEqual([
      [
        "eval",
        expect.stringMatching(/DEL[\s\S]*PUBLISH/),
        {
          keys: ["inflight:service:1HGCM82633A004352"],
          arguments: ["R1", '{"requestId":"R1","isAnswered":true}'],
        },
      ],
    ]);
  });

  it("tells a waiter that listens after the request ended, its lock freed with the publish, that it missed it", async () => {
    const { redisSourceRequestLock } = createRedisClients({
      "inflight:sales:1HGCM82633A004352": JSON.stringify({
        requestId: "R1",
        lockedAt: SENT_AT.toISOString(),
      }),
    });
    const othersLock = {
      holder: SourceRequestLockHolder.others,
      requestKey: "sales:1HGCM82633A004352",
      requestId: "R1",
      lockedAt: SENT_AT,
    };

    await redisSourceRequestLock.unlockSourceRequest(
      { ...othersLock, holder: SourceRequestLockHolder.me },
      true,
    );

    await expect(
      redisSourceRequestLock.waitForSourceRequest(othersLock, new Date(Date.now() + 1_000)),
    ).resolves.toBe(SourceRequestEnding.missed);
  });

  it.each([
    [true, SourceRequestEnding.answered],
    [false, SourceRequestEnding.failed],
  ])(
    "tells a waiter how the request ended once it is published (answered: %s), and stops listening",
    async (isAnswered, sourceRequestEnding) => {
      const { redisSourceRequestLock, listenersByChannel } = createRedisClients({
        "inflight:sales:1HGCM82633A004352": JSON.stringify({
          requestId: "R1",
          lockedAt: SENT_AT.toISOString(),
        }),
      });
      const othersLock = {
        holder: SourceRequestLockHolder.others,
        requestKey: "sales:1HGCM82633A004352",
        requestId: "R1",
        lockedAt: SENT_AT,
      };

      const endingPromise = redisSourceRequestLock.waitForSourceRequest(
        othersLock,
        new Date(Date.now() + 1_000),
      );
      await new Promise((resolve) => setImmediate(resolve));
      await redisSourceRequestLock.unlockSourceRequest(
        { ...othersLock, holder: SourceRequestLockHolder.me },
        isAnswered,
      );

      await expect(endingPromise).resolves.toBe(sourceRequestEnding);
      expect(listenersByChannel.get("inflight:sales:1HGCM82633A004352")?.size).toBe(0);
    },
  );

  it("tells a waiter that came late its request ended unheard, where the lock is no longer the request's", async () => {
    const { redisSourceRequestLock } = createRedisClients();

    await expect(
      redisSourceRequestLock.waitForSourceRequest(
        {
          holder: SourceRequestLockHolder.others,
          requestKey: "sales:1HGCM82633A004352",
          requestId: "R1",
          lockedAt: SENT_AT,
        },
        new Date(Date.now() + 1_000),
      ),
    ).resolves.toBe(SourceRequestEnding.missed);
  });

  it("tells a waiter nothing once its wait deadline has passed", async () => {
    const { redisSourceRequestLock } = createRedisClients({
      "inflight:sales:1HGCM82633A004352": JSON.stringify({
        requestId: "R1",
        lockedAt: SENT_AT.toISOString(),
      }),
    });

    await expect(
      redisSourceRequestLock.waitForSourceRequest(
        {
          holder: SourceRequestLockHolder.others,
          requestKey: "sales:1HGCM82633A004352",
          requestId: "R1",
          lockedAt: SENT_AT,
        },
        new Date(Date.now() + 50),
      ),
    ).resolves.toBeUndefined();
  });
});
