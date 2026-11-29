import type {
  ForFetchingSaleApi,
  RawSaleApiDocument,
} from "../../app/port/out/fetching-sale-api.port";

export class InMemorySaleApi implements ForFetchingSaleApi {
  readonly requestedVins: string[] = [];

  readonly #saleApiDocumentsByVin: Record<string, RawSaleApiDocument[]>;
  readonly #answerDelayMs: number;

  constructor(saleApiDocumentsByVin: Record<string, RawSaleApiDocument[]> = {}, answerDelayMs = 0) {
    this.#saleApiDocumentsByVin = saleApiDocumentsByVin;
    this.#answerDelayMs = answerDelayMs;
  }

  async fetchVehicleDocuments(vin: string): Promise<RawSaleApiDocument[]> {
    this.requestedVins.push(vin);
    await new Promise((resolve) => setTimeout(resolve, this.#answerDelayMs));
    return this.#saleApiDocumentsByVin[vin] ?? [];
  }
}
