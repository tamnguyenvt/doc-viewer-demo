/** How a search asks a source system: how long it waits for an answer before counting the source system as failed (DOCVIEWER-FR-009). */
export class FetchingSourcePolicy {
  readonly answerDeadlineMs = 5_000;

  /** When the source system's answer is no longer waited for, from the time its request started. */
  answerDeadlineOf(startedAt: Date): Date {
    return new Date(startedAt.getTime() + this.answerDeadlineMs);
  }
}
