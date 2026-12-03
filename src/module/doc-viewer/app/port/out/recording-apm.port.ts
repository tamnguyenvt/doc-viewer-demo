/** The labels an APM transaction carries, each a name and a value. */
export type ApmLabels = Record<string, string | number | boolean>;

/** A counter of the APM: how many times something happened, under its labels; each one counted adds one. */
export interface CounterMetric {
  readonly metricName: string;
  /** The labels it is counted under. */
  readonly metricLabels: Readonly<Record<string, string>>;
}

/** A histogram of the APM: how a value spreads, under its labels; each one recorded adds its value, in milliseconds. */
export interface HistogramMetric {
  readonly metricName: string;
  readonly valueMs: number;
  /** The labels it is recorded under. */
  readonly metricLabels: Readonly<Record<string, string>>;
}

export interface ForRecordingApm {
  /** Names the transaction the agent keeps for the request being served, so the requests of one operation are grouped under it; none is named where no transaction is current. */
  nameCurrentTransaction(transactionName: string): void;
  /** Adds labels to the transaction the agent keeps for the request being served, a label already there taking the new value; none is added where no transaction is current. */
  addLabelsToCurrentTransaction(apmLabels: ApmLabels): void;
  /** Adds one to the counter the metric names, under its labels. */
  addToCounter(counterMetric: CounterMetric): void;
  /** Records the metric's value, in milliseconds, in the histogram it names, under its labels. */
  recordInHistogram(histogramMetric: HistogramMetric): void;
}
