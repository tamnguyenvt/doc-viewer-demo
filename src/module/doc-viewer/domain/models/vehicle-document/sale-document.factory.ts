import { z } from "../../../../shared/domain/libs/validator.lib";
import { MalformedSourceDocumentFault } from "../doc-viewer.fault";
import { SaleDocument } from "./sale-document";
import type { VehicleDocumentMetadata } from "./vehicle-document-metadata.value-object";

/** A document of the Sales System's cache as it was kept: the time it was fetched, and its content as the Sales System gave it. */
const cachedDocumentSchema = z.object({
  metadata: z.object({ fetchedAt: z.iso.datetime({ offset: true }) }),
  content: z.unknown(),
});

export class SaleDocumentFactory {
  /** A document of the Sales System's cache, marked as from it, with the time it was fetched. */
  static createFromCache(rawCachedDocument: unknown): SaleDocument {
    const cachedDocumentParseResult = cachedDocumentSchema.safeParse(rawCachedDocument);
    if (!cachedDocumentParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: "The cache of the Sales System holds a document that cannot be read.",
        fix: "Check what is written to the cache of the Sales System's last answers.",
      });
    }
    return SaleDocumentFactory.create(cachedDocumentParseResult.data.content, {
      fetchedAt: new Date(cachedDocumentParseResult.data.metadata.fetchedAt),
      fromCache: true,
    });
  }

  static create(
    rawSaleDocument: unknown,
    fetchingMetadata: Pick<VehicleDocumentMetadata, "fetchedAt" | "fromCache">,
  ): SaleDocument {
    const saleDocumentParseResult = SaleDocument.schema.safeParse(rawSaleDocument);
    if (!saleDocumentParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: `The Sales System listed a document that cannot be read: ${saleDocumentParseResult.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}.`,
        fix: "Check what the Sales System answers against the documents it is expected to list.",
      });
    }
    return new SaleDocument(saleDocumentParseResult.data, fetchingMetadata);
  }
}
