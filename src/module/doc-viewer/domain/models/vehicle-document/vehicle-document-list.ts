import type { VehicleDocument } from "./vehicle-document";
import type { Vin } from "./vin.value-object";

/** Every document of a vehicle from both source systems. */
export class VehicleDocumentList {
  readonly documents: readonly VehicleDocument[];

  private constructor(
    readonly vin: Vin,
    vehicleDocuments: readonly VehicleDocument[],
  ) {
    this.documents = vehicleDocuments;
  }

  static of(vin: Vin, vehicleDocuments: readonly VehicleDocument[]): VehicleDocumentList {
    return new VehicleDocumentList(vin, vehicleDocuments);
  }
}
