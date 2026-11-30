import { z } from "../../../../shared/domain/libs/validator.lib";
import { MalformedSourceDocumentFault } from "../doc-viewer.fault";
import { ServiceRecord } from "./service-record";
import type { VehicleDocumentMetadata } from "./vehicle-document-metadata.value-object";

/** A document of the Service System's cache as it was kept: the time it was fetched, and its content as the Service System gave it. */
const cachedDocumentSchema = z.object({
  metadata: z.object({ fetchedAt: z.iso.datetime({ offset: true }) }),
  content: z.unknown(),
});

export class ServiceRecordFactory {
  /** A document of the Service System's cache, marked as from it, with the time it was fetched. */
  static createFromCache(rawCachedDocument: unknown): ServiceRecord {
    const cachedDocumentParseResult = cachedDocumentSchema.safeParse(rawCachedDocument);
    if (!cachedDocumentParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: "The cache of the Service System holds a document that cannot be read.",
        fix: "Check what is written to the cache of the Service System's last answers.",
      });
    }
    return ServiceRecordFactory.create(cachedDocumentParseResult.data.content, {
      fetchedAt: new Date(cachedDocumentParseResult.data.metadata.fetchedAt),
      fromCache: true,
    });
  }

  static create(
    rawServiceRecord: unknown,
    fetchingMetadata: Pick<VehicleDocumentMetadata, "fetchedAt" | "fromCache">,
  ): ServiceRecord {
    const serviceRecordParseResult = ServiceRecord.schema.safeParse(rawServiceRecord);
    if (!serviceRecordParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: `The Service System listed a record that cannot be read: ${serviceRecordParseResult.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}.`,
        fix: "Check what the Service System answers against the records it is expected to list.",
      });
    }
    return new ServiceRecord(serviceRecordParseResult.data, fetchingMetadata);
  }
}
