import { createRequire } from "node:module";
import type { Meter } from "@opentelemetry/api";
import elasticApmAgent from "elastic-apm-node";
import type {
  ApmLabels,
  CounterMetric,
  ForRecordingApm,
  HistogramMetric,
} from "../../app/port/out/recording-apm.port";

/** Records to Elastic APM through its Node.js agent, started before the service by `start-elastic-apm.script.cjs`: labels on the transaction it keeps for the request being served, and each metric through an OpenTelemetry meter provider of its own, whose metrics the agent sends to its APM Server with its own. */
export class ElasticApm implements ForRecordingApm {
  readonly #meter: Meter;
  readonly #counterByMetricName = new Map<string, ReturnType<Meter["createCounter"]>>();
  readonly #histogramByMetricName = new Map<string, ReturnType<Meter["createHistogram"]>>();

  /** Records its metrics under a meter of that name; the service is named where the agent is started. */
  constructor(meterName: string) {
    // a provider of its own, to which the agent adds its one reader sending to the APM Server; required,
    // not imported, as the agent hooks `require` alone. The provider the agent hands the API sends each
    // metric twice: the agent loads the SDK after its hook, which adds a second reader to it
    const { MeterProvider } = createRequire(import.meta.url)(
      "@opentelemetry/sdk-metrics",
    ) as typeof import("@opentelemetry/sdk-metrics");
    this.#meter = new MeterProvider().getMeter(meterName);
  }

  nameCurrentTransaction(transactionName: string): void {
    // the agent names it by the route it knows, and knows none of Hono's: "GET unknown route"
    elasticApmAgent.setTransactionName(transactionName);
  }

  addLabelsToCurrentTransaction(apmLabels: ApmLabels): void {
    // kept as numbers where they are, so they can be summed and charted
    elasticApmAgent.currentTransaction?.addLabels(apmLabels, false);
  }

  addToCounter(counterMetric: CounterMetric): void {
    let metricCounter = this.#counterByMetricName.get(counterMetric.metricName);
    if (metricCounter === undefined) {
      metricCounter = this.#meter.createCounter(counterMetric.metricName);
      this.#counterByMetricName.set(counterMetric.metricName, metricCounter);
    }
    metricCounter.add(1, counterMetric.metricLabels);
  }

  recordInHistogram(histogramMetric: HistogramMetric): void {
    let metricHistogram = this.#histogramByMetricName.get(histogramMetric.metricName);
    if (metricHistogram === undefined) {
      metricHistogram = this.#meter.createHistogram(histogramMetric.metricName, { unit: "ms" });
      this.#histogramByMetricName.set(histogramMetric.metricName, metricHistogram);
    }
    metricHistogram.record(histogramMetric.valueMs, histogramMetric.metricLabels);
  }
}
