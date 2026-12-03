// Starts the Elastic APM agent before any module of the Doc Viewer Service loads, by
// `node --require`, so it keeps a transaction for each request coming in, current through
// AsyncLocalStorage, and adds its `traceparent` to each request sent while serving it.
// It sends to ELASTIC_APM_SERVER_URL; unset, it records and sends nothing.

// the env file of the directory it starts in fills what the environment does not set, as main.ts does
try {
  process.loadEnvFile();
} catch (loadError) {
  if (loadError.code !== "ENOENT") {
    throw loadError;
  }
}
const elasticApmAgent = require("elastic-apm-node").start({
  serviceName: "doc-viewer",
  active: Boolean(process.env.ELASTIC_APM_SERVER_URL),
  // the agent adds its reader to an OpenTelemetry meter provider only with its bridge on
  opentelemetryBridgeEnabled: true,
  // a request's or answer's body holds documents, which no record holds (DOCVIEWER-FR-015)
  captureBody: "off",
});
// what a client typed may be anything, a customer's name too: a search refused for its VIN,
// which bears no `vin` label, has its URL kept out of its transaction, and every other its query
elasticApmAgent.addTransactionFilter((transactionPayload) => {
  const requestUrl = transactionPayload.context?.request?.url;
  if (requestUrl === undefined) {
    return transactionPayload;
  }
  if (transactionPayload.context.tags?.vin === undefined) {
    delete transactionPayload.context.request.url;
    return transactionPayload;
  }
  delete requestUrl.search;
  requestUrl.raw = requestUrl.pathname;
  requestUrl.full = requestUrl.full?.split("?")[0];
  return transactionPayload;
});
// node-redis 6, which the agent does not instrument, tells each command on a tracing channel:
// each is a span of the request it is sent for, named by its command and key, so a search's
// trace shows its cache read, its request lock and its cache write; a value written is never in it
require("node:diagnostics_channel")
  .tracingChannel("node-redis:command")
  .subscribe({
    start(redisCommandContext) {
      // `createSpan`, as the agent's own instrumentations make theirs: `startSpan` would make it the
      // current span, and the source requests sent after it its children, dropped under an exit span;
      // not in the agent's typings: the agent is pinned, and a version without it traces no command
      const currentTransaction = elasticApmAgent.currentTransaction;
      if (typeof currentTransaction?.createSpan !== "function") {
        return;
      }
      redisCommandContext.redisSpan = currentTransaction.createSpan(
        redisCommandContext.args.slice(0, 2).join(" "),
        "db",
        "redis",
        redisCommandContext.command,
        { exitSpan: true },
      );
    },
    error(redisCommandContext) {
      redisCommandContext.redisSpan?.setOutcome("failure");
    },
    asyncEnd(redisCommandContext) {
      // a read tells whether it found its key: a cache read after a source failed is a hit where
      // the source was served its cache, a miss where it was unavailable
      if (redisCommandContext.command === "GET") {
        redisCommandContext.redisSpan?.setLabel("hit", redisCommandContext.result != null);
      }
      redisCommandContext.redisSpan?.end();
    },
  });
// the agent hooks `require` alone: required here, `http` has its server shimmed, whose prototype
// the server the service imports shares, so each request coming in gets its transaction
require("node:http");
