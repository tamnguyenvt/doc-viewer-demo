import { z } from "../../../../shared/lib/validator.lib";
import type { SourceSystem } from "./source-system.value-object";

type SourceDocumentMetadataFields = {
  source: SourceSystem;
  id: string;
  type: string;
  title: string;
  fetchedAt: Date;
  url: string;
};

/** What every source system's document carries: the source system holding it, its id, type and title there, when it was fetched from there, and a link to open it there. */
export class SourceDocumentMetadata {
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

  private constructor(sourceDocumentMetadataFields: SourceDocumentMetadataFields) {
    this.source = sourceDocumentMetadataFields.source;
    this.id = sourceDocumentMetadataFields.id;
    this.type = sourceDocumentMetadataFields.type;
    this.title = sourceDocumentMetadataFields.title;
    this.fetchedAt = sourceDocumentMetadataFields.fetchedAt;
    this.url = sourceDocumentMetadataFields.url;
  }

  static of(sourceDocumentMetadataFields: SourceDocumentMetadataFields): SourceDocumentMetadata {
    return new SourceDocumentMetadata(sourceDocumentMetadataFields);
  }
}
