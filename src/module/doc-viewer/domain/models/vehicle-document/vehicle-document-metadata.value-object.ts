import type { SourceSystem } from "./source-system.value-object";

/** What every source system's document carries: the source system holding it, its id, type and title there, when it was fetched from there, a link to open it there, and whether it comes from the cache of an earlier answer. */
export class VehicleDocumentMetadata {
  readonly source: SourceSystem;
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly fetchedAt: Date;
  readonly url: string;
  /** True only for a document served from the cache, which may be out of date (DOCVIEWER-FR-014). */
  readonly fromCache: boolean;

  constructor(vehicleDocumentMetadataFields: {
    source: SourceSystem;
    id: string;
    type: string;
    title: string;
    fetchedAt: Date;
    url: string;
    fromCache: boolean;
  }) {
    this.source = vehicleDocumentMetadataFields.source;
    this.id = vehicleDocumentMetadataFields.id;
    this.type = vehicleDocumentMetadataFields.type;
    this.title = vehicleDocumentMetadataFields.title;
    this.fetchedAt = vehicleDocumentMetadataFields.fetchedAt;
    this.url = vehicleDocumentMetadataFields.url;
    this.fromCache = vehicleDocumentMetadataFields.fromCache;
  }
}
