import {
  FailedSourceApiFault,
  type ForFetchingSaleApi,
  InvalidSourceApiTimeoutFault,
  InvalidSourceApiUrlFault,
  MalformedSourceApiAnswerFault,
} from "../../app/port/out/fetching-sale-api.port";
import type { RawSourceDocument } from "../../app/port/out/fetching-source-api.port";
import type { ForReadingClock } from "../../app/port/out/reading-clock.port";

/** A document as the Sales API lists it, before the domain reads it. */
export interface RawSaleApiDocument {
  documentId: string;
  documentType: string;
  title: string;
  issuedAt: string;
  link: string;
}

/** A document as the Sales API lists it, mapped to what every source system's document carries, fetched at the time given, with the document itself as its content; an entry that is no document maps to empty metadata, which the domain refuses. */
export function mapSaleApiDocument(
  rawSaleApiDocument: RawSaleApiDocument | null,
  fetchedAt: Date,
): RawSourceDocument {
  return {
    metadata: {
      id: rawSaleApiDocument?.documentId,
      type: rawSaleApiDocument?.documentType,
      title: rawSaleApiDocument?.title,
      fetchedAt: fetchedAt.toISOString(),
      url: rawSaleApiDocument?.link,
    } as RawSourceDocument["metadata"],
    content: rawSaleApiDocument,
  };
}

const SALE_API_FIX = "Check that the Sales System runs at the address SALES_URL names.";

export class HttpSaleApi implements ForFetchingSaleApi {
  readonly #saleApiUrl: string;
  readonly requestTimeoutMs: number;
  readonly #clock: ForReadingClock;

  /** Asks the Sales API at its address, dropping a request it does not answer within its own timeout; each document is stamped with the time the clock reads when the API answered. */
  constructor(saleApiUrl: string, requestTimeoutMs: number, clock: ForReadingClock) {
    this.#clock = clock;
    // a trailing slash keeps the base's own path when the route is joined to it;
    // an address that is no URL is refused at start rather than on the first search
    if (!URL.canParse(saleApiUrl)) {
      throw new InvalidSourceApiUrlFault({
        message: `SALES_URL is set to "${saleApiUrl}", which is no URL.`,
        fix: "Set SALES_URL to the Sales System's address, such as http://localhost:3001.",
      });
    }
    this.#saleApiUrl = saleApiUrl.endsWith("/") ? saleApiUrl : `${saleApiUrl}/`;
    if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs <= 0) {
      throw new InvalidSourceApiTimeoutFault({
        message: `SALES_TIMEOUT_MS is set to "${requestTimeoutMs}", which is no whole number of milliseconds above 0.`,
        fix: "Set SALES_TIMEOUT_MS to the Sales API's timeout in milliseconds, such as 30000, or leave it unset for 30 seconds.",
      });
    }
    this.requestTimeoutMs = requestTimeoutMs;
  }

  async fetchVehicleDocuments(vinText: string): Promise<RawSourceDocument[]> {
    const saleApiResponse = await fetch(
      new URL(`vehicles/${encodeURIComponent(vinText)}/documents`, this.#saleApiUrl),
      { signal: AbortSignal.timeout(this.requestTimeoutMs) },
    ).catch((fetchError: unknown) => {
      throw new FailedSourceApiFault({
        message:
          // the abort is a DOMException, an Error of another realm under some runners
          (fetchError as { name?: unknown } | undefined)?.name === "TimeoutError"
            ? `The Sales API did not answer within its timeout of ${this.requestTimeoutMs} ms.`
            : "The Sales API could not be reached.",
        fix: SALE_API_FIX,
        cause: fetchError,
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
    const fetchedAt = this.#clock.readCurrentTime();
    return (saleApiBody.documents as (RawSaleApiDocument | null)[]).map((rawSaleApiDocument) =>
      mapSaleApiDocument(rawSaleApiDocument, fetchedAt),
    );
  }
}
