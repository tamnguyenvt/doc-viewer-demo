export {
  FailedSourceApiFault,
  InvalidSourceApiUrlFault,
  MalformedSourceApiAnswerFault,
} from "../../../../shared/domain/models/adapter.fault";

/** A record as the Service System API lists it, before the domain reads it. */
export interface RawServiceSystemApiRecord {
  recordId: string;
  category: string;
  title: string;
  performedAt: string;
  url: string;
}

export interface ForFetchingServiceSystemApi {
  /** The records the Service System API lists for a VIN; none where it holds none. */
  fetchVehicleRecords(vin: string): Promise<RawServiceSystemApiRecord[]>;
}
