import type { SourceSystem } from "./source-system.value-object";

/** One document of a vehicle: what every source system's document carries, and its content as that source system gives it. */
export abstract class VehicleDocument<Content> {
  readonly source: SourceSystem;
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly date: Date;
  readonly url: string;
  readonly content: Content;

  protected constructor(vehicleDocumentFields: {
    source: SourceSystem;
    id: string;
    type: string;
    title: string;
    date: Date;
    url: string;
    content: Content;
  }) {
    this.source = vehicleDocumentFields.source;
    this.id = vehicleDocumentFields.id;
    this.type = vehicleDocumentFields.type;
    this.title = vehicleDocumentFields.title;
    this.date = vehicleDocumentFields.date;
    this.url = vehicleDocumentFields.url;
    this.content = vehicleDocumentFields.content;
  }
}
