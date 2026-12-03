import type { SourceSystem } from "../source-document/source-system.value-object";

/** A counter of one source system in a search: each one counted adds one, under its source system's name and the labels of its own kind. */
export abstract class CounterSourceMetric {
  abstract readonly metricName: string;

  protected constructor(readonly sourceSystem: SourceSystem) {}

  /** The labels it is counted under: its source system's name, then the labels of its own kind. */
  get metricLabels(): Readonly<Record<string, string>> {
    return { source: this.sourceSystem.name, ...this.customMetricLabels };
  }

  /** The labels of its own kind, beside its source system's name; none unless the kind has some. */
  protected get customMetricLabels(): Readonly<Record<string, string>> {
    return {};
  }
}

/** A source system yielding documents in a search from itself, counted as a success from its origin (DOCVIEWER-FR-016). */
export class SourceFromOriginMetric extends CounterSourceMetric {
  readonly metricName = "source.success.total";

  static of(sourceSystem: SourceSystem): SourceFromOriginMetric {
    return new SourceFromOriginMetric(sourceSystem);
  }

  protected override get customMetricLabels(): { from: "origin" } {
    return { from: "origin" };
  }
}

/** A source system yielding documents in a search from its stored copy, once its request failed, counted as a success from its cache (DOCVIEWER-FR-016). */
export class SourceFromCacheMetric extends CounterSourceMetric {
  readonly metricName = "source.success.total";

  static of(sourceSystem: SourceSystem): SourceFromCacheMetric {
    return new SourceFromCacheMetric(sourceSystem);
  }

  protected override get customMetricLabels(): { from: "cache" } {
    return { from: "cache" };
  }
}

/** A source system's request failing in a search, for any reason — an error, a 429 too, no answer in time, or the breaker blocking it unsent — counted by source system alone; how it failed is told by the span of each request sent to it (DOCVIEWER-FR-016). */
export class FailedSourceMetric extends CounterSourceMetric {
  readonly metricName = "source.failure.total";

  static of(sourceSystem: SourceSystem): FailedSourceMetric {
    return new FailedSourceMetric(sourceSystem);
  }
}
