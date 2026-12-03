/** A document as every source system's API adapter hands it over, before the domain reads it: what every source system's document carries, the time it was fetched, and its content as that API gives it. */
export interface RawSourceDocument {
  metadata: {
    id: string;
    type: string;
    title: string;
    fetchedAt: string;
    url: string;
  };
  content: unknown;
}

/** What every source system's API port holds, whatever it fetches. */
export interface ForFetchingSourceApi {
  /** How long the source system's API is given to answer a request before the request is dropped: its own timeout. */
  readonly requestTimeoutMs: number;
}
