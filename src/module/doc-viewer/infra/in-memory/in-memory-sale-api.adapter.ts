import type { ForFetchingSaleApi } from "../../app/port/out/fetching-sale-api.port";
import type { RawSourceDocument } from "../../app/port/out/fetching-source-api.port";
import type { ForReadingClock } from "../../app/port/out/reading-clock.port";
import { mapSaleApiDocument, type RawSaleApiDocument } from "../http/http-sale-api.adapter";

export class InMemorySaleApi implements ForFetchingSaleApi {
  readonly requestedVinTexts: string[] = [];
  readonly requestTimeoutMs = 30_000;
  /** Raised in place of an answer, once the delay has passed, while it is set. */
  answerError: Error | undefined;
  /** How long it waits before it answers, or raises `answerError`. */
  answerDelayMs: number;

  readonly #clock: ForReadingClock;
  readonly #saleApiDocumentsByVin: Record<string, RawSaleApiDocument[]>;

  /** Stamps each document with the time the clock reads when it answers, as the Sales API's adapter does. */
  constructor(
    clock: ForReadingClock,
    saleApiDocumentsByVin: Record<string, RawSaleApiDocument[]> = {},
    answerDelayMs = 0,
  ) {
    this.#clock = clock;
    this.#saleApiDocumentsByVin = saleApiDocumentsByVin;
    this.answerDelayMs = answerDelayMs;
  }

  async fetchVehicleDocuments(vinText: string): Promise<RawSourceDocument[]> {
    this.requestedVinTexts.push(vinText);
    await new Promise((resolve) => setTimeout(resolve, this.answerDelayMs));
    if (this.answerError) {
      throw this.answerError;
    }
    const fetchedAt = this.#clock.readCurrentTime();
    return (this.#saleApiDocumentsByVin[vinText] ?? []).map((rawSaleApiDocument) =>
      mapSaleApiDocument(rawSaleApiDocument, fetchedAt),
    );
  }
}
