import type { AddressInfo } from "node:net";
import { type ServerType, serve } from "@hono/node-server";
import { createSaleDocumentsRoutes } from "../../../../mock-sales/module";
import { createServiceRecordsRoutes } from "../../../../mock-service-system/module";
import { InMemoryReporter } from "../../../../shared/infra";
import { FailedSourceApiFault } from "../../../app/port/out/fetching-sale-api.port";
import { SearchingDocuments } from "../../../app/searching-documents.use-case";
import { HttpSaleApi } from "../../../infra/http/http-sale-api.adapter";
import { HttpServiceSystemApi } from "../../../infra/http/http-service-system-api.adapter";
import { InMemoryApm } from "../../../infra/in-memory/in-memory-apm.adapter";
import { InMemoryClock } from "../../../infra/in-memory/in-memory-clock.adapter";
import { InMemorySaleApi } from "../../../infra/in-memory/in-memory-sale-api.adapter";
import { InMemoryServiceSystemApi } from "../../../infra/in-memory/in-memory-service-system-api.adapter";
import { InMemorySourceCacheRepository } from "../../../infra/in-memory/in-memory-source-cache-repository.adapter";
import { InMemorySourceRequestLock } from "../../../infra/in-memory/in-memory-source-request-lock.adapter";
import { createDocumentsRoutes } from "../../../presentation/http/documents.routes";

let mockServers: ServerType[] = [];

function serveOnFreePort(fetchHandler: Parameters<typeof serve>[0]["fetch"]): Promise<string> {
  return new Promise((resolve) => {
    const mockServer = serve({ fetch: fetchHandler, port: 0 }, (addressInfo: AddressInfo) =>
      resolve(`http://127.0.0.1:${addressInfo.port}`),
    );
    mockServers.push(mockServer);
  });
}

async function createDocumentsApp({
  saleMockBehaviour,
  serviceMockBehaviour,
}: {
  saleMockBehaviour?: Parameters<typeof createSaleDocumentsRoutes>[0];
  serviceMockBehaviour?: Parameters<typeof createServiceRecordsRoutes>[0];
} = {}) {
  const saleApiUrl = await serveOnFreePort(createSaleDocumentsRoutes(saleMockBehaviour).fetch);
  const serviceSystemApiUrl = await serveOnFreePort(
    createServiceRecordsRoutes(serviceMockBehaviour).fetch,
  );
  const clock = new InMemoryClock(new Date("2026-11-30T10:00:00.000Z"));
  const searchingDocuments = new SearchingDocuments({
    saleApi: new HttpSaleApi(saleApiUrl, 30_000, clock),
    serviceSystemApi: new HttpServiceSystemApi(serviceSystemApiUrl, 30_000, clock),
    sourceCacheRepository: new InMemorySourceCacheRepository(clock),
    sourceRequestLock: new InMemorySourceRequestLock(clock),
    clock,
    reporter: new InMemoryReporter(),
    apm: new InMemoryApm(clock),
  });
  return createDocumentsRoutes(searchingDocuments);
}

afterEach(async () => {
  await Promise.all(
    mockServers.map((mockServer) => new Promise((resolve) => mockServer.close(resolve))),
  );
  mockServers = [];
});

describe("GET /vehicles/{vin}/documents over the mocked source systems", () => {
  it("answers with what it was searched by: a vehicle, its VIN in upper case (DOCVIEWER-FR-001)", async () => {
    const documentsApp = await createDocumentsApp();

    const response = await documentsApp.request("/vehicles/1hgcm82633a004352/documents");

    expect(response.status).toBe(200);
    expect((await response.json()).searchInput).toEqual({
      source: "vehicle",
      vin: "1HGCM82633A004352",
    });
  });

  it("returns the sample documents of a known VIN from both source systems, and only those (scenario 6)", async () => {
    const documentsApp = await createDocumentsApp();

    const response = await documentsApp.request("/vehicles/1HGCM82633A004352/documents");

    expect(response.status).toBe(200);
    const searchDocumentsOutcomeBody = await response.json();
    expect(searchDocumentsOutcomeBody.searchInput).toEqual({
      source: "vehicle",
      vin: "1HGCM82633A004352",
    });
    expect(
      [
        ...searchDocumentsOutcomeBody.sources.sales.documents,
        ...searchDocumentsOutcomeBody.sources.service.documents,
      ].map(
        (documentBody: { metadata: { source: string; id: string } }) =>
          `${documentBody.metadata.source}:${documentBody.metadata.id}`,
      ),
    ).toEqual(["sales:SL-1001", "sales:SL-1002", "service:SR-3001", "service:SR-3002"]);
  });

  it("returns only the source system that holds documents of a VIN known to one (scenario 6)", async () => {
    const documentsApp = await createDocumentsApp();

    const response = await documentsApp.request("/vehicles/WVWZZZ1JZXW000001/documents");

    const searchDocumentsOutcomeBody = await response.json();
    expect(
      [
        ...(searchDocumentsOutcomeBody.sources.sales?.documents ?? []),
        ...(searchDocumentsOutcomeBody.sources.service?.documents ?? []),
      ].map((documentBody: { metadata: { id: string } }) => documentBody.metadata.id),
    ).toEqual(["SL-2001"]);
  });

  it("refuses an invalid VIN with 400 and its reason", async () => {
    const documentsApp = await createDocumentsApp();

    const response = await documentsApp.request("/vehicles/NOT-A-VIN/documents");

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      name: "InvalidVinFault",
      message: expect.any(String),
      fix: expect.any(String),
    });
  });
});

describe("GET /vehicles/{vin}/documents over mocked source systems set to fail", () => {
  it.each([
    [
      "the Sales System set to fail",
      { saleMockBehaviour: { behaviour: "fail" } },
      "sales",
      "The Sales System could not be fetched.",
    ],
    [
      "the Service System set to answer with something malformed",
      { serviceMockBehaviour: { behaviour: "malformed" } },
      "service",
      "The Service System could not be fetched.",
    ],
    [
      "the Sales System set to answer after 5.2 seconds",
      { saleMockBehaviour: { behaviour: "slow", delayMs: 5_200 } },
      "sales",
      "The Sales System did not answer within 5 seconds.",
    ],
    [
      "the Service System set to answer after 5.2 seconds",
      { serviceMockBehaviour: { behaviour: "slow", delayMs: 5_200 } },
      "service",
      "The Service System did not answer within 5 seconds.",
    ],
  ] as const)(
    "answers 200 with the other's documents and names %s as unavailable (scenario 6)",
    async (_case, mockBehaviours, unavailableSourceName, unavailableReasonText) => {
      const documentsApp = await createDocumentsApp(mockBehaviours);

      const response = await documentsApp.request("/vehicles/1HGCM82633A004352/documents");

      expect(response.status).toBe(200);
      const searchDocumentsOutcomeBody = await response.json();
      expect(Object.keys(searchDocumentsOutcomeBody.unavailableSources)).toEqual([
        unavailableSourceName,
      ]);
      expect(
        [
          ...(searchDocumentsOutcomeBody.sources.sales?.documents ?? []),
          ...(searchDocumentsOutcomeBody.sources.service?.documents ?? []),
        ].every(
          (documentBody: { metadata: { source: string } }) =>
            documentBody.metadata.source !== unavailableSourceName,
        ),
      ).toBe(true);
      expect(searchDocumentsOutcomeBody.unavailableSources[unavailableSourceName].message).toBe(
        unavailableReasonText,
      );
      expect([
        ...(searchDocumentsOutcomeBody.sources.sales?.documents ?? []),
        ...(searchDocumentsOutcomeBody.sources.service?.documents ?? []),
      ]).toHaveLength(2);
    },
    10_000,
  );

  it("answers 503 naming both source systems when both are set to fail (scenario 6)", async () => {
    const documentsApp = await createDocumentsApp({
      saleMockBehaviour: { behaviour: "fail" },
      serviceMockBehaviour: { behaviour: "fail" },
    });

    const response = await documentsApp.request("/vehicles/1HGCM82633A004352/documents");

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      name: "UnavailableSourcesFault",
      message:
        "None of the source systems yields documents for this VIN: the Sales System, the Service System.",
      fix: expect.any(String),
    });
  });
});

describe("GET /vehicles/{vin}/documents when the client cancels its search", () => {
  it("still caches the answer of the cancelled search, and serves it once the source system fails (DOCVIEWER-FR-013)", async () => {
    const clock = new InMemoryClock(new Date("2026-11-30T10:00:00.000Z"));
    const serviceSystemApi = new InMemoryServiceSystemApi(
      clock,
      {
        "1HGCM82633A004352": [
          {
            recordId: "R-200",
            category: "service-report",
            title: "First service",
            performedAt: "2024-09-15T08:30:00.000Z",
            url: "https://service.example/records/R-200",
          },
        ],
      },
      300,
    );
    const documentsUrl = await serveOnFreePort(
      createDocumentsRoutes(
        new SearchingDocuments({
          saleApi: new InMemorySaleApi(clock),
          serviceSystemApi,
          sourceCacheRepository: new InMemorySourceCacheRepository(clock),
          sourceRequestLock: new InMemorySourceRequestLock(clock),
          clock,
          reporter: new InMemoryReporter(),
          apm: new InMemoryApm(clock),
        }),
      ).fetch,
    );
    const searchAbortController = new AbortController();
    const cancelledSearchPromise = fetch(`${documentsUrl}/vehicles/1HGCM82633A004352/documents`, {
      signal: searchAbortController.signal,
    });
    setTimeout(() => searchAbortController.abort(), 50);
    await expect(cancelledSearchPromise).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 400));
    serviceSystemApi.answerError = new FailedSourceApiFault({
      message: "The Service System API answered 503.",
      fix: "…",
    });

    const response = await fetch(`${documentsUrl}/vehicles/1HGCM82633A004352/documents`);

    expect(response.status).toBe(200);
    expect((await response.json()).sources).toEqual({
      sales: expect.objectContaining({ documents: [] }),
      service: {
        fromCache: true,
        documents: [
          expect.objectContaining({
            metadata: expect.objectContaining({ source: "service", id: "R-200" }),
          }),
        ],
      },
    });
  });
});
