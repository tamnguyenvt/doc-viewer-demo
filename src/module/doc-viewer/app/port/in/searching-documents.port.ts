import type { FaultDTOs } from "../../../../shared/app/port/in/index";
import type { DocViewerDTOs } from "./doc-viewer.dto";

export { FaultDTOs } from "../../../../shared/app/port/in/index";
export { DocViewerDTOs, SourceSystemNameSchema } from "./doc-viewer.dto";

export interface SearchingDocumentsUseCase {
  /** Every document of the vehicle the VIN names, from both source systems, with what it was searched by; an invalid VIN is refused. */
  searchVehicleDocuments(
    vinText: string,
  ): Promise<DocViewerDTOs.SearchDocumentsOutcome | FaultDTOs.Fault>;
}
