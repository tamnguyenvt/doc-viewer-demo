import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { type ServerType, serve } from "@hono/node-server";
import { createSaleDocumentsRoutes } from "../../../../mock-sales/module";
import { createServiceRecordsRoutes } from "../../../../mock-service-system/module";
import { InMemoryReporter } from "../../../../shared/infra";
import {
  DocViewerDTOs,
  FaultDTOs,
  SourceSystemNameSchema,
} from "../../../app/port/in/searching-documents.port";
import { FailedSourceApiFault } from "../../../app/port/out/fetching-sale-api.port";
import { SearchingDocuments } from "../../../app/searching-documents.use-case";
import { SourceSystem } from "../../../domain/models/source-document/source-system.value-object";
import { Vin } from "../../../domain/models/source-document/vin.value-object";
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
  sourceCacheRepository,
}: {
  saleMockBehaviour?: Parameters<typeof createSaleDocumentsRoutes>[0];
  serviceMockBehaviour?: Parameters<typeof createServiceRecordsRoutes>[0];
  /** Shared by two apps, as the Redis of one running service is across restarts of a mock. */
  sourceCacheRepository?: InMemorySourceCacheRepository;
} = {}) {
  const saleApiUrl = await serveOnFreePort(createSaleDocumentsRoutes(saleMockBehaviour).fetch);
  const serviceSystemApiUrl = await serveOnFreePort(
    createServiceRecordsRoutes(serviceMockBehaviour).fetch,
  );
  const clock = new InMemoryClock(new Date("2026-11-30T10:00:00.000Z"));
  const searchingDocuments = new SearchingDocuments({
    saleApi: new HttpSaleApi(saleApiUrl, 30_000, clock),
    serviceSystemApi: new HttpServiceSystemApi(serviceSystemApiUrl, 30_000, clock),
    sourceCacheRepository: sourceCacheRepository ?? new InMemorySourceCacheRepository(clock),
    sourceRequestLock: new InMemorySourceRequestLock(clock),
    clock,
    reporter: new InMemoryReporter(),
    apm: new InMemoryApm(clock),
  });
  return createDocumentsRoutes(searchingDocuments, "0.0.0-test");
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
        "0.0.0-test",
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

interface OpenApiExample {
  summary: string;
  value: unknown;
}

interface OpenApiDocument {
  openapi: string;
  paths: Record<
    string,
    {
      get: {
        parameters: { name: string; in: string; required: boolean; description: string }[];
        responses: Record<
          string,
          {
            description: string;
            content: {
              "application/json": {
                schema: { properties: Record<string, unknown> };
                examples: Record<string, OpenApiExample>;
              };
            };
          }
        >;
      };
    }
  >;
}

describe("GET /openapi.json, the published contract of the search (DOCVIEWER Story 5)", () => {
  it("describes the VIN the search takes, the answer with its documents and outcomes, and every error (scenario 1)", async () => {
    const documentsApp = await createDocumentsApp();

    const response = await documentsApp.request("/openapi.json");

    expect(response.status).toBe(200);
    const openApiDocument: OpenApiDocument = await response.json();
    expect(openApiDocument.openapi).toMatch(/^3\.1\./);
    const searchOperation = openApiDocument.paths["/vehicles/{vin}/documents"].get;
    expect(searchOperation.parameters).toEqual([
      expect.objectContaining({
        name: "vin",
        in: "path",
        required: true,
        description: expect.stringContaining("17"),
      }),
    ]);
    expect(Object.keys(searchOperation.responses).sort()).toEqual([
      "200",
      "400",
      "404",
      "500",
      "503",
    ]);
    expect(
      Object.keys(searchOperation.responses["200"].content["application/json"].schema.properties),
    ).toEqual(["searchInput", "sources", "unavailableSources"]);
    for (const errorStatus of ["400", "404", "500", "503"]) {
      expect(
        Object.keys(
          searchOperation.responses[errorStatus].content["application/json"].schema.properties,
        ),
      ).toEqual(["name", "message", "fix"]);
    }
    const exampleNamesByStatus = Object.fromEntries(
      Object.entries(searchOperation.responses).map(([responseStatus, operationResponse]) => [
        responseStatus,
        Object.keys(operationResponse.content["application/json"].examples),
      ]),
    );
    expect(exampleNamesByStatus).toEqual({
      "200": [
        "bothSourcesAnswered",
        "vinWithoutDocuments",
        "salesServedFromCache",
        "salesCouldNotBeFetched",
        "salesDidNotAnswerInTime",
      ],
      "400": ["invalidVin"],
      "404": ["pathNotFound"],
      "503": ["noSourceYieldsDocuments"],
      "500": ["internalFault"],
    });
    for (const [responseStatus, operationResponse] of Object.entries(searchOperation.responses)) {
      const responseSchema =
        responseStatus === "200"
          ? DocViewerDTOs.SearchDocumentsOutcome.shape.data
          : FaultDTOs.Fault.shape.data;
      for (const responseExample of Object.values(
        operationResponse.content["application/json"].examples,
      )) {
        // the schema strips any key it does not know, at every depth: an example holding one differs from what it parses to
        expect(responseSchema.parse(responseExample.value)).toEqual(responseExample.value);
      }
    }
  });

  it("keys the answer's groups and unavailable source systems by the source system names, named in one place (DOCVIEWER Story 8, scenario 3)", async () => {
    const documentsApp = await createDocumentsApp();

    const response = await documentsApp.request("/openapi.json");

    const openApiDocument = await response.json();
    const outcomeSchema =
      openApiDocument.paths["/vehicles/{vin}/documents"].get.responses["200"].content[
        "application/json"
      ].schema;
    const sourceSystemNames = SourceSystemNameSchema.options;
    expect(Object.keys(outcomeSchema.properties.sources.properties)).toEqual(sourceSystemNames);
    expect(Object.keys(outcomeSchema.properties.unavailableSources.properties)).toEqual(
      sourceSystemNames,
    );
    for (const sourceSystemName of sourceSystemNames) {
      expect(
        outcomeSchema.properties.sources.properties[sourceSystemName].properties.documents.items
          .properties.metadata.properties.source.enum,
      ).toEqual(sourceSystemNames);
    }
    expect([SourceSystem.SALES.name, SourceSystem.SERVICE.name]).toEqual(sourceSystemNames);
  });

  const readmeText = readFileSync(join(import.meta.dirname, "../../../../../../README.md"), "utf8");
  /** The request path of the last curl command under the README's heading of an example of the contract. */
  function findExampleRequestPath(exampleName: string): string {
    const exampleSectionText = readmeText.split(`### \`${exampleName}\``)[1]?.split(/\n#{2,3} /)[0];
    const requestPaths = [
      ...(exampleSectionText ?? "").matchAll(/curl .*?http:\/\/localhost:3000(\S+)/g),
    ].map((curlMatch) => curlMatch[1]);
    expect(requestPaths.length).toBeGreaterThan(0);
    return requestPaths[requestPaths.length - 1];
  }

  it.each([
    ["200", "bothSourcesAnswered", {}],
    ["200", "vinWithoutDocuments", {}],
    ["200", "salesCouldNotBeFetched", { saleMockBehaviour: { behaviour: "fail" } }],
    [
      "200",
      "salesDidNotAnswerInTime",
      { saleMockBehaviour: { behaviour: "slow", delayMs: 5_200 } },
    ],
    ["400", "invalidVin", {}],
    ["404", "pathNotFound", {}],
    [
      "503",
      "noSourceYieldsDocuments",
      { saleMockBehaviour: { behaviour: "fail" }, serviceMockBehaviour: { behaviour: "fail" } },
    ],
  ] as const)(
    "answers the README's command-line example of %s %s as the contract's example (scenario 2)",
    async (responseStatus, exampleName, mockBehaviours) => {
      const documentsApp = await createDocumentsApp(mockBehaviours);
      const openApiDocument: OpenApiDocument = await (
        await documentsApp.request("/openapi.json")
      ).json();

      const response = await documentsApp.request(findExampleRequestPath(exampleName));

      expect(String(response.status)).toBe(responseStatus);
      expect(await response.json()).toEqual(
        openApiDocument.paths["/vehicles/{vin}/documents"].get.responses[responseStatus].content[
          "application/json"
        ].examples[exampleName].value,
      );
    },
    10_000,
  );

  it("answers the README's command-line example of 200 salesServedFromCache, after the Sales System answered and then fails, as the contract's example (scenario 2)", async () => {
    const sourceCacheRepository = new InMemorySourceCacheRepository(
      new InMemoryClock(new Date("2026-11-30T10:00:00.000Z")),
    );
    const answeringApp = await createDocumentsApp({ sourceCacheRepository });
    const openApiDocument: OpenApiDocument = await (
      await answeringApp.request("/openapi.json")
    ).json();
    const answeredResponse = await answeringApp.request(
      findExampleRequestPath("salesServedFromCache"),
    );
    // the cache is written without the search waiting for it: wait for the Sales System's to be there
    const answeredVin = Vin.of((await answeredResponse.json()).searchInput.vin);
    for (let waitRound = 0; ; waitRound++) {
      if (
        (await sourceCacheRepository.loadSourceCache(SourceSystem.SALES, answeredVin)) !== undefined
      ) {
        break;
      }
      if (waitRound === 200) {
        throw new Error("The Sales System's cache was not written within a second of its answer.");
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const failingSalesApp = await createDocumentsApp({
      saleMockBehaviour: { behaviour: "fail" },
      sourceCacheRepository,
    });

    const servedFromCacheResponse = await failingSalesApp.request(
      findExampleRequestPath("salesServedFromCache"),
    );

    expect(servedFromCacheResponse.status).toBe(200);
    expect(await servedFromCacheResponse.json()).toEqual(
      openApiDocument.paths["/vehicles/{vin}/documents"].get.responses["200"].content[
        "application/json"
      ].examples.salesServedFromCache.value,
    );
  });

  it.each(["/vehicles//documents", "/vehicles/1HGCM8263/3A004352/documents", "/documents"])(
    "answers %s, a path that names no search, 404 with its reason as the contract's example",
    async (requestPath) => {
      const documentsApp = await createDocumentsApp();
      const openApiDocument: OpenApiDocument = await (
        await documentsApp.request("/openapi.json")
      ).json();

      const response = await documentsApp.request(requestPath);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual(
        openApiDocument.paths["/vehicles/{vin}/documents"].get.responses["404"].content[
          "application/json"
        ].examples.pathNotFound.value,
      );
    },
  );

  it("names in the README the example of the contract that no request can bring about on purpose", () => {
    expect(readmeText).toContain("### No example: `internalFault`");
  });
});
