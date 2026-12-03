import { dto, FaultDTOs, groupByType, z } from "../../../../shared/app/port/in/index";

/** The name of each source system the Document Viewer knows, by which the answer keys its groups and its unavailable source systems: a source system added here is added to every place of the answer. */
export const SourceSystemNameSchema = z.enum(["sales", "service"]);
type SourceSystemName = z.infer<typeof SourceSystemNameSchema>;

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
const SourceDocumentMetadataFields = z.object({
  source: SourceSystemNameSchema,
  id: z.string(),
  type: z.string(),
  title: z.string(),
  fetchedAt: z.string(),
  url: z.string(),
});

/** One document of a vehicle: its metadata, and its content as that source system gives it. */
const SourceDocumentFields = z.object({
  metadata: SourceDocumentMetadataFields,
  content: z.union([SaleDocumentContentFields, ServiceRecordContentFields]),
});

/** The documents one source system yields: `fromCache` where they come from its cache, possibly out of date, as it failed. */
const SourceDocumentsFields = z.object({
  fromCache: z.boolean(),
  documents: z.array(SourceDocumentFields),
});

/** Every document of the vehicle a VIN names, grouped by the source system that yields it; each source system that yields nothing is named in `unavailableSources` with the reason, and none is named when both answer. */
const SearchDocumentsOutcomeSchema = dto(
  "SearchDocumentsOutcome",
  z.object({
    /** What the search was by, as every search answers it: what it searched — a vehicle — and its VIN in upper case. */
    searchInput: z.object({
      source: z.literal("vehicle"),
      vin: z.string(),
    }),
    sources: z.object(
      Object.fromEntries(
        SourceSystemNameSchema.options.map((sourceSystemName) => [
          sourceSystemName,
          SourceDocumentsFields.optional(),
        ]),
      ) as Record<SourceSystemName, z.ZodOptional<typeof SourceDocumentsFields>>,
    ),
    unavailableSources: z
      .object(
        Object.fromEntries(
          SourceSystemNameSchema.options.map((sourceSystemName) => [
            sourceSystemName,
            FaultDTOs.Fault.shape.data.optional(),
          ]),
        ) as Record<SourceSystemName, z.ZodOptional<typeof FaultDTOs.Fault.shape.data>>,
      )
      .optional(),
  }),
);

export const DocViewerDTOs = groupByType([SearchDocumentsOutcomeSchema]);

export namespace DocViewerDTOs {
  export type SearchDocumentsOutcome = z.infer<typeof SearchDocumentsOutcomeSchema>;
}
