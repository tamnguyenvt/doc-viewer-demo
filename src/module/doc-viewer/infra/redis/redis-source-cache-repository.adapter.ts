import type { RedisClientType } from "@redis/client";
import {
  FailedSourceCacheStoreFault,
  type ForManagingSourceDocumentCache,
} from "../../app/port/out/managing-source-document-cache.port";

const SOURCE_CACHE_STORE_FIX = "Check that Redis runs at the address REDIS_URL names.";

/** The commands of a Redis client this repository sends, and whether it is connected, whatever modules the client was created with. */
type RedisCacheClient = Pick<RedisClientType, "get" | "set" | "isReady">;

/** Each source system's documents for a VIN as JSON under `cache:<source>:<vin>`, each `{ metadata, content }`, expiring at the time it is given (NOTE-004). */
export class RedisSourceCacheRepository implements ForManagingSourceDocumentCache {
  readonly #redisClient: RedisCacheClient;

  constructor(redisClient: RedisCacheClient) {
    this.#redisClient = redisClient;
  }

  async storeSourceCache(
    ...[{ sourceSystem, vin, sourceDocuments }, expiresAt]: Parameters<
      ForManagingSourceDocumentCache["storeSourceCache"]
    >
  ): Promise<void> {
    // while Redis is out of reach no command is sent: the client reports the outage once
    if (!this.#redisClient.isReady) {
      return;
    }
    await this.#redisClient
      .set(`cache:${sourceSystem.name}:${vin.value}`, JSON.stringify(sourceDocuments), {
        expiration: { type: "PXAT", value: expiresAt.getTime() },
      })
      .catch((setError: unknown) => {
        throw new FailedSourceCacheStoreFault({
          message: `Redis did not store the cache of the ${sourceSystem.title}.`,
          fix: SOURCE_CACHE_STORE_FIX,
          cause: setError,
        });
      });
  }

  async loadSourceCache(
    ...[sourceSystem, vin]: Parameters<ForManagingSourceDocumentCache["loadSourceCache"]>
  ): Promise<unknown> {
    if (!this.#redisClient.isReady) {
      return undefined;
    }
    const sourceCacheText = await this.#redisClient
      .get(`cache:${sourceSystem.name}:${vin.value}`)
      .catch((getError: unknown) => {
        throw new FailedSourceCacheStoreFault({
          message: `Redis did not give the cache of the ${sourceSystem.title}.`,
          fix: SOURCE_CACHE_STORE_FIX,
          cause: getError,
        });
      });
    if (sourceCacheText === null) {
      return undefined;
    }
    try {
      return JSON.parse(sourceCacheText);
    } catch {
      // the parse error is left out: its message may quote the value, and so a document
      throw new FailedSourceCacheStoreFault({
        message: `Redis holds a cache of the ${sourceSystem.title} that is not JSON.`,
        fix: SOURCE_CACHE_STORE_FIX,
      });
    }
  }
}
