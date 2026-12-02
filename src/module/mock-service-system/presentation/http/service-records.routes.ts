import { Hono } from "hono";
import sampleRecords from "./sample-records.json" with { type: "json" };

const serviceRecordsByVin: Record<string, unknown[]> = sampleRecords;

/** What the fake Service System does with every request: answer, fail, answer after a delay, or answer with something malformed. */
export const MOCK_BEHAVIOURS = ["answer", "fail", "slow", "malformed"] as const;

export interface MockBehaviour {
  behaviour: (typeof MOCK_BEHAVIOURS)[number];
  /** How long `slow` waits before it answers. */
  delayMs?: number;
}

/** The fake Service System: the sample records of each VIN it knows, answered as its behaviour says. */
export function createServiceRecordsRoutes(
  { behaviour, delayMs = 6_000 }: MockBehaviour = { behaviour: "answer" },
) {
  return new Hono().get("/vehicles/:vin/records", async (context) => {
    if (behaviour === "fail") {
      return context.json({ error: "The Service System is down." }, 503);
    }
    if (behaviour === "malformed") {
      return context.text("<html>not a list of records</html>");
    }
    if (behaviour === "slow") {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return context.json({
      records: Object.hasOwn(serviceRecordsByVin, context.req.param("vin"))
        ? serviceRecordsByVin[context.req.param("vin")]
        : [],
    });
  });
}
