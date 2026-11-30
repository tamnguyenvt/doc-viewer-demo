import { serve } from "@hono/node-server";
import { createClient } from "@redis/client";
import { ConsoleReporter } from "../shared/infra";
import { SearchingDocuments } from "./app/searching-documents.use-case";
import { HttpSaleApi } from "./infra/http/http-sale-api.adapter";
import { HttpServiceSystemApi } from "./infra/http/http-service-system-api.adapter";
import { RedisSourceCacheRepository } from "./infra/redis/redis-source-cache-repository.adapter";
import { SystemClock } from "./infra/system-clock.adapter";
import { createDocumentsRoutes } from "./presentation/http/documents.routes";

const reporter = new ConsoleReporter();

// a command sent while Redis is out of reach fails at once instead of waiting in a queue,
// and one Redis does not answer within 300 ms fails too, sent or not, so a search does
// without the caches rather than waiting on them (DOCVIEWER-SC-002)
const redisClient = createClient({
  url: process.env.REDIS_URL ?? "redis://localhost:6379",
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

const searchingDocuments = new SearchingDocuments({
  saleApi: new HttpSaleApi(process.env.SALES_URL ?? "http://localhost:3001"),
  serviceSystemApi: new HttpServiceSystemApi(process.env.SERVICE_URL ?? "http://localhost:3002"),
  sourceCacheRepository: new RedisSourceCacheRepository(redisClient),
  clock: new SystemClock(),
  reporter,
});

serve(
  {
    fetch: createDocumentsRoutes(searchingDocuments).fetch,
    port: Number(process.env.PORT ?? 3000),
  },
  (addressInfo) => console.info(`Doc Viewer Service listening on port ${addressInfo.port}`),
);
