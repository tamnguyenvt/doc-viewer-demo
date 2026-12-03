import type { SourceDocument } from "../../../domain/models/source-document/source-document";
import type { SourceSystem } from "../../../domain/models/source-document/source-system.value-object";
import type { Vin } from "../../../domain/models/source-document/vin.value-object";

export { FailedSourceCacheStoreFault } from "../../../../shared/domain/models/adapter.fault";

export interface ForManagingSourceDocumentCache {
  /** Keeps the documents a source system answered for a VIN, in place of those kept before, until `expiresAt`: past it, they are gone. */
  storeSourceCache(
    sourceCache: {
      sourceSystem: SourceSystem;
      vin: Vin;
      sourceDocuments: readonly SourceDocument[];
    },
    expiresAt: Date,
  ): Promise<void>;

  /** The documents kept for the source system and VIN as they are kept, before the domain reads them; none where none are kept, or they have expired. */
  loadSourceCache(sourceSystem: SourceSystem, vin: Vin): Promise<unknown>;
}
