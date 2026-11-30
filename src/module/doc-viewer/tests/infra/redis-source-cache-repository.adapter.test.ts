import { FailedSourceCacheStoreFault } from "../../app/port/out/managing-vehicle-document-cache.port";
import { SourceSystem } from "../../domain/models/vehicle-document/source-system.value-object";
import { Vin } from "../../domain/models/vehicle-document/vin.value-object";
import { RedisSourceCacheRepository } from "../../infra/redis/redis-source-cache-repository.adapter";

const KNOWN_VIN = Vin.of("1HGCM82633A004352");

/** A Redis client answering `get` and `set` from a map, recording each `set`. */
function createRedisClient(redisValueByKey: Record<string, string> = {}, isReady = true) {
  const setCalls: unknown[][] = [];
  const getCalls: string[] = [];
  const redisClient = {
    isReady,
    get: async (redisKey: string) => {
      getCalls.push(redisKey);
      return redisValueByKey[redisKey] ?? null;
    },
    set: async (...setArguments: unknown[]) => {
      setCalls.push(setArguments);
      return "OK";
    },
  };
  return {
    redisClient: redisClient as unknown as ConstructorParameters<
      typeof RedisSourceCacheRepository
    >[0],
    setCalls,
    getCalls,
  };
}

describe("RedisSourceCacheRepository", () => {
  it("writes a source system's documents as JSON under cache:<source>:<vin>, expiring at the time it is given", async () => {
    const { redisClient, setCalls } = createRedisClient();

    await new RedisSourceCacheRepository(redisClient).storeSourceCache(
      { sourceSystem: SourceSystem.SERVICE, vin: KNOWN_VIN, vehicleDocuments: [] },
      new Date("2026-11-30T10:10:00.000Z"),
    );

    expect(setCalls).toEqual([
      [
        "cache:service:1HGCM82633A004352",
        "[]",
        { expiration: { type: "PXAT", value: Date.parse("2026-11-30T10:10:00.000Z") } },
      ],
    ]);
  });

  it("reads back what it wrote, and none where nothing is kept", async () => {
    const { redisClient } = createRedisClient({ "cache:sales:1HGCM82633A004352": "[]" });
    const redisSourceCacheRepository = new RedisSourceCacheRepository(redisClient);

    await expect(
      redisSourceCacheRepository.loadSourceCache(SourceSystem.SALES, KNOWN_VIN),
    ).resolves.toEqual([]);
    await expect(
      redisSourceCacheRepository.loadSourceCache(SourceSystem.SERVICE, KNOWN_VIN),
    ).resolves.toBeUndefined();
  });

  it("refuses a cache that is no JSON, quoting nothing of it", async () => {
    const { redisClient } = createRedisClient({ "cache:sales:1HGCM82633A004352": "{not json" });

    await expect(
      new RedisSourceCacheRepository(redisClient).loadSourceCache(SourceSystem.SALES, KNOWN_VIN),
    ).rejects.toThrow(FailedSourceCacheStoreFault);
  });

  it("sends no command while Redis is out of reach, as if nothing were kept", async () => {
    const { redisClient, setCalls, getCalls } = createRedisClient(
      { "cache:sales:1HGCM82633A004352": "[]" },
      false,
    );
    const redisSourceCacheRepository = new RedisSourceCacheRepository(redisClient);

    await redisSourceCacheRepository.storeSourceCache(
      { sourceSystem: SourceSystem.SALES, vin: KNOWN_VIN, vehicleDocuments: [] },
      new Date("2026-11-30T10:10:00.000Z"),
    );

    await expect(
      redisSourceCacheRepository.loadSourceCache(SourceSystem.SALES, KNOWN_VIN),
    ).resolves.toBeUndefined();
    expect(setCalls).toEqual([]);
    expect(getCalls).toEqual([]);
  });
});
