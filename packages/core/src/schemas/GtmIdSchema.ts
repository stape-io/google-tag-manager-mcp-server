import { z } from "zod";

/**
 * The characters a GTM ID can hold: numeric IDs, "new_1" temporary IDs and
 * "GTM-…"/"AW-…" public IDs. googleapis expands request paths with `{+path}`,
 * which keeps '/', ':', '#' and '..' as they are, so an ID with any of those
 * could rewrite the URL: a read tool's POST (quickPreview, entities) could
 * become a publish. Empty is allowed: it cannot change a path, and handlers
 * already check the IDs an action needs.
 */
export const GTM_ID_PATTERN = /^[A-Za-z0-9_-]*$/;

type IdField = z.ZodString | z.ZodOptional<z.ZodString>;

function withPattern(schema: IdField): IdField {
  // zod keeps a description per instance, so it is set again on the copy.
  if (schema instanceof z.ZodOptional) {
    return schema
      .unwrap()
      .regex(GTM_ID_PATTERN)
      .optional()
      .describe(schema.description ?? "");
  }
  return schema.regex(GTM_ID_PATTERN).describe(schema.description ?? "");
}

/**
 * Adds GTM_ID_PATTERN to every string field whose name ends in "Id". Arrays
 * of IDs are left as they are: they go into the query string, which is
 * encoded.
 */
export function withGtmIdPatterns<T extends Record<string, z.ZodType>>(
  fields: T,
): T {
  const patched: Record<string, z.ZodType> = { ...fields };
  for (const [name, schema] of Object.entries(fields)) {
    const inner = schema instanceof z.ZodOptional ? schema.unwrap() : schema;
    if (name.endsWith("Id") && inner instanceof z.ZodString)
      patched[name] = withPattern(schema as IdField);
  }
  return patched as T;
}
