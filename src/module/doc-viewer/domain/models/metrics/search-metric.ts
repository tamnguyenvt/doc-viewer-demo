import type { SearchResult } from "./search-result.value-object";

/** A counter of searches: each one counted adds one, under its result. */
export abstract class CounterSearchMetric {
  abstract readonly metricName: string;

  protected constructor(readonly searchResult: SearchResult) {}

  /** The labels it is counted under: its search's result. */
  get metricLabels(): Readonly<Record<string, string>> {
    return { result: this.searchResult.name };
  }
}

/** A histogram of searches: each one recorded adds its value, in milliseconds, under its result. */
export abstract class HistogramSearchMetric {
  abstract readonly metricName: string;

  protected constructor(
    readonly searchResult: SearchResult,
    readonly valueMs: number,
  ) {}

  /** The labels it is recorded under: its search's result. */
  get metricLabels(): Readonly<Record<string, string>> {
    return { result: this.searchResult.name };
  }
}

/** A search ended, counted by its result (DOCVIEWER-FR-016). */
export class SearchResultMetric extends CounterSearchMetric {
  readonly metricName = "search.total";

  static of(searchResult: SearchResult): SearchResultMetric {
    return new SearchResultMetric(searchResult);
  }
}

/** How long a search took, by its result (DOCVIEWER-FR-016). */
export class SearchDurationMetric extends HistogramSearchMetric {
  readonly metricName = "search.duration";

  static of(searchResult: SearchResult, valueMs: number): SearchDurationMetric {
    return new SearchDurationMetric(searchResult, valueMs);
  }
}
