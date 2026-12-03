export interface FaultDetails {
  /** What is wrong, never only that something is. */
  message: string;
  /** The next move. */
  fix: string;
  /** The system's own fault unless raised as the person's, `false`. */
  internal?: boolean;
  cause?: unknown;
}

/** The base of every fault. */
export class DomainFault extends Error {
  readonly fix: string;
  readonly isInternal: boolean;

  constructor({ message, fix, internal = true, cause }: FaultDetails) {
    super(message, { cause });
    this.name = new.target.name;
    this.fix = fix;
    this.isInternal = internal;
  }
}
