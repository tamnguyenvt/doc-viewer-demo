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
      description: "Every document of the vehicle, from both source systems.",
      content: { "application/json": { schema: DocViewerDTOs.VehicleDocumentList.shape.data } },
    },
    400: {
      description: "The VIN is refused, with its reason; no source system is asked.",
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
    const searchAnswerDTO = await searchingDocuments.searchDocuments(
      context.req.valid("param").vin,
    );
    if (searchAnswerDTO.type === "VehicleDocumentList") {
      return context.json(searchAnswerDTO.data, 200);
    }
    if (searchAnswerDTO.data.name === "InternalFault") {
      return context.json(searchAnswerDTO.data, 500);
    }
    return context.json(searchAnswerDTO.data, 400);
  });
}
