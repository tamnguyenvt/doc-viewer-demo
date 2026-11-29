import { Hono } from "hono";
import sampleDocuments from "./sample-documents.json";

const saleDocumentsByVin: Record<string, unknown[]> = sampleDocuments;

/** The fake Sales System: the sample documents of each VIN it knows. */
export function createSaleDocumentsRoutes() {
  return new Hono().get("/vehicles/:vin/documents", (context) =>
    context.json({
      documents: Object.hasOwn(saleDocumentsByVin, context.req.param("vin"))
        ? saleDocumentsByVin[context.req.param("vin")]
        : [],
    }),
  );
}
