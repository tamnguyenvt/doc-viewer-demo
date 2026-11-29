import { z } from "../../../../shared/domain/libs/validator.lib";
import { SourceSystem } from "./source-system.value-object";
import { VehicleDocument } from "./vehicle-document";

/** A document the Sales System holds, with its content as the Sales System gives it. */
export type SaleDocumentContent = z.infer<typeof SaleDocument.schema>;

export class SaleDocument extends VehicleDocument<SaleDocumentContent> {
  static readonly schema = z.object({
    documentId: z.string().min(1),
    documentType: z.string().min(1),
    title: z.string(),
    issuedAt: z.iso.datetime({ offset: true }),
    link: z.url({ protocol: /^https?$/ }),
  });

  constructor(saleDocumentContent: SaleDocumentContent) {
    super({
      source: SourceSystem.SALES,
      id: saleDocumentContent.documentId,
      type: saleDocumentContent.documentType,
      title: saleDocumentContent.title,
      date: new Date(saleDocumentContent.issuedAt),
      url: saleDocumentContent.link,
      content: saleDocumentContent,
    });
  }
}
