import type { ForReportingProgress } from "../app/port/out/reporting-progress.port";

export class ConsoleReporter implements ForReportingProgress {
  reportProblem(problemError: Error): void {
    console.error(problemError);
  }
}
