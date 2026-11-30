import { InMemoryReporter } from "../../../shared/infra";
import {
  FailedSourceApiFault,
  MalformedSourceApiAnswerFault,
} from "../../app/port/out/fetching-sale-api.port";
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

  it("answers an internal fault in the system's own words when something unforeseen goes wrong, and reports it", async () => {
    const saleApi = new InMemorySaleApi();
    saleApi.answerError = new TypeError("Cannot read properties of undefined");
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
  });
});

describe("SearchingDocuments when a source system fails", () => {
  function createFailedSaleApi(answerError: Error) {
    const saleApi = new InMemorySaleApi({ [KNOWN_VIN]: [saleApiDocument] });
    saleApi.answerError = answerError;
    return saleApi;
  }

  function createFailedServiceSystemApi(answerError: Error) {
    const serviceSystemApi = new InMemoryServiceSystemApi({
      [KNOWN_VIN]: [serviceSystemApiRecord],
    });
    serviceSystemApi.answerError = answerError;
    return serviceSystemApi;
  }

  const failedServiceSystemApiFault = new FailedSourceApiFault({
    message: "The Service System API answered 503.",
    fix: "Check that the Service System runs at the address SERVICE_URL names.",
  });

  it("names no source system as unavailable when both answer (scenario 1)", async () => {
    const { searchingDocuments } = createSearchingDocuments();

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(vehicleDocumentListDTO.type).toBe("VehicleDocumentList");
    expect(vehicleDocumentListDTO.data).not.toHaveProperty("unavailableSources");
  });

  it("returns the Sales System's documents and names the Service System unavailable, with the reason, when it fails (scenario 2)", async () => {
    const { searchingDocuments, reporter } = createSearchingDocuments({
      serviceSystemApi: createFailedServiceSystemApi(failedServiceSystemApiFault),
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: {
        vin: KNOWN_VIN,
        documents: [expect.objectContaining({ source: "sales", id: "S-100" })],
        unavailableSources: {
          service: {
            name: "UnavailableSourceFault",
            message: "The Service System could not be reached, or answered with an error.",
            fix: expect.any(String),
          },
        },
      },
    });
    expect(reporter.problems).toEqual([failedServiceSystemApiFault]);
  });

  it("counts the Sales System as failed when it does not answer within 5 seconds, answering within 5.5 seconds (scenario 3)", async () => {
    const { searchingDocuments } = createSearchingDocuments({
      saleApi: new InMemorySaleApi({ [KNOWN_VIN]: [saleApiDocument] }, 5_200),
    });

    const startedAt = Date.now();
    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(5_500);
    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: {
        vin: KNOWN_VIN,
        documents: [expect.objectContaining({ source: "service", id: "R-200" })],
        unavailableSources: {
          sales: expect.objectContaining({
            message: "The Sales System did not answer within 5 seconds.",
          }),
        },
      },
    });
  }, 10_000);

  it.each([
    [
      "lists a document that cannot be read",
      new InMemorySaleApi({ [KNOWN_VIN]: [{ ...saleApiDocument, link: "javascript:alert(1)" }] }),
    ],
    [
      "answers with something that is not a list of documents",
      createFailedSaleApi(
        new MalformedSourceApiAnswerFault({
          message: "The Sales API answered with something that is not JSON.",
          fix: "Check that the Sales System runs at the address SALES_URL names.",
        }),
      ),
    ],
  ])(
    "counts the Sales System as failed when it %s, returning the Service System's documents (scenario 4)",
    async (_case, saleApi) => {
      const { searchingDocuments, reporter } = createSearchingDocuments({ saleApi });

      const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

      expect(vehicleDocumentListDTO).toEqual({
        type: "VehicleDocumentList",
        data: {
          vin: KNOWN_VIN,
          documents: [expect.objectContaining({ source: "service", id: "R-200" })],
          unavailableSources: {
            sales: expect.objectContaining({
              message: "The Sales System answered with something that cannot be read as documents.",
            }),
          },
        },
      });
      expect(reporter.problems).toHaveLength(1);
    },
  );

  it("fails the search naming both source systems as unavailable when both fail (scenario 5)", async () => {
    const { searchingDocuments, reporter } = createSearchingDocuments({
      saleApi: createFailedSaleApi(
        new FailedSourceApiFault({ message: "The Sales API answered 503.", fix: "…" }),
      ),
      serviceSystemApi: createFailedServiceSystemApi(failedServiceSystemApiFault),
    });

    const faultDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(faultDTO).toEqual({
      type: "Fault",
      data: {
        name: "UnavailableSourcesFault",
        message: expect.stringMatching(/Sales System.*Service System/),
        fix: expect.any(String),
      },
    });
    expect(reporter.problems).toHaveLength(2);
  });

  it("tells the reason and the source system in question, and nothing of the system's insides (scenario 7)", async () => {
    const { searchingDocuments } = createSearchingDocuments({
      serviceSystemApi: createFailedServiceSystemApi(failedServiceSystemApiFault),
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    const unavailableSourceText = JSON.stringify(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.unavailableSources,
    );
    expect(unavailableSourceText).toContain("Service System");
    expect(unavailableSourceText).not.toMatch(/API|SERVICE_URL|503/);
  });
});
