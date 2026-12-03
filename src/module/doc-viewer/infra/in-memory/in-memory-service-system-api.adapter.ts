import type { ForFetchingServiceSystemApi } from "../../app/port/out/fetching-service-system-api.port";
import type { RawSourceDocument } from "../../app/port/out/fetching-source-api.port";
import type { ForReadingClock } from "../../app/port/out/reading-clock.port";
import {
  mapServiceSystemApiRecord,
  type RawServiceSystemApiRecord,
} from "../http/http-service-system-api.adapter";

export class InMemoryServiceSystemApi implements ForFetchingServiceSystemApi {
  readonly requestedVinTexts: string[] = [];
  readonly requestTimeoutMs = 30_000;
  /** Raised in place of an answer, once the delay has passed, while it is set. */
  answerError: Error | undefined;
  /** How long it waits before it answers, or raises `answerError`. */
  answerDelayMs: number;

  readonly #clock: ForReadingClock;
  readonly #serviceSystemApiRecordsByVin: Record<string, RawServiceSystemApiRecord[]>;

  /** Stamps each record with the time the clock reads when it answers, as the Service System API's adapter does. */
  constructor(
    clock: ForReadingClock,
    serviceSystemApiRecordsByVin: Record<string, RawServiceSystemApiRecord[]> = {},
    answerDelayMs = 0,
  ) {
    this.#clock = clock;
    this.#serviceSystemApiRecordsByVin = serviceSystemApiRecordsByVin;
    this.answerDelayMs = answerDelayMs;
  }

  async fetchVehicleRecords(vinText: string): Promise<RawSourceDocument[]> {
    this.requestedVinTexts.push(vinText);
    await new Promise((resolve) => setTimeout(resolve, this.answerDelayMs));
    if (this.answerError) {
      throw this.answerError;
    }
    const fetchedAt = this.#clock.readCurrentTime();
    return (this.#serviceSystemApiRecordsByVin[vinText] ?? []).map((rawServiceSystemApiRecord) =>
      mapServiceSystemApiRecord(rawServiceSystemApiRecord, fetchedAt),
    );
  }
}
