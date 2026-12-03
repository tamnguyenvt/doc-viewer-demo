/** How a search ended: every source system yielded documents, some did, none did, or its VIN was refused. */
export class SearchResult {
  static readonly ANSWERED = new SearchResult("answered");
  static readonly PARTIAL = new SearchResult("partial");
  static readonly FAILED = new SearchResult("failed");
  static readonly REFUSED = new SearchResult("refused");

  private constructor(readonly name: "answered" | "partial" | "failed" | "refused") {}

  toJSON(): string {
    return this.name;
  }
}
