import type { ForReadingClock } from "../../app/port/out/reading-clock.port";

export class InMemoryClock implements ForReadingClock {
  /** The time it reads, until it is set to another. */
  currentTime: Date;
  /** How long each wait lasts in place of the duration asked for, while it is set. */
  shortenedWaitMs: number | undefined;

  constructor(currentTime: Date) {
    this.currentTime = currentTime;
  }

  readCurrentTime(): Date {
    return this.currentTime;
  }

  /** Waits on a timer, as the system's clock does, so a test's fake timers drive it; the time it reads stays as set. */
  waitForDuration(durationMs: number, abortSignal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (abortSignal.aborted) {
        reject(abortSignal.reason);
        return;
      }
      const waitTimer = setTimeout(resolve, this.shortenedWaitMs ?? durationMs);
      abortSignal.addEventListener(
        "abort",
        () => {
          clearTimeout(waitTimer);
          reject(abortSignal.reason);
        },
        { once: true },
      );
    });
  }
}
