import { Hono } from "hono";
import sampleRecords from "./sample-records.json";

const serviceRecordsByVin: Record<string, unknown[]> = sampleRecords;

/** The fake Service System: the sample records of each VIN it knows. */
export function createServiceRecordsRoutes() {
  return new Hono().get("/vehicles/:vin/records", (context) =>
    context.json({
      records: Object.hasOwn(serviceRecordsByVin, context.req.param("vin"))
        ? serviceRecordsByVin[context.req.param("vin")]
        : [],
    }),
  );
}
