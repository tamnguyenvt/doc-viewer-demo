import { MalformedSourceDocumentFault } from "../doc-viewer.fault";
import { ServiceRecord } from "./service-record";

export class ServiceRecordFactory {
  static create(rawServiceRecord: unknown): ServiceRecord {
    const serviceRecordParseResult = ServiceRecord.schema.safeParse(rawServiceRecord);
    if (!serviceRecordParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: `The Service System listed a record that cannot be read: ${serviceRecordParseResult.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}.`,
        fix: "Check what the Service System answers against the records it is expected to list.",
      });
    }
    return new ServiceRecord(serviceRecordParseResult.data);
  }
}
