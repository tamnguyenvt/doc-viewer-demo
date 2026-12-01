import { z } from "../../../../shared/domain/libs/validator.lib";
import type { SourceSystem } from "./source-system.value-object";

/** What every source system's document carries: the source system holding it, its id, type and title there, when it was fetched from there, and a link to open it there. */
export class VehicleDocumentMetadata {
  /** The metadata as every source system's API adapter hands it over, and as it is cached. */
  static readonly schema = z.object({
    id: z.string().min(1),
    type: z.string().min(1),
    title: z.string(),
    fetchedAt: z.iso.datetime({ offset: true }),
    url: z.url({ protocol: /^https?$/ }),
  });

  readonly source: SourceSystem;
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly fetchedAt: Date;
  readonly url: string;

  constructor(vehicleDocumentMetadataFields: {
    source: SourceSystem;
    id: string;
    type: string;
    title: string;
    fetchedAt: Date;
    url: string;
  }) {
    this.source = vehicleDocumentMetadataFields.source;
    this.id = vehicleDocumentMetadataFields.id;
    this.type = vehicleDocumentMetadataFields.type;
    this.title = vehicleDocumentMetadataFields.title;
    this.fetchedAt = vehicleDocumentMetadataFields.fetchedAt;
    this.url = vehicleDocumentMetadataFields.url;
  }
}
