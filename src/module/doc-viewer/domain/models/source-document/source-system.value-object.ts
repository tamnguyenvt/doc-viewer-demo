/** The source system holding a document. */
export class SourceSystem {
  static readonly SALES = new SourceSystem("sales", "Sales System");
  static readonly SERVICE = new SourceSystem("service", "Service System");

  private constructor(
    readonly name: "sales" | "service",
    /** The name the person knows it by. */
    readonly title: string,
  ) {}

  /** The source system of that name; none where no source system has it. */
  static of(sourceSystemName: string): SourceSystem | undefined {
    return [SourceSystem.SALES, SourceSystem.SERVICE].find(
      (sourceSystem) => sourceSystem.name === sourceSystemName,
    );
  }

  toJSON(): string {
    return this.name;
  }
}
