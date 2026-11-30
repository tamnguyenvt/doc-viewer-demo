export {
  FailedSourceApiFault,
  InvalidSourceApiUrlFault,
  MalformedSourceApiAnswerFault,
} from "../../../../shared/domain/models/adapter.fault";

/** A document as the Sales API lists it, before the domain reads it. */
export interface RawSaleApiDocument {
  documentId: string;
  documentType: string;
  title: string;
  issuedAt: string;
  link: string;
}

export interface ForFetchingSaleApi {
  /** The documents the Sales API lists for a VIN; none where it holds none. */
  fetchVehicleDocuments(vin: string): Promise<RawSaleApiDocument[]>;
}
