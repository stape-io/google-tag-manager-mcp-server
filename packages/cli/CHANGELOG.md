# google-tag-manager-mcp-server

## 7.0.0

### Major Changes

- d629f84: 'list' on `gtm_account_read` stopped after Google's first page of results. It now reads every page and returns the accounts 50 at a time, with `page` and `itemsPerPage` like the other paged lists. The result changed from `{ account: [...] }` to `{ data: [...], pagination: {...} }`.
- b05676a: Split every tool that mixed reads with changes into a `_read` tool and a `_write` tool, so an MCP client can approve reads without also approving deletes, publishes or permission changes. `gtm_account`, `gtm_built_in_variable`, `gtm_client`, `gtm_container`, `gtm_environment`, `gtm_folder`, `gtm_gtag_config`, `gtm_tag`, `gtm_template`, `gtm_transformation`, `gtm_trigger`, `gtm_user_permission`, `gtm_variable`, `gtm_version`, `gtm_workspace` and `gtm_zone` are replaced by `<name>_read` and `<name>_write`. `gtag_destination` and `gtm_version_header` are renamed to `gtag_destination_read` and `gtm_version_header_read`. The old names are removed with no alias; see [Migrating from 6.x](https://github.com/stape-io/google-tag-manager-mcp-server/blob/main/packages/cli/README.md#migrating-from-6x) for where each action moved. Arguments and results are unchanged, except for ID arguments (below), `gtm_account_read`, where `accountId` is now optional because 'list' doesn't use it, and the `gtm_container_read` 'lookup' and account 'list' changes described in their own entries. Re-create any per-tool allow or deny rules for the new names: a rule on an old name no longer matches anything, so a tool you had blocked, such as publishing through `gtm_version_write`, can fall under a broader allow rule without a prompt.

  Every tool now declares a `title` and all four MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`). `_read` tools are read-only and idempotent; `_write` tools are destructive. Only `gtm_template_write` is open-world, because `importFromGallery` fetches a template from a public GitHub repository.

  Every built-in tool argument that takes a single ID (`accountId`, `containerId`, `tagId`, …), and both container IDs in `combineConfig`, now declares the pattern `^[A-Za-z0-9_-]*$`, and input validation rejects anything else. Arrays of IDs and IDs inside the other config objects are not checked, because they never go into a request path. An ID with '/', ':' or '#' could rewrite the Google API request path, so an auto-approved `_read` tool could otherwise reach a write endpoint.

  Core exports `READ_ONLY_ANNOTATIONS` and `writeAnnotations()` for custom tools that should declare the same annotations, `REMOVED_TOOLS` (each removed name with its replacements), and `GTM_ID_PATTERN` with `withGtmIdPatterns()` for custom tools that take GTM IDs.

### Minor Changes

- c94920d: Find a container by its GTM ID: `gtm_container_read` 'lookup' now accepts `tagId` (e.g. `GTM-ABC123`) as an alternative to `destinationId`, and returns the container with its numeric account and container IDs. `accountId` is now optional on `gtm_container_read`, because 'lookup' doesn't use it; 'get', 'list' and 'snippet' still need it.
- 1839df0: Cache complete tag, trigger, and variable lists across numeric pages for 30 seconds, with credential/resource isolation and bounded retention. Add `fresh: true` to bypass cached and shared reads, and invalidate snapshots around mutations. Core-library factories, direct tool registration, and the CLI enable caching by default. CLI users can set `GTM_SNAPSHOT_CACHE_ENABLED=false`; embedders can pass `runtime: createGtmRuntime({ enabled: false })` to opt out or supply cache backends and usage observers.

  Add opt-in request scheduling with paced Google attempts, bounded quota retries, and cancellation. The CLI accepts `GTM_REQUEST_SCHEDULER_ENABLED=true`; a local scheduler coordinates one process. Supplied cache backends must configure their own scheduler. Scheduled lists have a five-minute total budget, with up to 25 seconds per upstream request including queueing and retries; ordinary calls retain a 25-second total budget. Unscheduled reads retain normal caller and transport limits.

  Allow custom tools to select a list or single-operation budget explicitly. Reuse complete snapshots across automatic replacements while preserving fresh-read and mutation barriers. Document client timeout configuration for long lists.

  Forward MCP cancellation to in-flight Google requests for all core action tools, including when scheduling is disabled.

  Require Node.js 20.3 or newer.

### Patch Changes

- 0ff44e3: Fix built-in variable 'revert', which sent a doubled path and got a 404 from Google.
- Updated dependencies [d629f84]
- Updated dependencies [0ff44e3]
- Updated dependencies [c94920d]
- Updated dependencies [1839df0]
- Updated dependencies [b05676a]
  - google-tag-manager-mcp-core@4.0.0

## 6.0.1

### Patch Changes

- f3d3f4b: Publish through npm trusted publishing (OIDC). Releases now come with npm provenance attestations; there are no functional changes.
- Updated dependencies [f3d3f4b]
  - google-tag-manager-mcp-core@3.0.1

## 6.0.0

### Major Changes

- 371f475: **Breaking:** the stdio server now negotiates MCP protocol revision **2026-07-28**, and migrates to the MCP TypeScript SDK v2 packages (`@modelcontextprotocol/server` `^2.0.0` replaces `@modelcontextprotocol/sdk`).

  The entrypoint serves through `serveStdio()` instead of connecting an `McpServer` to a `StdioServerTransport` directly. The opening exchange now selects the era: a `server/discover` probe pins the connection to 2026-07-28, and 2026-era responses carry the new envelope (`resultType`, SEP-2549 `ttlMs`/`cacheScope` cache hints, and server identity in `_meta`). A bare `McpServer` + `StdioServerTransport` serves the 2025 era only no matter which SDK version it is built against, which is why this had to change rather than ride along with the dependency bump.

  **Existing 2025-era clients keep working unchanged** — the legacy `initialize` handshake is still served and still negotiates the same protocol version as before. Requires Node.js 20+.

### Minor Changes

- 7620542: New tools and actions:

  - **`gtm_auth_status`** — diagnoses the configured Google credentials: whether a token can be obtained and is accepted, when it expires, and which Tag Manager scopes are granted or missing. Never returns the token.
  - **`gtm_guide`** — GTM best-practice guidance as markdown by `topic`: `safeEditing`, `naming`, `audit`, `trackingPlan`, `consentMode`, `serverSide`.
  - **`gtm_template` `importFromGallery`** — imports a Community Template Gallery template (`galleryOwner`, `galleryRepository`, optional `gallerySha`; requires `acknowledgePermissions: true`).
  - **`gtm_workspace` `bulkUpdate`** — applies several entity changes atomically through the GTM API's `workspaces.bulk_update`. `changes` is a list of `{ changeStatus, entity }`; new entities use `new_N` temporary IDs that other changes in the same call can reference.

  Fix: the `client` variant of `gtm_workspace`'s `entity` parameter (`resolveConflict`) was typed with the transformation schema; it now uses the client schema. The entity schema is emitted once under `$defs` (`GtmEntity`) and referenced from both `entity` and `changes[].entity`.

  Fix: `gtm_workspace`'s `changeStatus` description for `resolveConflict` listed `'modified'`/`'unmodified'`, which the GTM API rejects; it now lists the real values `'added'`, `'updated'`, `'deleted'`, `'none'`.

### Patch Changes

- Updated dependencies [371f475]
- Updated dependencies [7620542]
- Updated dependencies [34a682f]
  - google-tag-manager-mcp-core@3.0.0

## 5.1.1

### Patch Changes

- 4110549: Fix write actions (create/update/delete) returning an empty `Google API Error <code> -` message instead of Google's actual error detail. The shared error formatter only read the legacy `error.errors[]` field from the old Google API client, which modern `@googleapis/tagmanager` errors don't populate; it now falls back to `error.message` so the real cause is surfaced.
- Updated dependencies [4110549]
- Updated dependencies [c7ae1fe]
  - google-tag-manager-mcp-core@2.1.1

## 5.1.0

### Minor Changes

- 6a85991: Fix `gtm_destination` crashing with `allItems.slice is not a function` when the Google API returns an empty object for a container with no linked Google Tags, and rename the tool to `gtag_destination` to reflect that it manages Google Tags (tagmanager.google.com/#/home#tags), not classic GTM container destinations. Also removed the `get`, `link`, and `unlink` actions: `get`/`link` are deprecated by Google and `unlink` was never part of the API; `list` is now the only supported action.

### Patch Changes

- Updated dependencies [6a85991]
  - google-tag-manager-mcp-core@2.1.0

## 5.0.0

### Major Changes

- b519712: Require zod v4. The `zod` peer dependency moves from `^3.22.4` to `^4.4.3`, so consumers passing their own schemas have to upgrade alongside.

### Patch Changes

- Updated dependencies [b519712]
  - google-tag-manager-mcp-core@2.0.0

## 4.0.0

### Major Changes

- cd33be4: The npm package is a working local MCP server again.

  Since 2.0.0 the published `bin` pointed at the Cloudflare Worker entry point, which has no shebang and no stdio transport, so `npx google-tag-manager-mcp-server` did nothing. It now starts a real MCP server over stdio, built on `google-tag-manager-mcp-core`.

  Credentials come from the environment — a service account key, an OAuth refresh token, or an access token. The hosted server at `gtm-mcp.stape.ai` is unaffected and still handles Google OAuth for you.
