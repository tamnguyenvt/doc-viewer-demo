import {
  FailedSourceApiFault,
  type ForFetchingSaleApi,
  InvalidSourceApiUrlFault,
  MalformedSourceApiAnswerFault,
  type RawSaleApiDocument,
} from "../../app/port/out/fetching-sale-api.port";

const SALE_API_FIX = "Check that the Sales System runs at the address SALES_URL names.";

export class HttpSaleApi implements ForFetchingSaleApi {
  readonly #saleApiUrl: string;

  constructor(saleApiUrl: string) {
    // a trailing slash keeps the base's own path when the route is joined to it;
    // an address that is no URL is refused at start rather than on the first search
    if (!URL.canParse(saleApiUrl)) {
      throw new InvalidSourceApiUrlFault({
        message: `SALES_URL is set to "${saleApiUrl}", which is no URL.`,
        fix: "Set SALES_URL to the Sales System's address, such as http://localhost:3001.",
      });
    }
    this.#saleApiUrl = saleApiUrl.endsWith("/") ? saleApiUrl : `${saleApiUrl}/`;
  }

  async fetchVehicleDocuments(vin: string): Promise<RawSaleApiDocument[]> {
    const saleApiResponse = await fetch(
      new URL(`vehicles/${encodeURIComponent(vin)}/documents`, this.#saleApiUrl),
    ).catch((cause: unknown) => {
      throw new FailedSourceApiFault({
        message: "The Sales API could not be reached.",
        fix: SALE_API_FIX,
        cause,
      });
    });
    if (!saleApiResponse.ok) {
      // an unread body holds its connection open until it is collected
      await saleApiResponse.body?.cancel();
      throw new FailedSourceApiFault({
        message: `The Sales API answered ${saleApiResponse.status}.`,
        fix: SALE_API_FIX,
      });
    }
    // the parse error is left out: its message may quote the body, and so a document
    const saleApiBody = (await saleApiResponse.json().catch(() => {
      throw new MalformedSourceApiAnswerFault({
        message: "The Sales API answered with something that is not JSON.",
        fix: SALE_API_FIX,
      });
    })) as { documents?: unknown } | null;
    if (!Array.isArray(saleApiBody?.documents)) {
      throw new MalformedSourceApiAnswerFault({
        message: "The Sales API answered without a list of documents.",
        fix: SALE_API_FIX,
      });
    }
    return saleApiBody.documents as RawSaleApiDocument[];
  }
}
