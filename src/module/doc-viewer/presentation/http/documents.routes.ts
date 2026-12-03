import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { z } from "../../../shared/app/port/in/index";
import {
  DocViewerDTOs,
  FaultDTOs,
  type SearchingDocumentsUseCase,
} from "../../app/port/in/searching-documents.port";
import { SEARCH_DOCUMENTS_EXAMPLES_BY_STATUS } from "./search-documents.examples";

const searchDocumentsRoute = createRoute({
  method: "get",
  path: "/vehicles/{vin}/documents",
  summary: "Every document of a vehicle, from the Sales System and the Service System, by its VIN",
  request: {
    params: z.object({
      vin: z.string().openapi({
        description:
          "The vehicle's VIN: 17 letters and digits, none of I, O or Q; spaces around it are trimmed and its case ignored; its check digit is not checked.",
        example: "1HGCM82633A004352",
      }),
    }),
  },
  responses: {
    200: {
      description:
        "Every document of the vehicle, grouped by source system in sources, each group's fromCache telling it comes from that source system's cache; a source system that yields nothing is named in unavailableSources, with the reason.",
      content: {
        "application/json": {
          schema: DocViewerDTOs.SearchDocumentsOutcome.shape.data,
          examples: SEARCH_DOCUMENTS_EXAMPLES_BY_STATUS["200"],
        },
      },
    },
    400: {
      description: "The VIN is refused, with its reason; no source system is asked.",
      content: {
        "application/json": {
          schema: FaultDTOs.Fault.shape.data,
          examples: SEARCH_DOCUMENTS_EXAMPLES_BY_STATUS["400"],
        },
      },
    },
    404: {
      description:
        "The path names no search: the VIN is empty or holds a /, or the path is none the service answers.",
      content: {
        "application/json": {
          schema: FaultDTOs.Fault.shape.data,
          examples: SEARCH_DOCUMENTS_EXAMPLES_BY_STATUS["404"],
        },
      },
    },
    503: {
      description: "Neither source system yields anything; the reason names both.",
      content: {
        "application/json": {
          schema: FaultDTOs.Fault.shape.data,
          examples: SEARCH_DOCUMENTS_EXAMPLES_BY_STATUS["503"],
        },
      },
    },
    500: {
      description: "Something went wrong on the Document Viewer's side.",
      content: {
        "application/json": {
          schema: FaultDTOs.Fault.shape.data,
          examples: SEARCH_DOCUMENTS_EXAMPLES_BY_STATUS["500"],
        },
      },
    },
  },
});

/** The search's routes, and its contract at `/openapi.json`, of the version `contractVersion` names. */
export function createDocumentsRoutes(
  searchingDocuments: SearchingDocumentsUseCase,
  contractVersion: string,
) {
  const documentsApp = new OpenAPIHono().openapi(searchDocumentsRoute, async (context) => {
    const searchAnswerDTO = await searchingDocuments.searchVehicleDocuments(
      context.req.valid("param").vin,
    );
    if (searchAnswerDTO.type === "SearchDocumentsOutcome") {
      return context.json(searchAnswerDTO.data, 200);
    }
    if (searchAnswerDTO.data.name === "UnavailableSourcesFault") {
      return context.json(searchAnswerDTO.data, 503);
    }
    if (searchAnswerDTO.data.name === "InternalFault") {
      return context.json(searchAnswerDTO.data, 500);
    }
    return context.json(searchAnswerDTO.data, 400);
  });
  // every path the service does not answer, a VIN empty or holding a / among them, is told so with its reason
  documentsApp.notFound((context) =>
    context.json(
      FaultDTOs.Fault.of({
        name: "PathNotFoundFault",
        message: "No search answers at this path.",
        fix: "Search a vehicle's documents at /vehicles/<its 17-character VIN>/documents.",
      }).data,
      404,
    ),
  );
  // the published contract of the search, generated from the schemas above (DOCVIEWER-FR-017)
  documentsApp.doc31("/openapi.json", {
    openapi: "3.1.0",
    info: {
      title: "Document Viewer",
      version: contractVersion,
      description:
        "One view of every document of a vehicle, from the Sales System and the Service System. The README runs a command-line example of each answer.",
    },
  });
  return documentsApp;
}
