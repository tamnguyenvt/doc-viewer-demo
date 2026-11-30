import type { VehicleDocumentMetadata } from "./vehicle-document-metadata.value-object";

/** One document of a vehicle: what every source system's document carries, and its content as that source system gives it. */
export abstract class VehicleDocument<Content> {
  readonly metadata: VehicleDocumentMetadata;
  readonly content: Content;

  protected constructor(vehicleDocumentFields: {
    metadata: VehicleDocumentMetadata;
    content: Content;
  }) {
    this.metadata = vehicleDocumentFields.metadata;
    this.content = vehicleDocumentFields.content;
  }
}
