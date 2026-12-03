import { setTimeout as waitForTimeout } from "node:timers/promises";
import type { ForReadingClock } from "../app/port/out/reading-clock.port";

export class SystemClock implements ForReadingClock {
  readCurrentTime(): Date {
    return new Date();
  }

  waitForDuration(durationMs: number, abortSignal: AbortSignal): Promise<void> {
    return waitForTimeout(durationMs, undefined, { signal: abortSignal });
  }
}
