import { z } from "../../../domain/libs/validator.lib";

/** The one way a DTO is made: the schema of `{ type, data }`, `type` the model's name, made by its `of`. */
export function dto<Type extends string, Data extends z.ZodType>(dtoType: Type, dataSchema: Data) {
  return Object.assign(z.object({ type: z.literal(dtoType), data: dataSchema }), {
    dtoType,
    of: (dtoData: z.infer<Data>): { type: Type; data: z.infer<Data> } => ({
      type: dtoType,
      data: dtoData,
    }),
  });
}

/** Keys a set of DTO schemas by the `type` each carries. */
export function groupByType<const Schemas extends readonly { dtoType: string }[]>(
  dtoSchemas: Schemas,
): { [Schema in Schemas[number] as Schema["dtoType"]]: Schema } {
  return Object.fromEntries(dtoSchemas.map((dtoSchema) => [dtoSchema.dtoType, dtoSchema])) as {
    [Schema in Schemas[number] as Schema["dtoType"]]: Schema;
  };
}
