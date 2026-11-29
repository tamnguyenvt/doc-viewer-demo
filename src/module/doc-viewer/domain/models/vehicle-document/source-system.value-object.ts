/** The source system holding a document. */
export class SourceSystem {
  static readonly SALES = new SourceSystem("sales");
  static readonly SERVICE = new SourceSystem("service");

  private constructor(readonly name: "sales" | "service") {}

  toJSON(): string {
    return this.name;
  }
}
