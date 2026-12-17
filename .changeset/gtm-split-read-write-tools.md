---
"google-tag-manager-mcp-core": major
"google-tag-manager-mcp-server": major
---

Split every tool that mixed reads with changes into a `_read` tool and a `_write` tool, so an MCP client can approve reads without also approving deletes, publishes or permission changes. `gtm_account`, `gtm_built_in_variable`, `gtm_client`, `gtm_container`, `gtm_environment`, `gtm_folder`, `gtm_gtag_config`, `gtm_tag`, `gtm_template`, `gtm_transformation`, `gtm_trigger`, `gtm_user_permission`, `gtm_variable`, `gtm_version`, `gtm_workspace` and `gtm_zone` are replaced by `<name>_read` and `<name>_write`. `gtag_destination` and `gtm_version_header` are renamed to `gtag_destination_read` and `gtm_version_header_read`. The old names are removed with no alias; see [Migrating from 6.x](https://github.com/stape-io/google-tag-manager-mcp-server/blob/main/packages/cli/README.md#migrating-from-6x) for where each action moved. Arguments and results are unchanged, except for ID arguments (below), `gtm_account_read`, where `accountId` is now optional because 'list' doesn't use it, and the `gtm_container_read` 'lookup' and account 'list' changes described in their own entries. Re-create any per-tool allow or deny rules for the new names: a rule on an old name no longer matches anything, so a tool you had blocked, such as publishing through `gtm_version_write`, can fall under a broader allow rule without a prompt.

Every tool now declares a `title` and all four MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`). `_read` tools are read-only and idempotent; `_write` tools are destructive. Only `gtm_template_write` is open-world, because `importFromGallery` fetches a template from a public GitHub repository.

Every ID argument (`accountId`, `containerId`, `tagId`, …) of the built-in tools now declares the pattern `^[A-Za-z0-9_-]*$`, and input validation rejects anything else. An ID with '/', ':' or '#' could rewrite the Google API request path, so an auto-approved `_read` tool could otherwise reach a write endpoint.

Core exports `READ_ONLY_ANNOTATIONS` and `writeAnnotations()` for custom tools that should declare the same annotations, `REMOVED_TOOLS` (each removed name with its replacements), and `GTM_ID_PATTERN` with `withGtmIdPatterns()` for custom tools that take GTM IDs.
