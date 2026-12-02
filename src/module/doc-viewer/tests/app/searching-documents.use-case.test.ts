import { jest } from "@jest/globals";
import { CircuitBreakerFault } from "../../../shared/domain/models/lib.fault";
import { InMemoryReporter } from "../../../shared/infra";
import {
  FailedSourceApiFault,
  MalformedSourceApiAnswerFault,
} from "../../app/port/out/fetching-sale-api.port";
import {
  FailedSourceRequestLockFault,
  type ForLockingSourceRequest,
  SourceRequestEnding,
  SourceRequestLockHolder,
} from "../../app/port/out/locking-source-request.port";
import { SearchingDocuments } from "../../app/searching-documents.use-case";
import { InMemoryClock } from "../../infra/in-memory/in-memory-clock.adapter";
import { InMemorySaleApi } from "../../infra/in-memory/in-memory-sale-api.adapter";
import { InMemoryServiceSystemApi } from "../../infra/in-memory/in-memory-service-system-api.adapter";
import { InMemorySourceCacheRepository } from "../../infra/in-memory/in-memory-source-cache-repository.adapter";
import { InMemorySourceRequestLock } from "../../infra/in-memory/in-memory-source-request-lock.adapter";

const KNOWN_VIN = "1HGCM82633A004352";

const FIRST_SEARCH_TIME = "2026-11-30T10:00:00.000Z";

/** The clock of the source systems' twins a test makes itself, reading the time of the first search. */
const firstSearchClock = new InMemoryClock(new Date(FIRST_SEARCH_TIME));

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
  clock = new InMemoryClock(new Date(FIRST_SEARCH_TIME)),
  saleApi = new InMemorySaleApi(clock, { [KNOWN_VIN]: [saleApiDocument] }),
  serviceSystemApi = new InMemoryServiceSystemApi(clock, { [KNOWN_VIN]: [serviceSystemApiRecord] }),
  sourceCacheRepository = new InMemorySourceCacheRepository(clock),
  sourceRequestLock = new InMemorySourceRequestLock(clock),
} = {}) {
  const reporter = new InMemoryReporter();
  return {
    searchingDocuments: new SearchingDocuments({
      saleApi,
      serviceSystemApi,
      sourceCacheRepository,
      sourceRequestLock,
      clock,
      reporter,
    }),
    saleApi,
    serviceSystemApi,
    sourceCacheRepository,
    sourceRequestLock,
    clock,
    reporter,
  };
}

describe("SearchingDocuments", () => {
  it("answers with one list of both source systems' documents, each with its source, id, type, title, the time it was fetched and link (scenario 1)", async () => {
    const { searchingDocuments } = createSearchingDocuments();

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: {
        vin: KNOWN_VIN,
        documents: [
          {
            metadata: {
              source: "sales",
              id: "S-100",
              type: "invoice",
              title: "Purchase invoice",
              fetchedAt: FIRST_SEARCH_TIME,
              url: "https://sales.example/documents/S-100",
            },
            content: saleApiDocument,
          },
          {
            metadata: {
              source: "service",
              id: "R-200",
              type: "service-report",
              title: "First service",
              fetchedAt: FIRST_SEARCH_TIME,
              url: "https://service.example/records/R-200",
            },
            content: serviceSystemApiRecord,
          },
        ],
      },
    });
  });

  it("keeps a document of each source system with the same id apart, never merged (scenario 1)", async () => {
    const { searchingDocuments } = createSearchingDocuments({
      saleApi: new InMemorySaleApi(firstSearchClock, {
        [KNOWN_VIN]: [{ ...saleApiDocument, documentId: "D-1" }],
      }),
      serviceSystemApi: new InMemoryServiceSystemApi(firstSearchClock, {
        [KNOWN_VIN]: [{ ...serviceSystemApiRecord, recordId: "D-1" }],
      }),
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents,
    ).toEqual([
      expect.objectContaining({
        metadata: expect.objectContaining({ source: "sales", id: "D-1" }),
      }),
      expect.objectContaining({
        metadata: expect.objectContaining({ source: "service", id: "D-1" }),
      }),
    ]);
  });

  it("asks both source systems at the same time, taking no longer than the slower plus 300 ms (scenario 2)", async () => {
    const { searchingDocuments } = createSearchingDocuments({
      saleApi: new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] }, 400),
      serviceSystemApi: new InMemoryServiceSystemApi(
        firstSearchClock,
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

  it("counts a source system as failed when something unforeseen goes wrong on its path, telling only that it could not be fetched, and reports it", async () => {
    const saleApi = new InMemorySaleApi(firstSearchClock);
    saleApi.answerError = new TypeError("Cannot read properties of undefined");
    const { searchingDocuments, reporter } = createSearchingDocuments({ saleApi });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: {
        vin: KNOWN_VIN,
        documents: [
          expect.objectContaining({
            metadata: expect.objectContaining({ source: "service", id: "R-200" }),
          }),
        ],
        unavailableSources: {
          sales: {
            name: "UnavailableSourceFault",
            message: "The Sales System could not be fetched.",
            fix: expect.any(String),
          },
        },
      },
    });
    expect(reporter.problems).toEqual([saleApi.answerError]);
  });

  it("serves the cache of a source system when something unforeseen goes wrong on its path", async () => {
    const saleApi = new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] });
    const { searchingDocuments } = createSearchingDocuments({ saleApi });
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    saleApi.answerError = new TypeError("Cannot read properties of undefined");

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents,
    ).toContainEqual(
      expect.objectContaining({
        metadata: expect.objectContaining({ source: "sales", id: "S-100" }),
        fromCache: true,
      }),
    );
  });
});

describe("SearchingDocuments when a source system fails", () => {
  function createFailedSaleApi(answerError: Error) {
    const saleApi = new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] });
    saleApi.answerError = answerError;
    return saleApi;
  }

  function createFailedServiceSystemApi(answerError: Error) {
    const serviceSystemApi = new InMemoryServiceSystemApi(firstSearchClock, {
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
        documents: [
          expect.objectContaining({
            metadata: expect.objectContaining({ source: "sales", id: "S-100" }),
          }),
        ],
        unavailableSources: {
          service: {
            name: "UnavailableSourceFault",
            message: "The Service System could not be fetched.",
            fix: expect.any(String),
          },
        },
      },
    });
    expect(reporter.problems).toEqual([failedServiceSystemApiFault]);
  });

  it("counts the Sales System as failed when it does not answer within 5 seconds, answering within 5.5 seconds (scenario 3)", async () => {
    const { searchingDocuments } = createSearchingDocuments({
      saleApi: new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] }, 5_200),
    });

    const startedAt = Date.now();
    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(5_500);
    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: {
        vin: KNOWN_VIN,
        documents: [
          expect.objectContaining({
            metadata: expect.objectContaining({ source: "service", id: "R-200" }),
          }),
        ],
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
      new InMemorySaleApi(firstSearchClock, {
        [KNOWN_VIN]: [{ ...saleApiDocument, link: "javascript:alert(1)" }],
      }),
    ],
    [
      "lists a document whose content cannot be read",
      new InMemorySaleApi(firstSearchClock, {
        [KNOWN_VIN]: [{ ...saleApiDocument, issuedAt: "yesterday" }],
      }),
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
          documents: [
            expect.objectContaining({
              metadata: expect.objectContaining({ source: "service", id: "R-200" }),
            }),
          ],
          unavailableSources: {
            sales: expect.objectContaining({
              message: "The Sales System could not be fetched.",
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

describe("SearchingDocuments when a source system fails after it answered", () => {
  const failedSourceApiFault = new FailedSourceApiFault({
    message: "The Service System API answered 503.",
    fix: "Check that the Service System runs at the address SERVICE_URL names.",
  });

  it("returns the documents of its earlier answer, from the cache, with the time they were fetched (scenario 1)", async () => {
    const { searchingDocuments, serviceSystemApi, clock } = createSearchingDocuments();
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    serviceSystemApi.answerError = failedSourceApiFault;
    clock.currentTime = new Date("2026-11-30T10:03:00.000Z");

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: {
        vin: KNOWN_VIN,
        documents: [
          expect.objectContaining({
            metadata: expect.objectContaining({
              source: "sales",
              fetchedAt: "2026-11-30T10:03:00.000Z",
            }),
          }),
          {
            metadata: {
              source: "service",
              id: "R-200",
              type: "service-report",
              title: "First service",
              fetchedAt: FIRST_SEARCH_TIME,
              url: "https://service.example/records/R-200",
            },
            fromCache: true,
            content: serviceSystemApiRecord,
          },
        ],
      },
    });
  });

  it("returns the documents of its last answer when it answered twice with different documents (scenario 2)", async () => {
    const serviceSystemApiRecordsByVin = { [KNOWN_VIN]: [serviceSystemApiRecord] };
    const serviceSystemApi = new InMemoryServiceSystemApi(
      firstSearchClock,
      serviceSystemApiRecordsByVin,
    );
    const { searchingDocuments } = createSearchingDocuments({ serviceSystemApi });
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    serviceSystemApiRecordsByVin[KNOWN_VIN] = [
      { ...serviceSystemApiRecord, recordId: "R-201", title: "Second service" },
    ];
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    serviceSystemApi.answerError = failedSourceApiFault;

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents
          .filter((vehicleDocumentDTO) => vehicleDocumentDTO.metadata.source === "service")
          .map((vehicleDocumentDTO) => vehicleDocumentDTO.metadata.id),
    ).toEqual(["R-201"]);
  });

  it("never marks the documents of a source system that answers as from the cache, whatever is stored (scenario 3)", async () => {
    const { searchingDocuments, clock } = createSearchingDocuments();
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    clock.currentTime = new Date("2026-11-30T10:03:00.000Z");

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents,
    ).toEqual([
      expect.not.objectContaining({ fromCache: expect.anything() }),
      expect.not.objectContaining({ fromCache: expect.anything() }),
    ]);
    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents.map(
          (vehicleDocumentDTO) => vehicleDocumentDTO.metadata.fetchedAt,
        ),
    ).toEqual(["2026-11-30T10:03:00.000Z", "2026-11-30T10:03:00.000Z"]);
  });

  it("returns the stored documents and names the other unavailable when both fail and only one has a cache (scenario 4)", async () => {
    const saleApi = new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] });
    const serviceSystemApi = new InMemoryServiceSystemApi(firstSearchClock, {
      [KNOWN_VIN]: [serviceSystemApiRecord],
    });
    serviceSystemApi.answerError = failedSourceApiFault;
    const { searchingDocuments } = createSearchingDocuments({ saleApi, serviceSystemApi });
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    saleApi.answerError = new FailedSourceApiFault({
      message: "The Sales API answered 503.",
      fix: "…",
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: {
        vin: KNOWN_VIN,
        documents: [
          expect.objectContaining({
            metadata: expect.objectContaining({ source: "sales", id: "S-100" }),
            fromCache: true,
          }),
        ],
        unavailableSources: {
          service: expect.objectContaining({ name: "UnavailableSourceFault" }),
        },
      },
    });
  });

  it.each([
    ["exactly 10 minutes", "2026-11-30T10:10:00.000Z", true],
    ["more than 10 minutes", "2026-11-30T10:10:00.001Z", false],
  ])(
    "serves a cache fetched %s before the search only within 10 minutes (scenario 5)",
    async (_case, searchTime, isCacheServed) => {
      const { searchingDocuments, serviceSystemApi, clock } = createSearchingDocuments();
      await searchingDocuments.searchDocuments(KNOWN_VIN);
      serviceSystemApi.answerError = failedSourceApiFault;
      clock.currentTime = new Date(searchTime);

      const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

      expect(
        vehicleDocumentListDTO.type === "VehicleDocumentList" &&
          vehicleDocumentListDTO.data.documents.some(
            (vehicleDocumentDTO) => vehicleDocumentDTO.metadata.source === "service",
          ),
      ).toBe(isCacheServed);
      expect(
        vehicleDocumentListDTO.type === "VehicleDocumentList" &&
          vehicleDocumentListDTO.data.unavailableSources?.service !== undefined,
      ).toBe(!isCacheServed);
    },
  );

  it("still answers, and reports it, when the caches cannot be reached", async () => {
    const sourceCacheRepository = new InMemorySourceCacheRepository(
      new InMemoryClock(new Date(FIRST_SEARCH_TIME)),
    );
    sourceCacheRepository.answerError = new Error("connect ECONNREFUSED 127.0.0.1:6379");
    const serviceSystemApi = new InMemoryServiceSystemApi(firstSearchClock);
    serviceSystemApi.answerError = failedSourceApiFault;
    const { searchingDocuments, reporter } = createSearchingDocuments({
      serviceSystemApi,
      sourceCacheRepository,
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);
    await new Promise((resolve) => setImmediate(resolve));

    expect(vehicleDocumentListDTO).toEqual({
      type: "VehicleDocumentList",
      data: expect.objectContaining({
        documents: [
          expect.objectContaining({ metadata: expect.objectContaining({ source: "sales" }) }),
        ],
        unavailableSources: {
          service: expect.objectContaining({ name: "UnavailableSourceFault" }),
        },
      }),
    });
    // the Service System's failure, the Sales System's cache not written, the Service System's cache not read
    expect(reporter.problems).toHaveLength(3);
  });
});

describe("SearchingDocuments when a source system answers too late", () => {
  afterEach(() => jest.useRealTimers());

  it("still stores the late answer, and serves it when the source system then fails (DOCVIEWER-FR-013)", async () => {
    jest.useFakeTimers();
    const serviceSystemApi = new InMemoryServiceSystemApi(
      firstSearchClock,
      { [KNOWN_VIN]: [serviceSystemApiRecord] },
      6_000,
    );
    const { searchingDocuments } = createSearchingDocuments({ serviceSystemApi });
    const lateSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(6_000);
    const lateSearchDTO = await lateSearchPromise;
    serviceSystemApi.answerError = new FailedSourceApiFault({
      message: "The Service System API answered 503.",
      fix: "…",
    });

    const failedSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(6_000);
    const failedSearchDTO = await failedSearchPromise;

    expect(
      lateSearchDTO.type === "VehicleDocumentList" && lateSearchDTO.data.unavailableSources,
    ).toHaveProperty("service");
    expect(
      failedSearchDTO.type === "VehicleDocumentList" && failedSearchDTO.data.documents,
    ).toContainEqual(
      expect.objectContaining({
        metadata: expect.objectContaining({ source: "service", id: "R-200" }),
        fromCache: true,
      }),
    );
  });
});

describe("SearchingDocuments when the cache cannot be read", () => {
  /** Metadata the cache could hold for the record, so only what a case breaks makes it unreadable. */
  const cachedRecordMetadata = {
    source: "service",
    id: "R-200",
    type: "service-report",
    title: "First service",
    fetchedAt: FIRST_SEARCH_TIME,
    url: "https://service.example/records/R-200",
  };

  it.each([
    ["is no JSON", "{not json", "FailedSourceCacheStoreFault"],
    [
      "holds no list of documents",
      JSON.stringify({ documents: [] }),
      "MalformedSourceDocumentFault",
    ],
    [
      "holds a fetchedAt that is a number",
      JSON.stringify([
        { metadata: { ...cachedRecordMetadata, fetchedAt: 1 }, content: serviceSystemApiRecord },
      ]),
      "MalformedSourceDocumentFault",
    ],
    [
      "holds a fetchedAt that is no time",
      JSON.stringify([
        {
          metadata: { ...cachedRecordMetadata, fetchedAt: "soon" },
          content: serviceSystemApiRecord,
        },
      ]),
      "MalformedSourceDocumentFault",
    ],
    [
      "holds a record whose content cannot be read",
      JSON.stringify([
        {
          metadata: cachedRecordMetadata,
          content: { ...serviceSystemApiRecord, performedAt: "yesterday" },
        },
      ]),
      "MalformedSourceDocumentFault",
    ],
  ])(
    "names the failed source system unavailable when its cache %s, and reports it",
    async (_case, sourceCacheText, problemName) => {
      const clock = new InMemoryClock(new Date(FIRST_SEARCH_TIME));
      const sourceCacheRepository = new InMemorySourceCacheRepository(clock);
      sourceCacheRepository.keepSourceCacheText("service", KNOWN_VIN, sourceCacheText);
      const serviceSystemApi = new InMemoryServiceSystemApi(firstSearchClock);
      serviceSystemApi.answerError = new FailedSourceApiFault({
        message: "The Service System API answered 503.",
        fix: "…",
      });
      const { searchingDocuments, reporter } = createSearchingDocuments({
        serviceSystemApi,
        clock,
        sourceCacheRepository,
      });

      const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

      expect(
        vehicleDocumentListDTO.type === "VehicleDocumentList" &&
          vehicleDocumentListDTO.data.unavailableSources,
      ).toHaveProperty("service");
      expect(reporter.problems.map((problemError) => problemError.name)).toContain(problemName);
      expect(
        JSON.stringify(reporter.problems.map((problemError) => problemError.message)),
      ).not.toContain("not json");
    },
  );

  it("serves a cached record as its own source system's, whatever source the record names", async () => {
    const clock = new InMemoryClock(new Date(FIRST_SEARCH_TIME));
    const sourceCacheRepository = new InMemorySourceCacheRepository(clock);
    sourceCacheRepository.keepSourceCacheText(
      "service",
      KNOWN_VIN,
      JSON.stringify([
        {
          metadata: { ...cachedRecordMetadata, source: "sales" },
          content: serviceSystemApiRecord,
        },
      ]),
    );
    const serviceSystemApi = new InMemoryServiceSystemApi(firstSearchClock);
    serviceSystemApi.answerError = new FailedSourceApiFault({
      message: "The Service System API answered 503.",
      fix: "…",
    });
    const { searchingDocuments } = createSearchingDocuments({
      serviceSystemApi,
      clock,
      sourceCacheRepository,
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents,
    ).toContainEqual(
      expect.objectContaining({
        metadata: expect.objectContaining({ source: "service", id: "R-200" }),
        fromCache: true,
      }),
    );
  });
});

describe("SearchingDocuments when a source system that answered then answers too late", () => {
  afterEach(() => jest.useRealTimers());

  it("serves its cache, not naming it unavailable (DOCVIEWER-FR-014)", async () => {
    jest.useFakeTimers();
    const serviceSystemApi = new InMemoryServiceSystemApi(firstSearchClock, {
      [KNOWN_VIN]: [serviceSystemApiRecord],
    });
    const { searchingDocuments } = createSearchingDocuments({ serviceSystemApi });
    const firstSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(0);
    await firstSearchPromise;
    const lateServiceSystemApi = new InMemoryServiceSystemApi(
      firstSearchClock,
      { [KNOWN_VIN]: [serviceSystemApiRecord] },
      6_000,
    );
    serviceSystemApi.fetchVehicleRecords =
      lateServiceSystemApi.fetchVehicleRecords.bind(lateServiceSystemApi);

    const lateSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(5_000);
    const vehicleDocumentListDTO = await lateSearchPromise;

    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" && vehicleDocumentListDTO.data,
    ).toEqual(
      expect.objectContaining({
        documents: expect.arrayContaining([
          expect.objectContaining({
            metadata: expect.objectContaining({ source: "service", id: "R-200" }),
            fromCache: true,
          }),
        ]),
      }),
    );
    expect(vehicleDocumentListDTO.data).not.toHaveProperty("unavailableSources");
    await jest.advanceTimersByTimeAsync(1_000);
  });
});

describe("SearchingDocuments when searches of the same VIN come at the same time", () => {
  afterEach(() => jest.useRealTimers());

  it("sends no second request to a source system on its way, both searches getting its outcome (scenario 1)", async () => {
    jest.useFakeTimers();
    const { searchingDocuments, saleApi, serviceSystemApi } = createSearchingDocuments({
      saleApi: new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] }, 1_000),
      serviceSystemApi: new InMemoryServiceSystemApi(
        firstSearchClock,
        { [KNOWN_VIN]: [serviceSystemApiRecord] },
        1_000,
      ),
    });

    const firstSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(500);
    const secondSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(500);
    const [firstSearchDTO, secondSearchDTO] = await Promise.all([
      firstSearchPromise,
      secondSearchPromise,
    ]);

    expect(saleApi.requestedVins).toEqual([KNOWN_VIN]);
    expect(serviceSystemApi.requestedVins).toEqual([KNOWN_VIN]);
    expect(secondSearchDTO).toEqual(firstSearchDTO);
    expect(
      secondSearchDTO.type === "VehicleDocumentList" && secondSearchDTO.data.documents,
    ).toHaveLength(2);
  });

  it("gives each search waiting on a request that failed the source system as failed (scenario 1)", async () => {
    jest.useFakeTimers();
    const saleApi = new InMemorySaleApi(
      firstSearchClock,
      { [KNOWN_VIN]: [saleApiDocument] },
      1_000,
    );
    saleApi.answerError = new FailedSourceApiFault({
      message: "The Sales API answered 503.",
      fix: "…",
    });
    const { searchingDocuments } = createSearchingDocuments({ saleApi });

    const firstSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(500);
    const secondSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(500);
    const [firstSearchDTO, secondSearchDTO] = await Promise.all([
      firstSearchPromise,
      secondSearchPromise,
    ]);

    expect(saleApi.requestedVins).toEqual([KNOWN_VIN]);
    for (const searchDTO of [firstSearchDTO, secondSearchDTO]) {
      expect(searchDTO.type === "VehicleDocumentList" && searchDTO.data.unavailableSources).toEqual(
        {
          sales: expect.objectContaining({ message: "The Sales System could not be fetched." }),
        },
      );
    }
  });

  it("sends no new request for a search cancelled while its request was on its way, and stores that request's answer (scenario 2)", async () => {
    jest.useFakeTimers();
    const serviceSystemApi = new InMemoryServiceSystemApi(
      firstSearchClock,
      { [KNOWN_VIN]: [serviceSystemApiRecord] },
      1_000,
    );
    const { searchingDocuments } = createSearchingDocuments({ serviceSystemApi });

    // the cancelled search is left unread: its requests still run to their end
    searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(300);
    const searchAgainPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(700);
    const searchAgainDTO = await searchAgainPromise;
    serviceSystemApi.answerError = new FailedSourceApiFault({
      message: "The Service System API answered 503.",
      fix: "…",
    });
    const failedSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(1_000);
    const failedSearchDTO = await failedSearchPromise;

    expect(serviceSystemApi.requestedVins).toEqual([KNOWN_VIN, KNOWN_VIN]);
    expect(
      searchAgainDTO.type === "VehicleDocumentList" && searchAgainDTO.data.documents,
    ).toContainEqual(
      expect.objectContaining({
        metadata: expect.objectContaining({ source: "service", id: "R-200" }),
      }),
    );
    expect(
      failedSearchDTO.type === "VehicleDocumentList" && failedSearchDTO.data.documents,
    ).toContainEqual(
      expect.objectContaining({
        metadata: expect.objectContaining({ source: "service", id: "R-200" }),
        fromCache: true,
      }),
    );
  });

  it("asks a source system for another VIN at once while a request for one VIN is on its way (scenario 3)", async () => {
    jest.useFakeTimers();
    const { searchingDocuments, saleApi } = createSearchingDocuments({
      saleApi: new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] }, 1_000),
    });

    const firstSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(500);
    const otherSearchPromise = searchingDocuments.searchDocuments("WVWZZZ1JZXW000009");
    await jest.advanceTimersByTimeAsync(0);

    expect(saleApi.requestedVins).toEqual([KNOWN_VIN, "WVWZZZ1JZXW000009"]);
    await jest.advanceTimersByTimeAsync(1_000);
    await Promise.all([firstSearchPromise, otherSearchPromise]);
  });

  it("counts the source system as failed for a search waiting on a request not answered within 5 seconds of when it was sent (scenario 4)", async () => {
    jest.useFakeTimers();
    const { searchingDocuments, clock } = createSearchingDocuments({
      saleApi: new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] }, 6_000),
    });

    const firstSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(3_000);
    clock.currentTime = new Date(Date.parse(FIRST_SEARCH_TIME) + 3_000);
    let waitingSearchDTO:
      | Awaited<ReturnType<typeof searchingDocuments.searchDocuments>>
      | undefined;
    searchingDocuments.searchDocuments(KNOWN_VIN).then((searchDTO) => {
      waitingSearchDTO = searchDTO;
    });
    await jest.advanceTimersByTimeAsync(2_000);

    expect(
      waitingSearchDTO?.type === "VehicleDocumentList" && waitingSearchDTO.data.unavailableSources,
    ).toEqual({
      sales: expect.objectContaining({
        message: "The Sales System did not answer within 5 seconds.",
      }),
    });
    await jest.advanceTimersByTimeAsync(1_000);
    await firstSearchPromise;
  });

  it("locks again, sending its own request, where the request it waited on ended before it listened", async () => {
    const { searchingDocuments, sourceRequestLock, saleApi } = createSearchingDocuments();
    await sourceRequestLock.lockSourceRequest(
      `sales:${KNOWN_VIN}`,
      new Date(Date.parse(FIRST_SEARCH_TIME) + 30_000),
    );
    sourceRequestLock.isEndedBeforeWait = true;

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(saleApi.requestedVins).toEqual([KNOWN_VIN]);
    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents,
    ).toHaveLength(2);
  });

  it("stops locking again once its 5 seconds are over, where each request it waited on ended before it listened", async () => {
    const clock = new InMemoryClock(new Date(FIRST_SEARCH_TIME));
    let lockCount = 0;
    const sourceRequestLock: ForLockingSourceRequest = {
      lockSourceRequest: async (requestKey) => {
        if (!requestKey.startsWith("sales:")) {
          return undefined;
        }
        lockCount += 1;
        return {
          holder: SourceRequestLockHolder.others,
          requestKey,
          requestId: `request-${lockCount}`,
          lockedAt: clock.readCurrentTime(),
        };
      },
      unlockSourceRequest: async () => undefined,
      waitForSourceRequest: async () => {
        clock.currentTime = new Date(clock.currentTime.getTime() + 2_000);
        return SourceRequestEnding.missed;
      },
    };
    const saleApi = new InMemorySaleApi(clock, { [KNOWN_VIN]: [saleApiDocument] });
    const searchingDocuments = new SearchingDocuments({
      saleApi,
      serviceSystemApi: new InMemoryServiceSystemApi(clock, {
        [KNOWN_VIN]: [serviceSystemApiRecord],
      }),
      sourceCacheRepository: new InMemorySourceCacheRepository(clock),
      sourceRequestLock,
      clock,
      reporter: new InMemoryReporter(),
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(lockCount).toBe(3);
    expect(saleApi.requestedVins).toEqual([]);
    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.unavailableSources,
    ).toEqual({
      sales: expect.objectContaining({
        message: "The Sales System did not answer within 5 seconds.",
      }),
    });
  });

  it("tells the searches waiting that the request failed where its answer could not be cached, so they serve none", async () => {
    jest.useFakeTimers();
    const { searchingDocuments, saleApi, sourceCacheRepository } = createSearchingDocuments({
      saleApi: new InMemorySaleApi(firstSearchClock, { [KNOWN_VIN]: [saleApiDocument] }, 1_000),
    });
    sourceCacheRepository.answerError = new Error("Redis did not store the cache.");

    const firstSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(500);
    const waitingSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await jest.advanceTimersByTimeAsync(500);
    const [firstSearchDTO, waitingSearchDTO] = await Promise.all([
      firstSearchPromise,
      waitingSearchPromise,
    ]);

    expect(saleApi.requestedVins).toEqual([KNOWN_VIN]);
    expect(
      firstSearchDTO.type === "VehicleDocumentList" && firstSearchDTO.data.unavailableSources,
    ).toBeUndefined();
    expect(
      waitingSearchDTO.type === "VehicleDocumentList" && waitingSearchDTO.data.unavailableSources,
    ).toEqual({
      sales: expect.objectContaining({ message: "The Sales System could not be fetched." }),
    });
  });

  it("sends its own request, and reports it, when the lock is out of reach while it waits", async () => {
    const { searchingDocuments, sourceRequestLock, saleApi, reporter } = createSearchingDocuments();
    await sourceRequestLock.lockSourceRequest(
      `sales:${KNOWN_VIN}`,
      new Date(Date.parse(FIRST_SEARCH_TIME) + 30_000),
    );
    sourceRequestLock.waitError = new FailedSourceRequestLockFault({
      message: "Redis did not tell how a request to a source system ended.",
      fix: "…",
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(saleApi.requestedVins).toEqual([KNOWN_VIN]);
    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents,
    ).toHaveLength(2);
    expect(reporter.problems).toEqual([sourceRequestLock.waitError]);
  });

  it("sends its own request, and reports it, when the requests on their way cannot be known", async () => {
    const { searchingDocuments, sourceRequestLock, saleApi, reporter } = createSearchingDocuments();
    sourceRequestLock.answerError = new FailedSourceRequestLockFault({
      message: "Redis did not lock a request to a source system.",
      fix: "…",
    });

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(saleApi.requestedVins).toEqual([KNOWN_VIN]);
    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.documents,
    ).toHaveLength(2);
    expect(reporter.problems).toEqual([
      sourceRequestLock.answerError,
      sourceRequestLock.answerError,
    ]);
  });
});

describe("SearchingDocuments when a source system keeps failing", () => {
  // the breaker, cockatiel's, reads Date.now(): only the date is faked, the timers run as they do
  beforeEach(() =>
    jest.useFakeTimers({
      now: new Date(FIRST_SEARCH_TIME),
      doNotFake: [
        "hrtime",
        "nextTick",
        "performance",
        "queueMicrotask",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "requestIdleCallback",
        "cancelIdleCallback",
        "setImmediate",
        "clearImmediate",
        "setInterval",
        "clearInterval",
        "setTimeout",
        "clearTimeout",
      ],
    }),
  );
  afterEach(() => jest.useRealTimers());

  /** Moves the twins' clock and the date the breaker reads on together. */
  function advanceSearchTime(clock: InMemoryClock, advanceMs: number) {
    clock.currentTime = new Date(clock.currentTime.getTime() + advanceMs);
    jest.setSystemTime(clock.currentTime);
  }

  const OTHER_VIN = "2HGCM82633A004352";

  const failedSaleApiFault = new FailedSourceApiFault({
    message: "The Sales API answered 503.",
    fix: "…",
  });

  /** A search whose Sales System's request fails, the breaker it counts settled before the next. */
  async function searchWithSalesFailing(
    searchingDocuments: SearchingDocuments,
    saleApi: InMemorySaleApi,
    vinText = KNOWN_VIN,
  ) {
    saleApi.answerError = failedSaleApiFault;
    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(vinText);
    await new Promise(setImmediate);
    return vehicleDocumentListDTO;
  }

  function createSearchingDocumentsOverOneClock(answerDelayMs = 0) {
    const clock = new InMemoryClock(new Date(FIRST_SEARCH_TIME));
    return createSearchingDocuments({
      clock,
      saleApi: new InMemorySaleApi(clock, { [KNOWN_VIN]: [saleApiDocument] }, answerDelayMs),
    });
  }

  it("does not ask a source system whose last 5 requests failed, within 30 s of the last, serving its cache marked as from it (scenario 1)", async () => {
    const { searchingDocuments, saleApi, clock } = createSearchingDocumentsOverOneClock();
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    for (let failedSearchCount = 0; failedSearchCount < 5; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }

    advanceSearchTime(clock, 29_000);
    saleApi.answerError = undefined;
    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(saleApi.requestedVins).toHaveLength(6);
    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" && vehicleDocumentListDTO.data,
    ).toEqual(
      expect.objectContaining({
        documents: expect.arrayContaining([
          expect.objectContaining({
            metadata: expect.objectContaining({
              source: "sales",
              id: "S-100",
              fetchedAt: FIRST_SEARCH_TIME,
            }),
            fromCache: true,
          }),
        ]),
      }),
    );
    expect(vehicleDocumentListDTO.data).not.toHaveProperty("unavailableSources");
  });

  it("reports a source system's breaker once as it opens, and each search it is not asked for meanwhile (scenario 1)", async () => {
    const { searchingDocuments, saleApi, reporter } = createSearchingDocumentsOverOneClock();
    for (let failedSearchCount = 0; failedSearchCount < 7; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }

    expect(reporter.problems.filter(({ name }) => name === "OpenSourceBreakerFault")).toEqual([
      expect.objectContaining({ message: expect.stringContaining("Sales System") }),
    ]);
    expect(reporter.problems.filter(({ name }) => name === "FailedSourceApiFault")).toHaveLength(5);
    expect(
      reporter.problems.filter((problemError) => problemError instanceof CircuitBreakerFault),
    ).toEqual([
      expect.objectContaining({ message: expect.stringContaining("sales") }),
      expect.objectContaining({ message: expect.stringContaining("sales") }),
    ]);
  });

  it("names a source system whose breaker is open, with no cache, unavailable, without waiting for it (scenario 2)", async () => {
    const { searchingDocuments, saleApi } = createSearchingDocumentsOverOneClock(1_000);
    for (let failedSearchCount = 0; failedSearchCount < 5; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }

    // Date is faked in this block: the time a search takes is read from the clock it leaves alone
    const startedAt = performance.now();
    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);
    const elapsedMs = performance.now() - startedAt;

    expect(elapsedMs).toBeLessThan(300);
    expect(saleApi.requestedVins).toHaveLength(5);
    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.unavailableSources,
    ).toEqual({
      sales: expect.objectContaining({ message: "The Sales System could not be fetched." }),
    });
    // 5 failed requests of 1 s each come before the search timed
  }, 10_000);

  it("names a source system whose breaker is open and whose cache is older than 10 minutes unavailable (scenario 2)", async () => {
    const { searchingDocuments, saleApi, clock } = createSearchingDocumentsOverOneClock();
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    advanceSearchTime(clock, 600_001);
    for (let failedSearchCount = 0; failedSearchCount < 5; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }

    const vehicleDocumentListDTO = await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(saleApi.requestedVins).toHaveLength(6);
    expect(
      vehicleDocumentListDTO.type === "VehicleDocumentList" &&
        vehicleDocumentListDTO.data.unavailableSources,
    ).toEqual({
      sales: expect.objectContaining({ message: "The Sales System could not be fetched." }),
    });
  });

  it("asks a source system whose breaker was open 30 s once, a search meanwhile waiting on its answer, then as usual again once it answers (scenario 3)", async () => {
    const { searchingDocuments, saleApi, clock } = createSearchingDocumentsOverOneClock(100);
    for (let failedSearchCount = 0; failedSearchCount < 5; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }

    advanceSearchTime(clock, 30_000);
    saleApi.answerError = undefined;
    const [trialSearchDTO] = await Promise.all([
      searchingDocuments.searchDocuments(KNOWN_VIN),
      searchingDocuments.searchDocuments(OTHER_VIN),
    ]);
    await new Promise(setImmediate);
    expect(saleApi.requestedVins).toEqual([...Array(5).fill(KNOWN_VIN), KNOWN_VIN, OTHER_VIN]);
    expect(trialSearchDTO.type === "VehicleDocumentList" && trialSearchDTO.data).toEqual(
      expect.objectContaining({
        documents: expect.arrayContaining([
          expect.objectContaining({ metadata: expect.objectContaining({ source: "sales" }) }),
        ]),
      }),
    );

    await searchingDocuments.searchDocuments(OTHER_VIN);

    expect(saleApi.requestedVins).toEqual([...Array(6).fill(KNOWN_VIN), OTHER_VIN, OTHER_VIN]);
  });

  it("opens a source system's breaker 30 s more when its one trial request fails (scenario 3)", async () => {
    const { searchingDocuments, saleApi, clock } = createSearchingDocumentsOverOneClock();
    for (let failedSearchCount = 0; failedSearchCount < 5; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }

    advanceSearchTime(clock, 30_000);
    await searchWithSalesFailing(searchingDocuments, saleApi);
    advanceSearchTime(clock, 29_000);
    saleApi.answerError = undefined;
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    expect(saleApi.requestedVins).toHaveLength(6);

    advanceSearchTime(clock, 1_000);
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    expect(saleApi.requestedVins).toHaveLength(7);
  });

  it("opens a source system's breaker once for requests that were on their way before it opened and fail after (scenario 1)", async () => {
    const { searchingDocuments, saleApi, reporter } = createSearchingDocumentsOverOneClock(100);
    saleApi.answerError = failedSaleApiFault;
    const vinTexts = Array.from({ length: 10 }, (_, vinIndex) => `1HGCM82633A00435${vinIndex}`);

    await Promise.all(vinTexts.map((vinText) => searchingDocuments.searchDocuments(vinText)));
    await new Promise(setImmediate);

    expect(saleApi.requestedVins).toHaveLength(10);
    expect(reporter.problems.filter(({ name }) => name === "OpenSourceBreakerFault")).toHaveLength(
      1,
    );
  });

  it("still asks a source system that failed fewer than 5 requests in a row, answered, then failed again (scenario 4)", async () => {
    const { searchingDocuments, saleApi } = createSearchingDocumentsOverOneClock();
    for (let failedSearchCount = 0; failedSearchCount < 4; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }
    saleApi.answerError = undefined;
    await searchingDocuments.searchDocuments(KNOWN_VIN);
    await new Promise(setImmediate);
    await searchWithSalesFailing(searchingDocuments, saleApi);

    await searchingDocuments.searchDocuments(KNOWN_VIN);

    expect(saleApi.requestedVins).toHaveLength(7);
  });

  it("counts no failure for a search that waited on another's request (scenario 1)", async () => {
    const { searchingDocuments, saleApi } = createSearchingDocumentsOverOneClock(100);
    for (let failedSearchCount = 0; failedSearchCount < 2; failedSearchCount += 1) {
      saleApi.answerError = failedSaleApiFault;
      await Promise.all([
        searchingDocuments.searchDocuments(KNOWN_VIN),
        searchingDocuments.searchDocuments(KNOWN_VIN),
      ]);
      await new Promise(setImmediate);
    }
    for (let failedSearchCount = 0; failedSearchCount < 2; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }

    await searchWithSalesFailing(searchingDocuments, saleApi);

    expect(saleApi.requestedVins).toHaveLength(5);
  });

  it("takes the trial only by a search that sends its request, one waiting on its VIN's request leaving it to a search of another VIN (scenario 3)", async () => {
    const { searchingDocuments, saleApi, clock, sourceRequestLock } =
      createSearchingDocumentsOverOneClock();
    for (let failedSearchCount = 0; failedSearchCount < 5; failedSearchCount += 1) {
      await searchWithSalesFailing(searchingDocuments, saleApi);
    }
    advanceSearchTime(clock, 30_000);
    saleApi.answerError = undefined;
    const othersSourceRequestLock = await sourceRequestLock.lockSourceRequest(
      `sales:${KNOWN_VIN}`,
      new Date(clock.currentTime.getTime() + 30_000),
    );

    const waitingSearchPromise = searchingDocuments.searchDocuments(KNOWN_VIN);
    await new Promise(setImmediate);
    await searchingDocuments.searchDocuments(OTHER_VIN);
    if (othersSourceRequestLock !== undefined) {
      await sourceRequestLock.unlockSourceRequest(othersSourceRequestLock, false);
    }
    await waitingSearchPromise;

    expect(saleApi.requestedVins).toEqual([...Array(5).fill(KNOWN_VIN), OTHER_VIN]);
  });
});
