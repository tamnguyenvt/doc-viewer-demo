import type { SaleDocumentContent } from "./sale-document-content.value-object";
import type { ServiceRecordContent } from "./service-record-content.value-object";
import type { SourceDocumentMetadata } from "./source-document-metadata.value-object";

type SourceDocumentFields = {
  metadata: SourceDocumentMetadata;
  content: SaleDocumentContent | ServiceRecordContent;
};

/** One document of a vehicle: what every source system's document carries, and its content as that source system gives it; whether it comes from the cache is its source system's in the search. */
export class SourceDocument {
  readonly metadata: SourceDocumentMetadata;
  readonly content: SaleDocumentContent | ServiceRecordContent;

  private constructor(sourceDocumentFields: SourceDocumentFields) {
    this.metadata = sourceDocumentFields.metadata;
    this.content = sourceDocumentFields.content;
  }

  static of(sourceDocumentFields: SourceDocumentFields): SourceDocument {
    return new SourceDocument(sourceDocumentFields);
  }
}
