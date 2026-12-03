import type { ForReportingProgress } from "../../app/port/out/reporting-progress.port";

export class InMemoryReporter implements ForReportingProgress {
  readonly problemErrors: Error[] = [];

  reportProblem(problemError: Error): void {
    this.problemErrors.push(problemError);
  }
}
