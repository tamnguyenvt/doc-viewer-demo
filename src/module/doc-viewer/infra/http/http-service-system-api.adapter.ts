import {
  FailedSourceApiFault,
  type ForFetchingServiceSystemApi,
  InvalidSourceApiTimeoutFault,
  InvalidSourceApiUrlFault,
  MalformedSourceApiAnswerFault,
} from "../../app/port/out/fetching-service-system-api.port";
import type { RawSourceDocument } from "../../app/port/out/fetching-source-api.port";
import type { ForReadingClock } from "../../app/port/out/reading-clock.port";

/** A record as the Service System API lists it, before the domain reads it. */
export interface RawServiceSystemApiRecord {
  recordId: string;
  category: string;
  title: string;
  performedAt: string;
  url: string;
}

/** A record as the Service System API lists it, mapped to what every source system's document carries, fetched at the time given, with the record itself as its content; an entry that is no record maps to empty metadata, which the domain refuses. */
export function mapServiceSystemApiRecord(
  rawServiceSystemApiRecord: RawServiceSystemApiRecord | null,
  fetchedAt: Date,
): RawSourceDocument {
  return {
    metadata: {
      id: rawServiceSystemApiRecord?.recordId,
      type: rawServiceSystemApiRecord?.category,
      title: rawServiceSystemApiRecord?.title,
      fetchedAt: fetchedAt.toISOString(),
      url: rawServiceSystemApiRecord?.url,
    } as RawSourceDocument["metadata"],
    content: rawServiceSystemApiRecord,
  };
}

const SERVICE_SYSTEM_API_FIX =
  "Check that the Service System runs at the address SERVICE_URL names.";

export class HttpServiceSystemApi implements ForFetchingServiceSystemApi {
  readonly #serviceSystemApiUrl: string;
  readonly requestTimeoutMs: number;
  readonly #clock: ForReadingClock;

  /** Asks the Service System API at its address, dropping a request it does not answer within its own timeout; each record is stamped with the time the clock reads when the API answered. */
  constructor(serviceSystemApiUrl: string, requestTimeoutMs: number, clock: ForReadingClock) {
    this.#clock = clock;
    // a trailing slash keeps the base's own path when the route is joined to it;
    // an address that is no URL is refused at start rather than on the first search
    if (!URL.canParse(serviceSystemApiUrl)) {
      throw new InvalidSourceApiUrlFault({
        message: `SERVICE_URL is set to "${serviceSystemApiUrl}", which is no URL.`,
        fix: "Set SERVICE_URL to the Service System's address, such as http://localhost:3002.",
      });
    }
    this.#serviceSystemApiUrl = serviceSystemApiUrl.endsWith("/")
      ? serviceSystemApiUrl
      : `${serviceSystemApiUrl}/`;
    if (!Number.isInteger(requestTimeoutMs) || requestTimeoutMs <= 0) {
      throw new InvalidSourceApiTimeoutFault({
        message: `SERVICE_TIMEOUT_MS is set to "${requestTimeoutMs}", which is no whole number of milliseconds above 0.`,
        fix: "Set SERVICE_TIMEOUT_MS to the Service System API's timeout in milliseconds, such as 30000, or leave it unset for 30 seconds.",
      });
    }
    this.requestTimeoutMs = requestTimeoutMs;
  }

  async fetchVehicleRecords(vinText: string): Promise<RawSourceDocument[]> {
    const serviceSystemApiResponse = await fetch(
      new URL(`vehicles/${encodeURIComponent(vinText)}/records`, this.#serviceSystemApiUrl),
      { signal: AbortSignal.timeout(this.requestTimeoutMs) },
    ).catch((fetchError: unknown) => {
      throw new FailedSourceApiFault({
        message:
          // the abort is a DOMException, an Error of another realm under some runners
          (fetchError as { name?: unknown } | undefined)?.name === "TimeoutError"
            ? `The Service System API did not answer within its timeout of ${this.requestTimeoutMs} ms.`
            : "The Service System API could not be reached.",
        fix: SERVICE_SYSTEM_API_FIX,
        cause: fetchError,
      });
    });
    if (!serviceSystemApiResponse.ok) {
      // an unread body holds its connection open until it is collected
      await serviceSystemApiResponse.body?.cancel();
      throw new FailedSourceApiFault({
        message: `The Service System API answered ${serviceSystemApiResponse.status}.`,
        fix: SERVICE_SYSTEM_API_FIX,
      });
    }
    // the parse error is left out: its message may quote the body, and so a document
    const serviceSystemApiBody = (await serviceSystemApiResponse.json().catch(() => {
      throw new MalformedSourceApiAnswerFault({
        message: "The Service System API answered with something that is not JSON.",
        fix: SERVICE_SYSTEM_API_FIX,
      });
    })) as { records?: unknown } | null;
    if (!Array.isArray(serviceSystemApiBody?.records)) {
      throw new MalformedSourceApiAnswerFault({
        message: "The Service System API answered without a list of records.",
        fix: SERVICE_SYSTEM_API_FIX,
      });
    }
    const fetchedAt = this.#clock.readCurrentTime();
    return (serviceSystemApiBody.records as (RawServiceSystemApiRecord | null)[]).map(
      (rawServiceSystemApiRecord) =>
        mapServiceSystemApiRecord(rawServiceSystemApiRecord, fetchedAt),
    );
  }
}
