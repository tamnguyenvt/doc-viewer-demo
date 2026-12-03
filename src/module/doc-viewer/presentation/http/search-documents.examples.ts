import type { DocViewerDTOs, FaultDTOs } from "../../app/port/in/searching-documents.port";

interface SearchDocumentsExample<Value> {
  summary: string;
  value: Value;
}

/** The contract's examples of each answer of the search, by status, then by name; the README runs a command-line example of each, under a heading of its name (NOTE-012). */
export const SEARCH_DOCUMENTS_EXAMPLES_BY_STATUS = {
  "200": {
    bothSourcesAnswered: {
      summary:
        "Both source systems answered: every document of the vehicle, grouped by source system.",
      value: {
        searchInput: {
          source: "vehicle",
          vin: "1HGCM82633A004352",
        },
        sources: {
          sales: {
            fromCache: false,
            documents: [
              {
                metadata: {
                  source: "sales",
                  id: "SL-1001",
                  type: "purchase-contract",
                  title: "Purchase contract",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://sales.example/documents/SL-1001",
                },
                content: {
                  documentId: "SL-1001",
                  documentType: "purchase-contract",
                  title: "Purchase contract",
                  issuedAt: "2023-05-10T09:00:00.000Z",
                  link: "https://sales.example/documents/SL-1001",
                },
              },
              {
                metadata: {
                  source: "sales",
                  id: "SL-1002",
                  type: "warranty",
                  title: "Extended warranty",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://sales.example/documents/SL-1002",
                },
                content: {
                  documentId: "SL-1002",
                  documentType: "warranty",
                  title: "Extended warranty",
                  issuedAt: "2024-02-01T14:30:00.000Z",
                  link: "https://sales.example/documents/SL-1002",
                },
              },
            ],
          },
          service: {
            fromCache: false,
            documents: [
              {
                metadata: {
                  source: "service",
                  id: "SR-3001",
                  type: "service-report",
                  title: "First service",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://service.example/records/SR-3001",
                },
                content: {
                  recordId: "SR-3001",
                  category: "service-report",
                  title: "First service",
                  performedAt: "2023-11-20T08:00:00.000Z",
                  url: "https://service.example/records/SR-3001",
                },
              },
              {
                metadata: {
                  source: "service",
                  id: "SR-3002",
                  type: "repair-order",
                  title: "Brake pads replaced",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://service.example/records/SR-3002",
                },
                content: {
                  recordId: "SR-3002",
                  category: "repair-order",
                  title: "Brake pads replaced",
                  performedAt: "2024-08-05T10:45:00.000Z",
                  url: "https://service.example/records/SR-3002",
                },
              },
            ],
          },
        },
      },
    },
    vinWithoutDocuments: {
      summary:
        "A valid VIN neither source system holds documents for: each group empty, not an error.",
      value: {
        searchInput: {
          source: "vehicle",
          vin: "2T1BURHE0JC000003",
        },
        sources: {
          sales: {
            fromCache: false,
            documents: [],
          },
          service: {
            fromCache: false,
            documents: [],
          },
        },
      },
    },
    salesServedFromCache: {
      summary:
        "The Sales System failed: its documents come from its cache, fromCache true, each with the time it was fetched; possibly out of date.",
      value: {
        searchInput: {
          source: "vehicle",
          vin: "1HGCM82633A004352",
        },
        sources: {
          sales: {
            fromCache: true,
            documents: [
              {
                metadata: {
                  source: "sales",
                  id: "SL-1001",
                  type: "purchase-contract",
                  title: "Purchase contract",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://sales.example/documents/SL-1001",
                },
                content: {
                  documentId: "SL-1001",
                  documentType: "purchase-contract",
                  title: "Purchase contract",
                  issuedAt: "2023-05-10T09:00:00.000Z",
                  link: "https://sales.example/documents/SL-1001",
                },
              },
              {
                metadata: {
                  source: "sales",
                  id: "SL-1002",
                  type: "warranty",
                  title: "Extended warranty",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://sales.example/documents/SL-1002",
                },
                content: {
                  documentId: "SL-1002",
                  documentType: "warranty",
                  title: "Extended warranty",
                  issuedAt: "2024-02-01T14:30:00.000Z",
                  link: "https://sales.example/documents/SL-1002",
                },
              },
            ],
          },
          service: {
            fromCache: false,
            documents: [
              {
                metadata: {
                  source: "service",
                  id: "SR-3001",
                  type: "service-report",
                  title: "First service",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://service.example/records/SR-3001",
                },
                content: {
                  recordId: "SR-3001",
                  category: "service-report",
                  title: "First service",
                  performedAt: "2023-11-20T08:00:00.000Z",
                  url: "https://service.example/records/SR-3001",
                },
              },
              {
                metadata: {
                  source: "service",
                  id: "SR-3002",
                  type: "repair-order",
                  title: "Brake pads replaced",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://service.example/records/SR-3002",
                },
                content: {
                  recordId: "SR-3002",
                  category: "repair-order",
                  title: "Brake pads replaced",
                  performedAt: "2024-08-05T10:45:00.000Z",
                  url: "https://service.example/records/SR-3002",
                },
              },
            ],
          },
        },
      },
    },
    salesCouldNotBeFetched: {
      summary:
        "The Sales System failed and nothing of it is cached: the Service System's documents, the Sales System named unavailable with the reason.",
      value: {
        searchInput: {
          source: "vehicle",
          vin: "JH4KA9650MC000002",
        },
        sources: {
          service: {
            fromCache: false,
            documents: [
              {
                metadata: {
                  source: "service",
                  id: "SR-4001",
                  type: "inspection",
                  title: "Annual inspection",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://service.example/records/SR-4001",
                },
                content: {
                  recordId: "SR-4001",
                  category: "inspection",
                  title: "Annual inspection",
                  performedAt: "2024-04-12T13:20:00.000Z",
                  url: "https://service.example/records/SR-4001",
                },
              },
            ],
          },
        },
        unavailableSources: {
          sales: {
            name: "UnavailableSourceFault",
            message: "The Sales System could not be fetched.",
            fix: "Try again in a moment; the other source system's documents are still listed.",
          },
        },
      },
    },
    salesDidNotAnswerInTime: {
      summary:
        "The Sales System did not answer within 5 seconds and nothing of it is cached: the Service System's documents, the Sales System named unavailable with the reason.",
      value: {
        searchInput: {
          source: "vehicle",
          vin: "JH4KA9650MC000002",
        },
        sources: {
          service: {
            fromCache: false,
            documents: [
              {
                metadata: {
                  source: "service",
                  id: "SR-4001",
                  type: "inspection",
                  title: "Annual inspection",
                  fetchedAt: "2026-11-30T10:00:00.000Z",
                  url: "https://service.example/records/SR-4001",
                },
                content: {
                  recordId: "SR-4001",
                  category: "inspection",
                  title: "Annual inspection",
                  performedAt: "2024-04-12T13:20:00.000Z",
                  url: "https://service.example/records/SR-4001",
                },
              },
            ],
          },
        },
        unavailableSources: {
          sales: {
            name: "UnavailableSourceFault",
            message: "The Sales System did not answer within 5 seconds.",
            fix: "Try again in a moment; the other source system's documents are still listed.",
          },
        },
      },
    },
  },
  "400": {
    invalidVin: {
      summary:
        "The VIN is refused with its reason: not 17 characters, a character that is neither letter nor digit, or I, O or Q.",
      value: {
        name: "InvalidVinFault",
        message: "A VIN is 17 characters long; this one has 16.",
        fix: "Type the vehicle's 17-character VIN as it is printed on its documents.",
      },
    },
  },
  "404": {
    pathNotFound: {
      summary:
        "The path names no search: the VIN is empty or holds a /, or the path is none the service answers.",
      value: {
        name: "PathNotFoundFault",
        message: "No search answers at this path.",
        fix: "Search a vehicle's documents at /vehicles/<its 17-character VIN>/documents.",
      },
    },
  },
  "503": {
    noSourceYieldsDocuments: {
      summary: "Neither source system answered and neither has a cache.",
      value: {
        name: "UnavailableSourcesFault",
        message:
          "None of the source systems yields documents for this VIN: the Sales System, the Service System.",
        fix: "Try again in a moment; if it keeps failing, tell whoever runs the Document Viewer.",
      },
    },
  },
  "500": {
    internalFault: {
      summary:
        "Something went wrong on the Document Viewer's side; nothing of its insides is told.",
      value: {
        name: "InternalFault",
        message: "Something went wrong on our side.",
        fix: "Try again in a moment; if it keeps failing, tell whoever runs the Document Viewer.",
      },
    },
  },
} satisfies {
  "200": Record<string, SearchDocumentsExample<DocViewerDTOs.SearchDocumentsOutcome["data"]>>;
  "400": Record<string, SearchDocumentsExample<FaultDTOs.Fault["data"]>>;
  "404": Record<string, SearchDocumentsExample<FaultDTOs.Fault["data"]>>;
  "503": Record<string, SearchDocumentsExample<FaultDTOs.Fault["data"]>>;
  "500": Record<string, SearchDocumentsExample<FaultDTOs.Fault["data"]>>;
};
