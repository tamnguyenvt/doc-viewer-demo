/** How the answers of a source system are cached: how long its cache is kept to stand in for it when it fails (DOCVIEWER-FR-024). */
export class CachingSourcePolicy {
  readonly cacheLifetimeMs = 600_000;

  /** When a cache stops standing in for its source system, from the time its documents were fetched. */
  cacheExpiryOf(fetchedAt: Date): Date {
    return new Date(fetchedAt.getTime() + this.cacheLifetimeMs);
  }
}
