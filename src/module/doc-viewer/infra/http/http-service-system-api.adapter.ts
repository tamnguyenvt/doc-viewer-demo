import {
  FailedSourceApiFault,
  type ForFetchingServiceSystemApi,
  InvalidSourceApiUrlFault,
  MalformedSourceApiAnswerFault,
  type RawServiceSystemApiRecord,
} from "../../app/port/out/fetching-service-system-api.port";

const SERVICE_SYSTEM_API_FIX =
  "Check that the Service System runs at the address SERVICE_URL names.";

export class HttpServiceSystemApi implements ForFetchingServiceSystemApi {
  readonly #serviceSystemApiUrl: string;

  constructor(serviceSystemApiUrl: string) {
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
  }

  async fetchVehicleRecords(vin: string): Promise<RawServiceSystemApiRecord[]> {
    const serviceSystemApiResponse = await fetch(
      new URL(`vehicles/${encodeURIComponent(vin)}/records`, this.#serviceSystemApiUrl),
    ).catch((cause: unknown) => {
      throw new FailedSourceApiFault({
        message: "The Service System API could not be reached.",
        fix: SERVICE_SYSTEM_API_FIX,
        cause,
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
    return serviceSystemApiBody.records as RawServiceSystemApiRecord[];
  }
}
