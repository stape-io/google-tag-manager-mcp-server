---
name: google-tag-manager
description: Use when working with Google Tag Manager through the Stape GTM MCP server (tools named gtm_*) - auditing a container, adding or changing tags, triggers, variables or templates, planning tracking, setting up Consent Mode or server-side tagging, or publishing a container version.
---

# Google Tag Manager via the Stape GTM MCP server

Setup: hosted at `https://gtm-mcp.stape.io/mcp` (Google OAuth in the browser), or locally with `npx -y google-tag-manager-mcp-server` and your own credentials. See the [README](https://github.com/stape-io/google-tag-manager-mcp-server#readme).

## How the tools are shaped

Each GTM resource has a `_read` tool that never changes anything and a `_write` tool that does, each with an `action` parameter: `gtm_account_read`, `gtm_account_write`, `gtm_container_read`, `gtm_container_write`, `gtm_workspace_read`, `gtm_workspace_write`, `gtm_tag_read`, `gtm_tag_write`, `gtm_trigger_read`, `gtm_trigger_write`, `gtm_variable_read`, `gtm_variable_write`, `gtm_built_in_variable_read`, `gtm_built_in_variable_write`, `gtm_folder_read`, `gtm_folder_write`, `gtm_template_read`, `gtm_template_write`, `gtm_client_read`, `gtm_client_write`, `gtm_transformation_read`, `gtm_transformation_write`, `gtm_zone_read`, `gtm_zone_write`, `gtm_environment_read`, `gtm_environment_write`, `gtm_version_read`, `gtm_version_write`, `gtm_version_header_read`, `gtm_gtag_config_read`, `gtm_gtag_config_write`, `gtag_destination_read`, `gtm_user_permission_read`, `gtm_user_permission_write`. Plus `gtm_guide` (best-practice guidance) and `gtm_auth_status` (credential diagnostics).

Navigate top-down: `gtm_account_read` list → `gtm_container_read` list → `gtm_workspace_read` list → entities in that workspace.

If the user gives a GTM ID (`GTM-ABC123`), skip the account and container lists: `gtm_container_read` `lookup` with `tagId` returns the numeric `accountId` and `containerId`.

## Rules

1. **Read the guide first.** Call `gtm_guide` with the topic that matches the task (`safeEditing`, `naming`, `audit`, `trackingPlan`, `consentMode`, `serverSide`) before planning changes.
2. **Updates replace the whole entity.** Always `get` first, apply the change to the full object, and send it back with its `fingerprint`. Anything omitted is deleted.
3. **Work in a workspace, never live.** Check with `gtm_workspace_read` `getStatus` and `quickPreview` before creating a version.
4. **Related changes go together.** Use `gtm_workspace_write` `bulkUpdate` (temporary IDs `new_1`, `new_2`, ...) so a tag and its new trigger land atomically.
5. **Prefer gallery templates over Custom HTML.** `gtm_template_write` `importFromGallery` needs `acknowledgePermissions: true` — show the user the permissions the template requests and get consent first.
6. **Publishing and deleting need explicit user confirmation.** `gtm_version_write` `publish` changes live traffic; `remove` actions are destructive.
7. **Auth errors:** on a 401/403 call `gtm_auth_status`. It shows whether the token works, when it expires and which scopes are missing.
8. **Large lists paginate.** Follow `pagination.nextPage`; for versions use `resourceType` to page through one resource type at a time.
