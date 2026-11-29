import { serve } from "@hono/node-server";
import { createSaleDocumentsRoutes } from "./presentation/http/sale-documents.routes";

serve(
  { fetch: createSaleDocumentsRoutes().fetch, port: Number(process.env.PORT ?? 3001) },
  (addressInfo) => console.info(`Mock Sales System listening on port ${addressInfo.port}`),
);
