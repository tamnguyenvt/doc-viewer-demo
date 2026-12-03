import { AsyncLocalStorage } from "node:async_hooks";
import type { ForReadingClock } from "../../app/port/out/reading-clock.port";
import type {
  ApmLabels,
  CounterMetric,
  ForRecordingApm,
  HistogramMetric,
} from "../../app/port/out/recording-apm.port";

/** A transaction as the twin keeps it: its trace id, its labels, and when it started and ended by the clock. */
export interface InMemoryApmTransaction {
  transactionName: string | undefined;
  traceId: string;
  apmLabels: ApmLabels;
  startedAt: Date;
  endedAt: Date | undefined;
}

export class InMemoryApm implements ForRecordingApm {
  readonly transactions: InMemoryApmTransaction[] = [];
  /** Each counter's count, keyed by its name and labels as `formatMetricKey` writes them. */
  readonly countByCounterKey = new Map<string, number>();
  /** Each value recorded in a histogram, in the order it was recorded. */
  readonly histogramValues: { metricName: string; valueMs: number; apmLabels: ApmLabels }[] = [];
  /** The transaction current in each flow, as the agent keeps the one of the request it serves. */
  readonly #currentTransactionStorage = new AsyncLocalStorage<InMemoryApmTransaction>();

  readonly #clock: ForReadingClock;

  constructor(clock: ForReadingClock) {
    this.#clock = clock;
  }

  /** The key a metric's values are kept by: its name, then its labels sorted by name. */
  static formatMetricKey(metricName: string, apmLabels: ApmLabels): string {
    return `${metricName} ${JSON.stringify(Object.entries(apmLabels).sort(([leftName], [rightName]) => leftName.localeCompare(rightName)))}`;
  }

  /** Serves a request in a transaction of its own, current for every call it makes, as the agent does for each request coming in; the transaction is ended once it is served. */
  async serveInTransaction<ServedAnswer>(
    serveRequest: () => Promise<ServedAnswer>,
  ): Promise<ServedAnswer> {
    const apmTransaction: InMemoryApmTransaction = {
      transactionName: undefined,
      traceId: `trace-${this.transactions.length + 1}`,
      apmLabels: {},
      startedAt: this.#clock.readCurrentTime(),
      endedAt: undefined,
    };
    this.transactions.push(apmTransaction);
    try {
      return await this.#currentTransactionStorage.run(apmTransaction, serveRequest);
    } finally {
      apmTransaction.endedAt = this.#clock.readCurrentTime();
    }
  }

  nameCurrentTransaction(transactionName: string): void {
    const currentTransaction = this.#currentTransactionStorage.getStore();
    if (currentTransaction !== undefined) {
      currentTransaction.transactionName = transactionName;
    }
  }

  addLabelsToCurrentTransaction(apmLabels: ApmLabels): void {
    const currentTransaction = this.#currentTransactionStorage.getStore();
    if (currentTransaction !== undefined) {
      Object.assign(currentTransaction.apmLabels, apmLabels);
    }
  }

  addToCounter(counterMetric: CounterMetric): void {
    const counterKey = InMemoryApm.formatMetricKey(
      counterMetric.metricName,
      counterMetric.metricLabels,
    );
    this.countByCounterKey.set(counterKey, (this.countByCounterKey.get(counterKey) ?? 0) + 1);
  }

  recordInHistogram(histogramMetric: HistogramMetric): void {
    this.histogramValues.push({
      metricName: histogramMetric.metricName,
      valueMs: histogramMetric.valueMs,
      apmLabels: { ...histogramMetric.metricLabels },
    });
  }
}
