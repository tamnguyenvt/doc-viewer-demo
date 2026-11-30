import type { ForReadingClock } from "../../app/port/out/reading-clock.port";

export class InMemoryClock implements ForReadingClock {
  /** The time it reads, until it is set to another. */
  currentTime: Date;

  constructor(currentTime: Date) {
    this.currentTime = currentTime;
  }

  readCurrentTime(): Date {
    return this.currentTime;
  }
}
