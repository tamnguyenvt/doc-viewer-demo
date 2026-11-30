import { z } from "../../../../shared/domain/libs/validator.lib";
import { SourceSystem } from "./source-system.value-object";
import { VehicleDocument } from "./vehicle-document";
import { VehicleDocumentMetadata } from "./vehicle-document-metadata.value-object";

/** A record the Service System holds, with its content as the Service System gives it. */
export type ServiceRecordContent = z.infer<typeof ServiceRecord.schema>;

export class ServiceRecord extends VehicleDocument<ServiceRecordContent> {
  static readonly schema = z.object({
    recordId: z.string().min(1),
    category: z.string().min(1),
    title: z.string(),
    performedAt: z.iso.datetime({ offset: true }),
    url: z.url({ protocol: /^https?$/ }),
  });

  constructor(
    serviceRecordContent: ServiceRecordContent,
    fetchingMetadata: Pick<VehicleDocumentMetadata, "fetchedAt" | "fromCache">,
  ) {
    super({
      metadata: new VehicleDocumentMetadata({
        source: SourceSystem.SERVICE,
        id: serviceRecordContent.recordId,
        type: serviceRecordContent.category,
        title: serviceRecordContent.title,
        fetchedAt: fetchingMetadata.fetchedAt,
        url: serviceRecordContent.url,
        fromCache: fetchingMetadata.fromCache,
      }),
      content: serviceRecordContent,
    });
  }
}
