export interface ForReportingProgress {
  /** Writes a problemError the person is not told of — its name, message, stack and causes. */
  reportProblem(problemError: Error): void;
}
