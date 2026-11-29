import { z } from "../../../../shared/domain/libs/validator.lib";
import { SourceSystem } from "./source-system.value-object";
import { VehicleDocument } from "./vehicle-document";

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

  constructor(serviceRecordContent: ServiceRecordContent) {
    super({
      source: SourceSystem.SERVICE,
      id: serviceRecordContent.recordId,
      type: serviceRecordContent.category,
      title: serviceRecordContent.title,
      date: new Date(serviceRecordContent.performedAt),
      url: serviceRecordContent.url,
      content: serviceRecordContent,
    });
  }
}
