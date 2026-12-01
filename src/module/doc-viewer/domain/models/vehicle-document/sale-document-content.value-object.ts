import { z } from "../../../../shared/domain/libs/validator.lib";
import { MalformedSourceDocumentFault } from "../doc-viewer.fault";

/** A document's content as the Sales System gives it. */
export class SaleDocumentContent {
  static readonly schema = z.object({
    documentId: z.string().min(1),
    documentType: z.string().min(1),
    title: z.string(),
    issuedAt: z.iso.datetime({ offset: true }),
    link: z.url({ protocol: /^https?$/ }),
  });

  readonly documentId: string;
  readonly documentType: string;
  readonly title: string;
  readonly issuedAt: string;
  readonly link: string;

  private constructor(saleDocumentContentFields: z.infer<typeof SaleDocumentContent.schema>) {
    this.documentId = saleDocumentContentFields.documentId;
    this.documentType = saleDocumentContentFields.documentType;
    this.title = saleDocumentContentFields.title;
    this.issuedAt = saleDocumentContentFields.issuedAt;
    this.link = saleDocumentContentFields.link;
  }

  static of(rawSaleDocumentContent: unknown): SaleDocumentContent {
    const saleDocumentContentParseResult =
      SaleDocumentContent.schema.safeParse(rawSaleDocumentContent);
    if (!saleDocumentContentParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: `A document of the Sales System cannot be read: ${saleDocumentContentParseResult.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}.`,
        fix: "Check what the Sales System answers, and what is written to the cache of its last answers, against the documents it is expected to list.",
      });
    }
    return new SaleDocumentContent(saleDocumentContentParseResult.data);
  }
}
