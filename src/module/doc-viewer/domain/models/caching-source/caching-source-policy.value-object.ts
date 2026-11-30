/** How the answers of a source system are cached: how long its cache is kept to stand in for it when it fails (DOCVIEWER-FR-024). */
export class CachingSourcePolicy {
  readonly cacheLifetimeMs = 600_000;
}
