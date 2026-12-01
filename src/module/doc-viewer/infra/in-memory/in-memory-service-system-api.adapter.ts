import type { ForFetchingServiceSystemApi } from "../../app/port/out/fetching-service-system-api.port";
import type { RawSourceDocument } from "../../app/port/out/fetching-source-api.port";
import type { ForReadingClock } from "../../app/port/out/reading-clock.port";
import {
  mapServiceSystemApiRecord,
  type RawServiceSystemApiRecord,
} from "../http/http-service-system-api.adapter";

export class InMemoryServiceSystemApi implements ForFetchingServiceSystemApi {
  readonly requestedVins: string[] = [];
  readonly requestTimeoutMs = 30_000;
  /** Raised in place of an answer, once the delay has passed, while it is set. */
  answerError: Error | undefined;

  readonly #clock: ForReadingClock;
  readonly #serviceSystemApiRecordsByVin: Record<string, RawServiceSystemApiRecord[]>;
  readonly #answerDelayMs: number;

  /** Stamps each record with the time the clock reads when it answers, as the Service System API's adapter does. */
  constructor(
    clock: ForReadingClock,
    serviceSystemApiRecordsByVin: Record<string, RawServiceSystemApiRecord[]> = {},
    answerDelayMs = 0,
  ) {
    this.#clock = clock;
    this.#serviceSystemApiRecordsByVin = serviceSystemApiRecordsByVin;
    this.#answerDelayMs = answerDelayMs;
  }

  async fetchVehicleRecords(vin: string): Promise<RawSourceDocument[]> {
    this.requestedVins.push(vin);
    await new Promise((resolve) => setTimeout(resolve, this.#answerDelayMs));
    if (this.answerError) {
      throw this.answerError;
    }
    const fetchedAt = this.#clock.readCurrentTime();
    return (this.#serviceSystemApiRecordsByVin[vin] ?? []).map((rawServiceSystemApiRecord) =>
      mapServiceSystemApiRecord(rawServiceSystemApiRecord, fetchedAt),
    );
  }
}
