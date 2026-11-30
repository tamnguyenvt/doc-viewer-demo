import type {
  ForFetchingServiceSystemApi,
  RawServiceSystemApiRecord,
} from "../../app/port/out/fetching-service-system-api.port";

export class InMemoryServiceSystemApi implements ForFetchingServiceSystemApi {
  readonly requestedVins: string[] = [];
  /** Raised in place of an answer, once the delay has passed, while it is set. */
  answerError: Error | undefined;

  readonly #serviceSystemApiRecordsByVin: Record<string, RawServiceSystemApiRecord[]>;
  readonly #answerDelayMs: number;

  constructor(
    serviceSystemApiRecordsByVin: Record<string, RawServiceSystemApiRecord[]> = {},
    answerDelayMs = 0,
  ) {
    this.#serviceSystemApiRecordsByVin = serviceSystemApiRecordsByVin;
    this.#answerDelayMs = answerDelayMs;
  }

  async fetchVehicleRecords(vin: string): Promise<RawServiceSystemApiRecord[]> {
    this.requestedVins.push(vin);
    await new Promise((resolve) => setTimeout(resolve, this.#answerDelayMs));
    if (this.answerError) {
      throw this.answerError;
    }
    return this.#serviceSystemApiRecordsByVin[vin] ?? [];
  }
}
