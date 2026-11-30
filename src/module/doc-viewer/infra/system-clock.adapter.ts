import type { ForReadingClock } from "../app/port/out/reading-clock.port";

export class SystemClock implements ForReadingClock {
  readCurrentTime(): Date {
    return new Date();
  }
}
