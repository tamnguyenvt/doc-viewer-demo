/** How the circuit breaker of a source system that keeps failing opens: after how many failed requests in a row, and for how long it is not asked (DOCVIEWER-FR-026). */
export class SourceBreakerPolicy {
  readonly openingFailureCount = 5;
  readonly openMs = 30_000;
}
