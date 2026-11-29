import { serve } from "@hono/node-server";
import { ConsoleReporter } from "../shared/infra";
import { SearchingDocuments } from "./app/searching-documents.use-case";
import { HttpSaleApi } from "./infra/http/http-sale-api.adapter";
import { HttpServiceSystemApi } from "./infra/http/http-service-system-api.adapter";
import { createDocumentsRoutes } from "./presentation/http/documents.routes";

const searchingDocuments = new SearchingDocuments({
  saleApi: new HttpSaleApi(process.env.SALES_URL ?? "http://localhost:3001"),
  serviceSystemApi: new HttpServiceSystemApi(process.env.SERVICE_URL ?? "http://localhost:3002"),
  reporter: new ConsoleReporter(),
});

serve(
  {
    fetch: createDocumentsRoutes(searchingDocuments).fetch,
    port: Number(process.env.PORT ?? 3000),
  },
  (addressInfo) => console.info(`Doc Viewer Service listening on port ${addressInfo.port}`),
);
