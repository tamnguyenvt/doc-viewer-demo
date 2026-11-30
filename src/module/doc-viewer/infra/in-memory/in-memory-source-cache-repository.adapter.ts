import {
  FailedSourceCacheStoreFault,
  type ForManagingVehicleDocumentCache,
} from "../../app/port/out/managing-vehicle-document-cache.port";
import type { ForReadingClock } from "../../app/port/out/reading-clock.port";

export class InMemorySourceCacheRepository implements ForManagingVehicleDocumentCache {
  /** Raised in place of storing or loading, while it is set. */
  answerError: Error | undefined;

  readonly #keptSourceCacheByKey = new Map<
    string,
    { sourceCacheText: string; expiresAt: number }
  >();
  readonly #clock: ForReadingClock;

  /** Expires each cache by the clock, as Redis does by its own. */
  constructor(clock: ForReadingClock) {
    this.#clock = clock;
  }

  async storeSourceCache(
    ...[{ sourceSystem, vin, vehicleDocuments }, expiresAt]: Parameters<
      ForManagingVehicleDocumentCache["storeSourceCache"]
    >
  ): Promise<void> {
    if (this.answerError) {
      throw this.answerError;
    }
    // kept as JSON, as Redis keeps it, so what is read back is what would be
    this.#keptSourceCacheByKey.set(`${sourceSystem.name}:${vin.value}`, {
      sourceCacheText: JSON.stringify(vehicleDocuments),
      expiresAt: expiresAt.getTime(),
    });
  }

  /** Keeps a text as it is, for a test of a cache that cannot be read. */
  keepSourceCacheText(sourceSystemName: string, vinText: string, sourceCacheText: string): void {
    this.#keptSourceCacheByKey.set(`${sourceSystemName}:${vinText}`, {
      sourceCacheText,
      expiresAt: Number.POSITIVE_INFINITY,
    });
  }

  async loadSourceCache(
    ...[sourceSystem, vin]: Parameters<ForManagingVehicleDocumentCache["loadSourceCache"]>
  ): Promise<unknown> {
    if (this.answerError) {
      throw this.answerError;
    }
    const keptSourceCache = this.#keptSourceCacheByKey.get(`${sourceSystem.name}:${vin.value}`);
    // gone once its lifetime has passed, as Redis keeps a key up to its expiry and not past it
    if (
      keptSourceCache === undefined ||
      this.#clock.readCurrentTime().getTime() > keptSourceCache.expiresAt
    ) {
      return undefined;
    }
    try {
      return JSON.parse(keptSourceCache.sourceCacheText);
    } catch {
      throw new FailedSourceCacheStoreFault({
        message: `The cache of the ${sourceSystem.title} is not JSON.`,
        fix: "Check what is written to the cache.",
      });
    }
  }
}
