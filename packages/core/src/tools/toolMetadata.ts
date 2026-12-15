import type { ToolAnnotations } from "@modelcontextprotocol/server";

/** For tools whose every action only reads the user's GTM accounts. */
export const READ_ONLY_ANNOTATIONS: ToolAnnotations = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

/**
 * For tools that change GTM resources. Every GTM write tool can update,
 * remove or revert something, so none of them is additive-only.
 */
export function writeAnnotations({
  idempotent = false,
  openWorld = false,
}: { idempotent?: boolean; openWorld?: boolean } = {}): ToolAnnotations {
  return {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: idempotent,
    openWorldHint: openWorld,
  };
}
