import { InvalidVinFault } from "../doc-viewer.fault";

const VIN_LENGTH = 17;
const VIN_FIX = "Type the vehicle's 17-character VIN as it is printed on its documents.";

/** A vehicle's VIN: 17 letters and digits, none of I, O or Q, in upper case; its check digit is not checked. */
export class Vin {
  private constructor(readonly value: string) {}

  static of(vinText: string): Vin {
    const trimmedVinText = vinText.trim();
    if (trimmedVinText.length !== VIN_LENGTH) {
      throw new InvalidVinFault({
        message: `A VIN is ${VIN_LENGTH} characters long; this one has ${trimmedVinText.length}.`,
        fix: VIN_FIX,
        internal: false,
      });
    }
    if (!/^[A-Za-z0-9]+$/.test(trimmedVinText)) {
      throw new InvalidVinFault({
        message: "A VIN holds letters and digits only.",
        fix: VIN_FIX,
        internal: false,
      });
    }
    const vinValue = trimmedVinText.toUpperCase();
    if (/[IOQ]/.test(vinValue)) {
      throw new InvalidVinFault({
        message: "A VIN never holds the letters I, O or Q.",
        fix: `${VIN_FIX} Read I as 1, and O or Q as 0.`,
        internal: false,
      });
    }
    return new Vin(vinValue);
  }
}
