import { InMemoryReporter } from "../../../shared/infra";
import { FailedSourceApiFault } from "../../app/port/out/fetching-sale-api.port";
import { SearchingDocuments } from "../../app/searching-documents.use-case";
import { InMemorySaleApi } from "../../infra/in-memory/in-memory-sale-api.adapter";
import { InMemoryServiceSystemApi } from "../../infra/in-memory/in-memory-service-system-api.adapter";

const KNOWN_VIN = "1HGCM82633A004352";

const saleApiDocument = {
  documentId: "S-100",
  documentType: "invoice",
  title: "Purchase invoice",
  issuedAt: "2024-03-01T10:00:00.000Z",
  link: "https://sales.example/documents/S-100",
};

const serviceSystemApiRecord = {
  recordId: "R-200",
  category: "service-report",
  title: "First service",
  performedAt: "2024-09-15T08:30:00.000Z",
  url: "https://service.example/records/R-200",
};

function createSearchingDocuments({
  saleApi = new InMemorySaleApi({ [KNOWN_VIN]: [saleApiDocument] }),
  serviceSystemApi = new InMemoryServiceSystemApi({ [KNOWN_VIN]: [serviceSystemApiRecord] }),
} = {}) {
  const reporter = new InMemoryReporter();
  return {
    searchingDocuments: new SearchingDocuments({
      saleApi,
      serviceSystemApi,
      reporter,
    }),
    saleApi,
    serviceSystemApi,
    reporter,
  };
}

describe("SearchingDocuments", () => {
  it("answers with one list of both source systems' documents, each with its source, id, type, title, date and link (scenario 1)", async () => {
    const { searchingDocuments } = createSearchingDocuments();

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: {
        vin: KNOWN_VIN,
        documents: [
          {
            source: "sales",
            id: "S-100",
            type: "invoice",
            title: "Purchase invoice",
            date: "2024-03-01T10:00:00.000Z",
            url: "https://sales.example/documents/S-100",
            content: saleApiDocument,
          },
          {
            source: "service",
            id: "R-200",
            type: "service-report",
            title: "First service",
            date: "2024-09-15T08:30:00.000Z",
            url: "https://service.example/records/R-200",
            content: serviceSystemApiRecord,
          },
        ],
      },
    });
  });

  it("keeps a document of each source system with the same id apart, never merged (scenario 1)", async () => {
    const { searchingDocuments } = createSearchingDocuments({
      saleApi: new InMemorySaleApi({ [KNOWN_VIN]: [{ ...saleApiDocument, documentId: "D-1" }] }),
      serviceSystemApi: new InMemoryServiceSystemApi({
        [KNOWN_VIN]: [{ ...serviceSystemApiRecord, recordId: "D-1" }],
      }),
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents,
    ).toEqual([
      expect.objectContaining({ source: "sales", id: "D-1" }),
      expect.objectContaining({ source: "service", id: "D-1" }),
    ]);
  });

  it("asks both source systems at the same time, taking no longer than the slower plus 300 ms (scenario 2)", async () => {
    const { searchingDocuments } = createSearchingDocuments({
      saleApi: new InMemorySaleApi({ [KNOWN_VIN]: [saleApiDocument] }, 400),
      serviceSystemApi: new InMemoryServiceSystemApi(
        { [KNOWN_VIN]: [serviceSystemApiRecord] },
        500,
      ),
    });

    const startedAt = Date.now();
    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);
    const elapsedMs = Date.now() - startedAt;

    expect(vehicleDocumentListDTO.type).toBe("VehicleDocumentList");
    expect(elapsedMs).toBeLessThan(500 + 300);
  });

  it("searches a VIN typed in lower case with spaces around it as the same VIN in upper case (scenario 3)", async () => {
    const { searchingDocuments, saleApi, serviceSystemApi } = createSearchingDocuments();

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(
      `  ${KNOWN_VIN.toLowerCase()} `,
    );

    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" && vehicleDocumentListDTO.data.vin,
    ).toBe(KNOWN_VIN);
    expect(saleApi.requestedVins).toEqual([KNOWN_VIN]);
    expect(serviceSystemApi.requestedVins).toEqual([KNOWN_VIN]);
  });

  it.each([
    ["shorter than 17 characters", "1HGCM82633A00435", "17 characters"],
    ["longer than 17 characters", "1HGCM82633A0043521", "17 characters"],
    ["holding I", "1HGCM82633A00435I", "I, O or Q"],
    ["holding O", "1HGCM82633A00435O", "I, O or Q"],
    ["holding Q", "1HGCM82633A00435Q", "I, O or Q"],
    ["holding a sign", "1HGCM82633A00435-", "letters and digits"],
    [
      "of 16 characters holding ß, which upper case would make two",
      "1HGCM82633A0043ß",
      "17 characters",
    ],
    ["holding a letter outside A to Z", "1HGCM82633A00435ß", "letters and digits"],
    ["empty", "   ", "17 characters"],
  ])(
    "refuses a VIN %s with its reason, asking neither source system (scenario 4)",
    async (_case, vinText, reasonText) => {
      const { searchingDocuments, saleApi, serviceSystemApi, reporter } =
        createSearchingDocuments();

      const startedAt = Date.now();
      const faultDTO = await searchingDocuments.searchDocuments(vinText);

      expect(Date.now() - startedAt).toBeLessThan(100);
      expect(faultDTO).toEqual({
        type: "Fault",
        data: {
          name: "InvalidVinFault",
          message: expect.stringContaining(reasonText),
          fix: expect.any(String),
        },
      });
      expect(saleApi.requestedVins).toEqual([]);
      expect(serviceSystemApi.requestedVins).toEqual([]);
      expect(reporter.problems).toEqual([]);
    },
  );

  it("answers a valid VIN neither source system holds documents for with an empty list (scenario 5)", async () => {
    const { searchingDocuments } = createSearchingDocuments();

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments("WVWZZZ1JZXW000009");

    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: { vin: "WVWZZZ1JZXW000009", documents: [] },
    });
  });

  it("accepts a VIN whose check digit is wrong", async () => {
    const { searchingDocuments } = createSearchingDocuments();

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments("1HGCM82699A004352");

    expect(vehicleDocumentListDTO.type).toBe("VehicleDocumentList");
  });

  it.each([
    [
      "a source system's API fails",
      Object.assign(new InMemorySaleApi(), {
        fetchVehicleDocuments: async (): Promise<never> => {
          throw new FailedSourceApiFault({
            message: "The Sales API answered 503.",
            fix: "Check that the Sales System runs at the address SALES_URL names.",
          });
        },
      }),
    ],
    [
      "a source system lists a document that cannot be read",
      new InMemorySaleApi({ [KNOWN_VIN]: [{ ...saleApiDocument, link: "javascript:alert(1)" }] }),
    ],
  ])(
    "answers an internal fault in the system's own words when %s, and reports it",
    async (_case, saleApi) => {
      const { searchingDocuments, reporter } = createSearchingDocuments({ saleApi });

      const faultDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

      expect(faultDTO).toEqual({
        type: "Fault",
        data: {
          name: "InternalFault",
          message: "Something went wrong on our side.",
          fix: expect.any(String),
        },
      });
      expect(reporter.problems).toHaveLength(1);
    },
  );
});
