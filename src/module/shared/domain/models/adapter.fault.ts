import { DomainFault } from "./domain.fault";

/** What stands behind a driven port refusing or out of reach. */
export class AdapterFault extends DomainFault {}

// Doc Viewer

/** The address a source system's API is set at is no URL. */
export class InvalidSourceApiUrlFault extends AdapterFault {}

/** A source system's API timeout is set to what is no whole number of milliseconds above 0. */
export class InvalidSourceApiTimeoutFault extends AdapterFault {}

/** A source system's API could not be reached, or answered with an error. */
export class FailedSourceApiFault extends AdapterFault {}

/** A source system's API answered with something that is not its list. */
export class MalformedSourceApiAnswerFault extends AdapterFault {}

/** The store of the source systems' last answers could not be reached, or refused a command. */
export class FailedSourceCacheStoreFault extends AdapterFault {}

/** The lock of the requests on their way to the source systems could not be reached, refused a command, or holds what cannot be read. */
export class FailedSourceRequestLockFault extends AdapterFault {}
