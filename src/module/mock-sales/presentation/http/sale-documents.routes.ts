import { Hono } from "hono";
import sampleDocuments from "./sample-documents.json" with { type: "json" };

const saleDocumentsByVin: Record<string, unknown[]> = sampleDocuments;

/** What the fake Sales System does with every request: answer, fail, answer after a delay, or answer with something malformed. */
export const MOCK_BEHAVIOURS = ["answer", "fail", "slow", "malformed"] as const;

export interface MockBehaviour {
  behaviour: (typeof MOCK_BEHAVIOURS)[number];
  /** How long `slow` waits before it answers. */
  delayMs?: number;
}

/** The fake Sales System: the sample documents of each VIN it knows, answered as its behaviour says. */
export function createSaleDocumentsRoutes(
  { behaviour, delayMs = 6_000 }: MockBehaviour = { behaviour: "answer" },
) {
  return new Hono().get("/vehicles/:vin/documents", async (context) => {
    if (behaviour === "fail") {
      return context.json({ error: "The Sales System is down." }, 503);
    }
    if (behaviour === "malformed") {
      return context.text("<html>not a list of documents</html>");
    }
    if (behaviour === "slow") {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return context.json({
      documents: Object.hasOwn(saleDocumentsByVin, context.req.param("vin"))
        ? saleDocumentsByVin[context.req.param("vin")]
        : [],
    });
  });
}
