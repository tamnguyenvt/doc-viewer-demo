import type { SaleDocumentContent } from "./sale-document";
import type { ServiceRecordContent } from "./service-record";
import type { VehicleDocument } from "./vehicle-document";
import type { Vin } from "./vin.value-object";

/** Every document of a vehicle from both source systems. */
export class VehicleDocumentList {
  readonly documents: readonly VehicleDocument<SaleDocumentContent | ServiceRecordContent>[];

  private constructor(
    readonly vin: Vin,
    vehicleDocuments: readonly VehicleDocument<SaleDocumentContent | ServiceRecordContent>[],
  ) {
    this.documents = vehicleDocuments;
  }

  static of(
    vin: Vin,
    vehicleDocuments: readonly VehicleDocument<SaleDocumentContent | ServiceRecordContent>[],
  ): VehicleDocumentList {
    return new VehicleDocumentList(vin, vehicleDocuments);
  }
}
