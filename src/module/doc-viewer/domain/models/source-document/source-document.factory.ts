import { z } from "../../../../shared/lib/validator.lib";
import { MalformedSourceDocumentFault } from "../doc-viewer.fault";
import { SaleDocumentContent } from "./sale-document-content.value-object";
import { ServiceRecordContent } from "./service-record-content.value-object";
import { SourceDocument } from "./source-document";
import { SourceDocumentMetadata } from "./source-document-metadata.value-object";
import type { SourceSystem } from "./source-system.value-object";

/** A document as every source system's API adapter hands it over, and as it is cached: its metadata, and its content as its source system gives it. */
const rawSourceDocumentSchema = z.object({
  metadata: SourceDocumentMetadata.schema,
  content: z.unknown(),
});

/** The content class of each source system's documents, which reads their content by its `of`. */
const contentClassBySourceSystemName = {
  sales: SaleDocumentContent,
  service: ServiceRecordContent,
} as const satisfies Record<SourceSystem["name"], { of(rawContent: unknown): unknown }>;

export class SourceDocumentFactory {
  /** A document of the source system given, fetched now or read from the cache; a field it does not know, such as the `fromCache` of a cache written before, is left out. */
  static create(rawSourceDocument: unknown, sourceSystem: SourceSystem): SourceDocument {
    const rawSourceDocumentParseResult = rawSourceDocumentSchema.safeParse(rawSourceDocument);
    if (!rawSourceDocumentParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: `A source system's document cannot be read: ${rawSourceDocumentParseResult.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}.`,
        fix: "Check what the source system answers, and what is written to the cache of its last answers.",
      });
    }
    const { metadata: rawMetadata, content: rawContent } = rawSourceDocumentParseResult.data;
    return SourceDocument.of({
      metadata: SourceDocumentMetadata.of({
        ...rawMetadata,
        source: sourceSystem,
        fetchedAt: new Date(rawMetadata.fetchedAt),
      }),
      content: contentClassBySourceSystemName[sourceSystem.name].of(rawContent),
    });
  }
}
