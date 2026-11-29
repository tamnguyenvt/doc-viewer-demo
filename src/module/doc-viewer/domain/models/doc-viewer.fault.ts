import { DomainFault } from "../../../shared/domain/models/domain.fault";

/** A VIN that is not 17 letters and digits, or holds I, O or Q. */
export class InvalidVinFault extends DomainFault {}

/** A source system listed a document that cannot be read as one. */
export class MalformedSourceDocumentFault extends DomainFault {}
