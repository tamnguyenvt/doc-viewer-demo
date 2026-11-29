import { ApplicationService, type FaultDTOs, type ForReportingProgress } from "../../shared/module";
import type { SaleDocument } from "../domain/models/vehicle-document/sale-document";
import { SaleDocumentFactory } from "../domain/models/vehicle-document/sale-document.factory";
import type { ServiceRecord } from "../domain/models/vehicle-document/service-record";
import { ServiceRecordFactory } from "../domain/models/vehicle-document/service-record.factory";
import { VehicleDocumentList } from "../domain/models/vehicle-document/vehicle-document-list";
import { Vin } from "../domain/models/vehicle-document/vin.value-object";
import { DocViewerDTOs, type SearchingDocumentsUseCase } from "./port/in/searching-documents.port";
import type { ForFetchingSaleApi } from "./port/out/fetching-sale-api.port";
import type { ForFetchingServiceSystemApi } from "./port/out/fetching-service-system-api.port";

export class SearchingDocuments extends ApplicationService implements SearchingDocumentsUseCase {
  readonly #saleApi: ForFetchingSaleApi;
  readonly #serviceSystemApi: ForFetchingServiceSystemApi;

  constructor({
    saleApi,
    serviceSystemApi,
    reporter,
  }: {
    saleApi: ForFetchingSaleApi;
    serviceSystemApi: ForFetchingServiceSystemApi;
    reporter: ForReportingProgress;
  }) {
    super(reporter);
    this.#saleApi = saleApi;
    this.#serviceSystemApi = serviceSystemApi;
  }

  searchDocuments(vinText: string): Promise<DocViewerDTOs.VehicleDocumentList | FaultDTOs.Fault> {
    return this.answerWithFaultDTO(async () => {
      const vin = Vin.of(vinText);
      const [saleDocuments, serviceRecords] = await Promise.all([
        this.#fetchSaleDocuments(vin),
        this.#fetchServiceRecords(vin),
      ]);
      return this.#vehicleDocumentListDTOOf(
        VehicleDocumentList.of(vin, [...saleDocuments, ...serviceRecords]),
      );
    });
  }

  async #fetchSaleDocuments(vin: Vin): Promise<SaleDocument[]> {
    const saleApiDocuments = await this.#saleApi.fetchVehicleDocuments(vin.value);
    return saleApiDocuments.map((saleApiDocument) => SaleDocumentFactory.create(saleApiDocument));
  }

  async #fetchServiceRecords(vin: Vin): Promise<ServiceRecord[]> {
    const serviceSystemApiRecords = await this.#serviceSystemApi.fetchVehicleRecords(vin.value);
    return serviceSystemApiRecords.map((serviceSystemApiRecord) =>
      ServiceRecordFactory.create(serviceSystemApiRecord),
    );
  }

  #vehicleDocumentListDTOOf(
    vehicleDocumentList: VehicleDocumentList,
  ): DocViewerDTOs.VehicleDocumentList {
    return DocViewerDTOs.VehicleDocumentList.of({
      vin: vehicleDocumentList.vin.value,
      documents: vehicleDocumentList.documents.map((vehicleDocument) => ({
        source: vehicleDocument.source.name,
        id: vehicleDocument.id,
        type: vehicleDocument.type,
        title: vehicleDocument.title,
        date: vehicleDocument.date.toISOString(),
        url: vehicleDocument.url,
        content: { ...vehicleDocument.content },
      })),
    });
  }
}
