// Tiny zod → OpenAPI-style JSON schema converter, just enough for tool defs.
// Avoids the zod-to-json-schema dep so the demo stays lean.

import { ZodType, z } from "zod";

type Schema = Record<string, unknown>;

export default function zodToJsonSchema(schema: ZodType<unknown>): Schema {
  const def = (schema as unknown as { _def: { typeName: string } })._def;
  switch (def.typeName) {
    case "ZodObject":
      return objectSchema(schema as z.ZodObject<z.ZodRawShape>);
    case "ZodArray":
      return {
        type: "array",
        items: zodToJsonSchema((schema as z.ZodArray<ZodType>).element),
      };
    case "ZodString":
      return { type: "string" };
    case "ZodNumber":
      return { type: "number" };
    case "ZodBoolean":
      return { type: "boolean" };
    case "ZodOptional":
      return zodToJsonSchema((schema as z.ZodOptional<ZodType>).unwrap());
    case "ZodDefault":
      return zodToJsonSchema(
        (schema as z.ZodDefault<ZodType>)._def.innerType,
      );
    case "ZodEnum": {
      const values = (schema as z.ZodEnum<[string, ...string[]]>).options;
      return { type: "string", enum: values };
    }
    case "ZodUnion": {
      const opts = (schema as z.ZodUnion<[ZodType, ...ZodType[]]>).options;
      return { anyOf: opts.map((o) => zodToJsonSchema(o)) };
    }
    case "ZodLiteral":
      return {
        type: typeof (schema as z.ZodLiteral<unknown>).value,
        const: (schema as z.ZodLiteral<unknown>).value,
      };
    default:
      return { type: "object" };
  }
}

function objectSchema(schema: z.ZodObject<z.ZodRawShape>): Schema {
  const shape = schema.shape as Record<string, ZodType>;
  const properties: Schema = {};
  const required: string[] = [];
  for (const [key, child] of Object.entries(shape)) {
    properties[key] = zodToJsonSchema(child);
    const isOpt =
      (child as unknown as { isOptional?: () => boolean }).isOptional?.() ??
      false;
    if (!isOpt) required.push(key);
  }
  const out: Schema = { type: "object", properties };
  if (required.length) out.required = required;
  return out;
}
