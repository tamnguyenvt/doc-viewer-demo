import { createRequire } from "node:module";
import { describe, expect, it } from "@jest/globals";

/** A transaction as the Elastic APM agent hands it to a filter, with only what the filter reads. */
type SearchTransactionPayload = {
  context: {
    tags?: { vin?: string };
    request?: { url?: { pathname: string; search?: string; raw: string; full?: string } };
  };
};

// the filter is a CommonJS module the agent's start-up script requires before any other module loads
const { keepTypedTextOutOfSearchTransaction } = createRequire(import.meta.url)(
  "../../infra/elastic/search-transaction.filter.cjs",
) as {
  keepTypedTextOutOfSearchTransaction: (
    transactionPayload: SearchTransactionPayload,
  ) => SearchTransactionPayload;
};

describe("The APM transaction filter keeps what a client typed out of each search's record (DOCVIEWER Story 4)", () => {
  it("keeps the URL of a search refused for its VIN, which bears no vin label, out of its transaction (scenario 1)", () => {
    const refusedSearchTransaction = keepTypedTextOutOfSearchTransaction({
      context: {
        tags: {},
        request: {
          url: {
            pathname: "/vehicles/John%20Smith/documents",
            raw: "/vehicles/John%20Smith/documents",
            full: "http://localhost:3000/vehicles/John%20Smith/documents",
          },
        },
      },
    });

    expect(refusedSearchTransaction.context.request).toEqual({});
    expect(JSON.stringify(refusedSearchTransaction)).not.toContain("John");
  });

  it("keeps the query out of the URL of a search of a valid VIN, its path left as it is (scenario 1)", () => {
    const searchTransaction = keepTypedTextOutOfSearchTransaction({
      context: {
        tags: { vin: "1HGCM82633A004352" },
        request: {
          url: {
            pathname: "/vehicles/1HGCM82633A004352/documents",
            search: "?owner=John",
            raw: "/vehicles/1HGCM82633A004352/documents?owner=John",
            full: "http://localhost:3000/vehicles/1HGCM82633A004352/documents?owner=John",
          },
        },
      },
    });

    expect(searchTransaction.context.request?.url).toEqual({
      pathname: "/vehicles/1HGCM82633A004352/documents",
      raw: "/vehicles/1HGCM82633A004352/documents",
      full: "http://localhost:3000/vehicles/1HGCM82633A004352/documents",
    });
  });
});
