/** How a search asks a source system: how long it waits for an answer before counting the source system as failed (DOCVIEWER-FR-009). */
export class FetchingSourcePolicy {
  readonly answerDeadlineMs = 5_000;
}
