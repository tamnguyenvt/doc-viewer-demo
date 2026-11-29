import { z } from "../../../domain/libs/validator.lib";
import { dto, groupByType } from "./dto.schema";

/** A fault as the person is told of it: its name, what is wrong and the next move. */
const FaultSchema = dto(
  "Fault",
  z.object({ name: z.string(), message: z.string(), fix: z.string() }),
);

export const FaultDTOs = groupByType([FaultSchema]);

export namespace FaultDTOs {
  export type Fault = z.infer<typeof FaultSchema>;
}
