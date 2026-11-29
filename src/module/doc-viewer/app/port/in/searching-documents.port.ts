import type { FaultDTOs } from "../../../../shared/app/port/in/index";
import type { DocViewerDTOs } from "./doc-viewer.dto";

export { FaultDTOs } from "../../../../shared/app/port/in/index";
export { DocViewerDTOs } from "./doc-viewer.dto";

export interface SearchingDocumentsUseCase {
  /** Every document of the vehicle the VIN names, from both source systems; an invalid VIN is refused. */
  searchDocuments(vinText: string): Promise<DocViewerDTOs.VehicleDocumentList | FaultDTOs.Fault>;
}
