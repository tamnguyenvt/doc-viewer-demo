import { z } from "../../../../shared/domain/libs/validator.lib";
import { MalformedSourceDocumentFault } from "../doc-viewer.fault";

/** A record's content as the Service System gives it. */
export class ServiceRecordContent {
  static readonly schema = z.object({
    recordId: z.string().min(1),
    category: z.string().min(1),
    title: z.string(),
    performedAt: z.iso.datetime({ offset: true }),
    url: z.url({ protocol: /^https?$/ }),
  });

  readonly recordId: string;
  readonly category: string;
  readonly title: string;
  readonly performedAt: string;
  readonly url: string;

  private constructor(serviceRecordContentFields: z.infer<typeof ServiceRecordContent.schema>) {
    this.recordId = serviceRecordContentFields.recordId;
    this.category = serviceRecordContentFields.category;
    this.title = serviceRecordContentFields.title;
    this.performedAt = serviceRecordContentFields.performedAt;
    this.url = serviceRecordContentFields.url;
  }

  static of(rawServiceRecordContent: unknown): ServiceRecordContent {
    const serviceRecordContentParseResult =
      ServiceRecordContent.schema.safeParse(rawServiceRecordContent);
    if (!serviceRecordContentParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: `A record of the Service System cannot be read: ${serviceRecordContentParseResult.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}.`,
        fix: "Check what the Service System answers, and what is written to the cache of its last answers, against the records it is expected to list.",
      });
    }
    return new ServiceRecordContent(serviceRecordContentParseResult.data);
  }
}
