import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { z } from "../../../shared/app/port/in/index";
import {
  DocViewerDTOs,
  FaultDTOs,
  type SearchingDocumentsUseCase,
} from "../../app/port/in/searching-documents.port";

const searchDocumentsRoute = createRoute({
  method: "get",
  path: "/vehicles/{vin}/documents",
  request: { params: z.object({ vin: z.string() }) },
  responses: {
    200: {
      description:
        "Every document of the vehicle, grouped by source system in sources, each group's fromCache telling it comes from that source system's stored copy; a source system that yields nothing is named in unavailableSources, with the reason.",
      content: { "application/json": { schema: DocViewerDTOs.SearchDocumentsOutcome.shape.data } },
    },
    400: {
      description: "The VIN is refused, with its reason; no source system is asked.",
      content: { "application/json": { schema: FaultDTOs.Fault.shape.data } },
    },
    503: {
      description: "Neither source system yields anything; the reason names both.",
      content: { "application/json": { schema: FaultDTOs.Fault.shape.data } },
    },
    500: {
      description: "Something went wrong on the Document Viewer's side.",
      content: { "application/json": { schema: FaultDTOs.Fault.shape.data } },
    },
  },
});

export function createDocumentsRoutes(searchingDocuments: SearchingDocumentsUseCase) {
  return new OpenAPIHono().openapi(searchDocumentsRoute, async (context) => {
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
}
