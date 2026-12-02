import { DomainFault } from "./domain.fault";

/** The base of what a kernel's lib refuses. */
export class LibFault extends DomainFault {}

/** A circuit breaker failing a call for a reason of its own, not the call's: open, or anything that is no fault of the call. */
export class CircuitBreakerFault extends LibFault {}
