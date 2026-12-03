export interface ForReadingClock {
  /** The time it is now. */
  readCurrentTime(): Date;
  /** Resolves once the duration has passed; rejects once the signal aborts before. */
  waitForDuration(durationMs: number, abortSignal: AbortSignal): Promise<void>;
}
