import { DomainFault } from "../domain/models/domain.fault";
import { FaultDTOs } from "./port/in/fault.dto";
import type { ForReportingProgress } from "./port/out/reporting-progress.port";

/** The base every use case extends; every operation answers through `answerWithFaultDTO`. */
export abstract class ApplicationService {
  readonly #reporter: ForReportingProgress;

  protected constructor(reporter: ForReportingProgress) {
    this.#reporter = reporter;
  }

  /** Logs a problem the operation answers past, such as a source it does without. */
  protected reportProblem(problemError: Error): void {
    this.#reporter.reportProblem(problemError);
  }

  /** The operation's answer, or the fault it raised as a DTO; an internal fault is reported first. */
  protected async answerWithFaultDTO<Answer>(
    operation: () => Promise<Answer>,
  ): Promise<Answer | FaultDTOs.Fault> {
    try {
      return await operation();
    } catch (problemError) {
      if (problemError instanceof DomainFault && !problemError.isInternal) {
        return FaultDTOs.Fault.of({
          name: problemError.name,
          message: problemError.message,
          fix: problemError.fix,
        });
      }
      this.#reporter.reportProblem(
        problemError instanceof Error ? problemError : new Error(String(problemError)),
      );
      return FaultDTOs.Fault.of({
        name: "InternalFault",
        message: "Something went wrong on our side.",
        fix: "Try again in a moment; if it keeps failing, tell whoever runs the Document Viewer.",
      });
    }
  }
}
