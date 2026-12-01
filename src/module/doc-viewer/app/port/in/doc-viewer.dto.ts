import { dto, FaultDTOs, groupByType, z } from "../../../../shared/app/port/in/index";

/** A document's content as the Sales System gives it. */
const SaleDocumentContentFields = z.object({
  documentId: z.string(),
  documentType: z.string(),
  title: z.string(),
  issuedAt: z.string(),
  link: z.string(),
});

/** A record's content as the Service System gives it. */
const ServiceRecordContentFields = z.object({
  recordId: z.string(),
  category: z.string(),
  title: z.string(),
  performedAt: z.string(),
  url: z.string(),
});

/** What every document carries: the source system holding it, its id, type and title there, when it was fetched from there, and a link to open it there. */
const VehicleDocumentMetadataFields = z.object({
  source: z.enum(["sales", "service"]),
  id: z.string(),
  type: z.string(),
  title: z.string(),
  fetchedAt: z.string(),
  url: z.string(),
});

/** One document of a vehicle: its metadata, `fromCache` only where it comes from the cache, possibly out of date, and its content as that source system gives it. */
const VehicleDocumentFields = z.object({
  metadata: VehicleDocumentMetadataFields,
  fromCache: z.literal(true).optional(),
  content: z.union([SaleDocumentContentFields, ServiceRecordContentFields]),
});

/** Every document of the vehicle a VIN names, from both source systems; each source system that yields nothing is named with the reason, and none is named when both answer. */
const VehicleDocumentListSchema = dto(
  "VehicleDocumentList",
  z.object({
    vin: z.string(),
    documents: z.array(VehicleDocumentFields),
    unavailableSources: z
      .object({
        sales: FaultDTOs.Fault.shape.data.optional(),
        service: FaultDTOs.Fault.shape.data.optional(),
      })
      .optional(),
  }),
);

export const DocViewerDTOs = groupByType([VehicleDocumentListSchema]);

export namespace DocViewerDTOs {
  export type VehicleDocumentList = z.infer<typeof VehicleDocumentListSchema>;
}
