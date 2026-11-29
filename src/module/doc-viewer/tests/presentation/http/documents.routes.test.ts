import type { AddressInfo } from "node:net";
import { type ServerType, serve } from "@hono/node-server";
import { createSaleDocumentsRoutes } from "../../../../mock-sales/module";
import { createServiceRecordsRoutes } from "../../../../mock-service-system/module";
import { InMemoryReporter } from "../../../../shared/infra";
import { SearchingDocuments } from "../../../app/searching-documents.use-case";
import { HttpSaleApi } from "../../../infra/http/http-sale-api.adapter";
import { HttpServiceSystemApi } from "../../../infra/http/http-service-system-api.adapter";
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

async function createDocumentsApp() {
  const saleApiUrl = await serveOnFreePort(createSaleDocumentsRoutes().fetch);
  const serviceSystemApiUrl = await serveOnFreePort(createServiceRecordsRoutes().fetch);
  const searchingDocuments = new SearchingDocuments({
    saleApi: new HttpSaleApi(saleApiUrl),
    serviceSystemApi: new HttpServiceSystemApi(serviceSystemApiUrl),
    reporter: new InMemoryReporter(),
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
  it("returns the sample documents of a known VIN from both source systems, and only those (scenario 6)", async () => {
    const documentsApp = await createDocumentsApp();

    const response = await documentsApp.request("/vehicles/1HGCM82633A004352/documents");

    expect(response.status).toBe(200);
    const vehicleDocumentListBody = await response.json();
    expect(vehicleDocumentListBody.vin).toBe("1HGCM82633A004352");
    expect(
      vehicleDocumentListBody.documents.map(
        (documentBody: { source: string; id: string }) =>
          `${documentBody.source}:${documentBody.id}`,
      ),
    ).toEqual(["sales:SL-1001", "sales:SL-1002", "service:SR-3001", "service:SR-3002"]);
  });

  it("returns only the source system that holds documents of a VIN known to one (scenario 6)", async () => {
    const documentsApp = await createDocumentsApp();

    const response = await documentsApp.request("/vehicles/WVWZZZ1JZXW000001/documents");

    const vehicleDocumentListBody = await response.json();
    expect(
      vehicleDocumentListBody.documents.map((documentBody: { id: string }) => documentBody.id),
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
