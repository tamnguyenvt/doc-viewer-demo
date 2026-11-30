import type {
  ForFetchingSaleApi,
  RawSaleApiDocument,
} from "../../app/port/out/fetching-sale-api.port";

export class InMemorySaleApi implements ForFetchingSaleApi {
  readonly requestedVins: string[] = [];
  /** Raised in place of an answer, once the delay has passed, while it is set. */
  answerError: Error | undefined;

  readonly #saleApiDocumentsByVin: Record<string, RawSaleApiDocument[]>;
  readonly #answerDelayMs: number;

  constructor(saleApiDocumentsByVin: Record<string, RawSaleApiDocument[]> = {}, answerDelayMs = 0) {
    this.#saleApiDocumentsByVin = saleApiDocumentsByVin;
    this.#answerDelayMs = answerDelayMs;
  }

  async fetchVehicleDocuments(vin: string): Promise<RawSaleApiDocument[]> {
    this.requestedVins.push(vin);
    await new Promise((resolve) => setTimeout(resolve, this.#answerDelayMs));
    if (this.answerError) {
      throw this.answerError;
    }
    return this.#saleApiDocumentsByVin[vin] ?? [];
  }
}
