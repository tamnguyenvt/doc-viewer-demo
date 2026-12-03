import { serve } from "@hono/node-server";
import { createClient } from "@redis/client";
import packageManifest from "../../../package.json" with { type: "json" };
import { ConsoleReporter } from "../shared/infra";
import { SearchingDocuments } from "./app/searching-documents.use-case";
import { ElasticApm } from "./infra/elastic/elastic-apm.adapter";
import { HttpSaleApi } from "./infra/http/http-sale-api.adapter";
import { HttpServiceSystemApi } from "./infra/http/http-service-system-api.adapter";
import { RedisSourceCacheRepository } from "./infra/redis/redis-source-cache-repository.adapter";
import { RedisSourceRequestLock } from "./infra/redis/redis-source-request-lock.adapter";
import { SystemClock } from "./infra/system-clock.adapter";
import { createDocumentsRoutes } from "./presentation/http/documents.routes";

// the env file of the directory it starts in, where there is one, fills what the environment does not set
try {
  process.loadEnvFile();
} catch (loadError) {
  if ((loadError as NodeJS.ErrnoException).code !== "ENOENT") {
    throw loadError;
  }
}
// what the service is set to, read once; a variable left unset takes its default
const docViewerConfig = {
  port: Number(process.env.PORT ?? 3000),
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  salesUrl: process.env.SALES_URL ?? "http://localhost:3001",
  serviceUrl: process.env.SERVICE_URL ?? "http://localhost:3002",
  // each source system API's own timeout; one that is no whole number above 0 is refused by its adapter
  salesTimeoutMs: Number(process.env.SALES_TIMEOUT_MS || 30_000),
  serviceTimeoutMs: Number(process.env.SERVICE_TIMEOUT_MS || 30_000),
};
const reporter = new ConsoleReporter();
// the agent, started by start-elastic-apm.script.cjs before this file, records each search
const apm = new ElasticApm("doc-viewer");

// a command sent while Redis is out of reach fails at once instead of waiting in a queue,
// and one Redis does not answer within 300 ms fails too, sent or not, so a search does
// without the caches rather than waiting on them (DOCVIEWER-SC-002)
const redisClient = createClient({
  url: docViewerConfig.redisUrl,
  disableOfflineQueue: true,
  commandOptions: { timeout: 300, rejectInFlight: true },
});
// node-redis retries while Redis is out of reach: the outage is reported once, until it is back
let isRedisOutageReported = false;
redisClient.on("error", (redisError: Error) => {
  if (!isRedisOutageReported) {
    isRedisOutageReported = true;
    reporter.reportProblem(redisError);
  }
});
redisClient.on("ready", () => {
  isRedisOutageReported = false;
});
redisClient.connect().catch((redisError: Error) => reporter.reportProblem(redisError));
// a subscribed connection sends no other command: the searches waiting on a request listen on their own
// and, while it is out of reach, a search sends its own: its outage is reported once as well
const redisSubscriber = redisClient.duplicate();
let isRedisSubscriberOutageReported = false;
redisSubscriber.on("error", (redisError: Error) => {
  if (!isRedisSubscriberOutageReported) {
    isRedisSubscriberOutageReported = true;
    reporter.reportProblem(redisError);
  }
});
redisSubscriber.on("ready", () => {
  isRedisSubscriberOutageReported = false;
});
redisSubscriber.connect().catch((redisError: Error) => reporter.reportProblem(redisError));

const clock = new SystemClock();
const searchingDocuments = new SearchingDocuments({
  saleApi: new HttpSaleApi(docViewerConfig.salesUrl, docViewerConfig.salesTimeoutMs, clock),
  serviceSystemApi: new HttpServiceSystemApi(
    docViewerConfig.serviceUrl,
    docViewerConfig.serviceTimeoutMs,
    clock,
  ),
  sourceCacheRepository: new RedisSourceCacheRepository(redisClient),
  sourceRequestLock: new RedisSourceRequestLock(redisClient, redisSubscriber, reporter),
  clock,
  reporter,
  apm,
});

serve(
  {
    fetch: createDocumentsRoutes(searchingDocuments, packageManifest.version).fetch,
    port: docViewerConfig.port,
  },
  (addressInfo) => console.info(`Doc Viewer Service listening on port ${addressInfo.port}`),
);
