import type { SaleDocumentContent } from "./sale-document-content.value-object";
import type { ServiceRecordContent } from "./service-record-content.value-object";
import type { VehicleDocumentMetadata } from "./vehicle-document-metadata.value-object";

type VehicleDocumentFields = {
  metadata: VehicleDocumentMetadata;
  fromCache: boolean;
  content: SaleDocumentContent | ServiceRecordContent;
};

/** One document of a vehicle: what every source system's document carries, whether it comes from the cache of an earlier answer, and its content as that source system gives it. */
export class VehicleDocument {
  readonly metadata: VehicleDocumentMetadata;
  /** True only for a document served from the cache, which may be out of date (DOCVIEWER-FR-014). */
  readonly fromCache: boolean;
  readonly content: SaleDocumentContent | ServiceRecordContent;

  private constructor(vehicleDocumentFields: VehicleDocumentFields) {
    this.metadata = vehicleDocumentFields.metadata;
    this.fromCache = vehicleDocumentFields.fromCache;
    this.content = vehicleDocumentFields.content;
  }

  static of(vehicleDocumentFields: VehicleDocumentFields): VehicleDocument {
    return new VehicleDocument(vehicleDocumentFields);
  }
}
