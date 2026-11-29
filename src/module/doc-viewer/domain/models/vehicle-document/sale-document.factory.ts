import { MalformedSourceDocumentFault } from "../doc-viewer.fault";
import { SaleDocument } from "./sale-document";

export class SaleDocumentFactory {
  static create(rawSaleDocument: unknown): SaleDocument {
    const saleDocumentParseResult = SaleDocument.schema.safeParse(rawSaleDocument);
    if (!saleDocumentParseResult.success) {
      throw new MalformedSourceDocumentFault({
        message: `The Sales System listed a document that cannot be read: ${saleDocumentParseResult.error.issues
          .map((issue) => `${issue.path.join(".")} ${issue.message}`)
          .join("; ")}.`,
        fix: "Check what the Sales System answers against the documents it is expected to list.",
      });
    }
    return new SaleDocument(saleDocumentParseResult.data);
  }
}
