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

const split = (name: string): readonly string[] => [
  `${name}_read`,
  `${name}_write`,
];

/** Tool names removed in 7.0, each with the tools that replaced it. */
export const REMOVED_TOOLS: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    gtm_account: split("gtm_account"),
    gtm_built_in_variable: split("gtm_built_in_variable"),
    gtm_client: split("gtm_client"),
    gtm_container: split("gtm_container"),
    gtm_environment: split("gtm_environment"),
    gtm_folder: split("gtm_folder"),
    gtm_gtag_config: split("gtm_gtag_config"),
    gtm_tag: split("gtm_tag"),
    gtm_template: split("gtm_template"),
    gtm_transformation: split("gtm_transformation"),
    gtm_trigger: split("gtm_trigger"),
    gtm_user_permission: split("gtm_user_permission"),
    gtm_variable: split("gtm_variable"),
    gtm_version: split("gtm_version"),
    gtm_workspace: split("gtm_workspace"),
    gtm_zone: split("gtm_zone"),
    gtag_destination: ["gtag_destination_read"],
    gtm_version_header: ["gtm_version_header_read"],
  });
