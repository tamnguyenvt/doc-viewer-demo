import { serve } from "@hono/node-server";
import { createServiceRecordsRoutes } from "./presentation/http/service-records.routes";

serve(
  { fetch: createServiceRecordsRoutes().fetch, port: Number(process.env.PORT ?? 3002) },
  (addressInfo) => console.info(`Mock Service System listening on port ${addressInfo.port}`),
);
