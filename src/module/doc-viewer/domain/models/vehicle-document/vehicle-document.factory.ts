import { z } from "../../../../shared/domain/libs/validator.lib";
import { MalformedSourceDocumentFault } from "../doc-viewer.fault";
import { SaleDocumentContent } from "./sale-document-content.value-object";
import { ServiceRecordContent } from "./service-record-content.value-object";
import type { SourceSystem } from "./source-system.value-object";
import { VehicleDocument } from "./vehicle-document";
import { VehicleDocumentMetadata } from "./vehicle-document-metadata.value-object";

/** A document as every source system's API adapter hands it over, and as it is cached: its metadata, and its content as its source system gives it. */
const rawVehicleDocumentSchema = z.object({
  metadata: VehicleDocumentMetadata.schema,
  content: z.unknown(),
});

/** The content class of each source system's documents, which reads their content by its `of`. */
const contentClassBySourceSystemName = {
  sales: SaleDocumentContent,
  service: ServiceRecordContent,
} as const satisfies Record<SourceSystem["name"], { of(rawContent: unknown): unknown }>;

export class VehicleDocumentFactory {
  /** A document of the source system given, fetched now or read from the cache; marked as from the cache where `isFromCache`, never where its source system has just answered with it. */
  static create(
    rawVehicleDocument: unknown,
    sourceSystem: SourceSystem,
    isFromCache: boolean,
  ): VehicleDocument {
    const rawVehicleDocumentParseResult = rawVehicleDocumentSchema.safeParse(rawVehicleDocument);
    if (!rawVehicleDocumentParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: `A source system's document cannot be read: ${rawVehicleDocumentParseResult.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}.`,
        fix: "Check what the source system answers, and what is written to the cache of its last answers.",
      });
    }
    const { metadata, content } = rawVehicleDocumentParseResult.data;
    return VehicleDocument.of({
      metadata: new VehicleDocumentMetadata({
        ...metadata,
        source: sourceSystem,
        fetchedAt: new Date(metadata.fetchedAt),
      }),
      fromCache: isFromCache,
      content: contentClassBySourceSystemName[sourceSystem.name].of(content),
    });
  }
}
