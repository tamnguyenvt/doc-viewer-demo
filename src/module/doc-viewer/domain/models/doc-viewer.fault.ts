import { ApplicationFault } from "../../../shared/domain/models/application.fault";
import { DomainFault } from "../../../shared/domain/models/domain.fault";

/** A VIN that is not 17 letters and digits, or holds I, O or Q. */
export class InvalidVinFault extends DomainFault {}

/** A source system listed a document that cannot be read as one. */
export class MalformedSourceDocumentFault extends DomainFault {}

/** A source system did not answer within the time a search waits for it. */
export class LateSourceAnswerFault extends ApplicationFault {}

/** The request to a source system that another search sent, and this one waited on, failed. */
export class FailedSharedSourceRequestFault extends ApplicationFault {}

/** A source system yields nothing for a search; the other's documents are still answered. */
export class UnavailableSourceFault extends ApplicationFault {}

/** Neither source system yields anything for a search. */
export class UnavailableSourcesFault extends ApplicationFault {}

/** A source system's breaker is open: it is not asked for a while, its last requests failed in a row (DOCVIEWER-FR-026). */
export class OpenSourceBreakerFault extends ApplicationFault {}
