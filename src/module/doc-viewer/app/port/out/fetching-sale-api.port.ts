import type { ForFetchingSourceApi, RawSourceDocument } from "./fetching-source-api.port";

export {
  FailedSourceApiFault,
  InvalidSourceApiTimeoutFault,
  InvalidSourceApiUrlFault,
  MalformedSourceApiAnswerFault,
} from "../../../../shared/domain/models/adapter.fault";

export interface ForFetchingSaleApi extends ForFetchingSourceApi {
  /** The documents the Sales API lists for a VIN, each as every source system's document is handed over; none where it holds none. */
  fetchVehicleDocuments(vinText: string): Promise<RawSourceDocument[]>;
}
