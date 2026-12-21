# google-tag-manager-mcp-server

A local MCP server for the Google Tag Manager API. Your MCP client starts it on your machine, and it calls Google directly with credentials you provide. No data passes through Stape's server.

If you would rather not manage credentials, use the hosted server instead. It handles Google OAuth for you, see the [repository README](../../README.md#installation).

This page covers the released npm package. To test an unreleased fix or contribute to this repo, don't use `npx`. See [Test your changes locally](../../README.md#test-your-changes-locally) in the repository README, which builds from source so your changes are included.

## Usage

You need [Node.js](https://nodejs.org/) 20.3 or newer and an MCP client that can start local (stdio) servers. You don't install the server itself, because `npx` downloads it when your client starts it.

### 1. Get a Google credential

Create a [service account key](#service-account-recommended) and give the service account access in GTM, or pick one of the other [credentials](#credentials).

### 2. Add the server to your MCP client

`GOOGLE_SERVICE_ACCOUNT_KEY` takes the **contents** of the key file, not its path.

**Clients with an `mcp add` command** (Claude Code, Copilot CLI, Antigravity CLI). Paste the contents unchanged between the single quotes. For Claude Code:

```bash
claude mcp add gtm-mcp-server -e GOOGLE_SERVICE_ACCOUNT_KEY='{"type":"service_account", ... }' -- npx -y google-tag-manager-mcp-server
```

**Clients with a JSON config file** (Claude Desktop, VS Code, Cursor, Antigravity and others). The key has to be one escaped string. This command prints it, quotes included. Use the absolute path to your key:

```bash
node -p "JSON.stringify(JSON.stringify(require('/path/to/key.json')))"
```

Replace the whole value of `GOOGLE_SERVICE_ACCOUNT_KEY`, quotes included, with the output:

```json
{
  "mcpServers": {
    "gtm-mcp-server": {
      "command": "npx",
      "args": ["-y", "google-tag-manager-mcp-server"],
      "env": {
        "GOOGLE_SERVICE_ACCOUNT_KEY": "{\"type\":\"service_account\", ... }"
      }
    }
  }
}
```

The [repository README](../../README.md#installation) has the exact command or config file for each client. VS Code uses a slightly different format, also shown there.

The config holds your credentials, so don't commit it.

### 3. Check that it works

Restart the client, then ask your assistant to:

1. Run `gtm_auth_status`. It should report `"authenticated": true`.
2. List your GTM accounts. If an account is missing, the credential has no access to it in GTM.

If the server doesn't start, see [Troubleshooting](#troubleshooting).

## Credentials

Set one of these in the server's environment. If you set more than one, the server uses the first it finds, in the order below.

### Service account (recommended)

The server acts as its own Google identity, and it can only reach the accounts and containers you add it to.

1. In the [Google Cloud Console](https://console.cloud.google.com/), create or select a project and enable the **Tag Manager API**.
2. Go to **IAM & Admin → Service Accounts** and create a service account. It needs no Google Cloud roles, because its access comes from GTM.
3. Open the service account and go to **Keys → Add key → Create new key → JSON**. The key file downloads once and can't be downloaded again.
4. In GTM, go to **Admin → User Management** for the account or container, and add the service account's email (`...@....iam.gserviceaccount.com`). Give it the **Publish** container permission if it should publish versions, or a lower one if it shouldn't.

If Google Cloud refuses to create the key, your organization probably enforces the `iam.disableServiceAccountKeyCreation` policy, which is on by default for organizations created on or after May 3, 2024. Ask an administrator for an exception, or use a refresh token.

Instead of `GOOGLE_SERVICE_ACCOUNT_KEY`, you can set `GOOGLE_CLIENT_EMAIL` and `GOOGLE_PRIVATE_KEY` to the `client_email` and `private_key` values from the key file. For Google Workspace domain-wide delegation, set `GOOGLE_IMPERSONATED_USER` to the email of the user to act as.

### OAuth refresh token

The server acts as one specific Google account. Use it when you can't give a service account access to GTM.

1. In the [Google Cloud Console](https://console.cloud.google.com/), create or select a project, enable the **Tag Manager API** and configure the OAuth consent screen. While an External app is in **Testing**, add your Google account as a test user.
2. Create an OAuth client ID of type **Web application**, with `https://developers.google.com/oauthplayground` as an authorized redirect URI. Copy its client ID and secret.
3. Open the [OAuth Playground](https://developers.google.com/oauthplayground/). In the settings (gear icon), select **Use your own OAuth credentials** and enter the client ID and secret. Without this, Google revokes the refresh token after 24 hours.
4. Enter the Tag Manager scopes you need, select **Authorize APIs**, and sign in with the Google account that has GTM access. These are all the scopes the tools use:

   ```
   https://www.googleapis.com/auth/tagmanager.manage.accounts https://www.googleapis.com/auth/tagmanager.edit.containers https://www.googleapis.com/auth/tagmanager.delete.containers https://www.googleapis.com/auth/tagmanager.edit.containerversions https://www.googleapis.com/auth/tagmanager.manage.users https://www.googleapis.com/auth/tagmanager.publish https://www.googleapis.com/auth/tagmanager.readonly
   ```

5. Select **Exchange authorization code for tokens** and copy the refresh token.

```json
{
  "mcpServers": {
    "gtm-mcp-server": {
      "command": "npx",
      "args": ["-y", "google-tag-manager-mcp-server"],
      "env": {
        "GOOGLE_CLIENT_ID": "...",
        "GOOGLE_CLIENT_SECRET": "...",
        "GOOGLE_REFRESH_TOKEN": "..."
      }
    }
  }
}
```

The refresh token expires after 7 days while an External app is in **Testing**. Publish the app to avoid that.

### Access token

```json
{
  "mcpServers": {
    "gtm-mcp-server": {
      "command": "npx",
      "args": ["-y", "google-tag-manager-mcp-server"],
      "env": {
        "GOOGLE_ACCESS_TOKEN": "..."
      }
    }
  }
}
```

It expires within the hour and the server can't refresh it, so use it only for debugging.

### Scopes

With a service account, `GTM_SCOPES` overrides the requested scopes (space or comma separated). The default set covers everything the tools do, from reading containers to publishing versions. `GTM_SCOPES` has no effect on a refresh token or an access token, whose scopes were fixed when you authorized them.

## List caching

The CLI caches tag, trigger, and variable lists for 30 seconds by default. Set `GTM_SNAPSHOT_CACHE_ENABLED=false` in the MCP server's environment to disable caching. Changes made in the GTM UI can remain invisible until expiry; `fresh: true` forces a new list scan. Resource `get` calls always reach Google.

## Tools

Each GTM resource has a read tool and a write tool, each taking an `action` parameter. A `_read` tool (`get`, `list`, …) never changes anything; a `_write` tool (`create`, `update`, `remove`, …) does. Every tool declares MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), so an MCP client can approve the `_read` tools once and still ask before each change.

`gtm_account_read`, `gtm_account_write`, `gtm_container_read`, `gtm_container_write`, `gtm_workspace_read`, `gtm_workspace_write`, `gtm_tag_read`, `gtm_tag_write`, `gtm_trigger_read`, `gtm_trigger_write`, `gtm_variable_read`, `gtm_variable_write`, `gtm_built_in_variable_read`, `gtm_built_in_variable_write`, `gtm_folder_read`, `gtm_folder_write`, `gtm_client_read`, `gtm_client_write`, `gtm_template_read`, `gtm_template_write`, `gtm_transformation_read`, `gtm_transformation_write`, `gtm_zone_read`, `gtm_zone_write`, `gtm_environment_read`, `gtm_environment_write`, `gtm_version_read`, `gtm_version_write`, `gtm_version_header_read`, `gtm_gtag_config_read`, `gtm_gtag_config_write`, `gtag_destination_read`, `gtm_user_permission_read`, `gtm_user_permission_write`, plus `gtm_guide` (best-practice guidance) and `gtm_auth_status` (credential diagnostics).

### Migrating from 6.x

Version 7 split every tool that mixed reads with changes, and renamed the two read-only resource tools. The old names are gone; a call to one fails with `Tool <name> not found`.

| Old tool | Read tool | Write tool |
|---|---|---|
| `gtm_account` | `gtm_account_read`: get, list | `gtm_account_write`: update |
| `gtm_built_in_variable` | `gtm_built_in_variable_read`: list | `gtm_built_in_variable_write`: create, remove, revert |
| `gtm_client` | `gtm_client_read`: get, list | `gtm_client_write`: create, update, remove, revert |
| `gtm_container` | `gtm_container_read`: get, list, lookup, snippet | `gtm_container_write`: create, update, remove, combine, moveTagId |
| `gtm_environment` | `gtm_environment_read`: get, list | `gtm_environment_write`: create, update, remove, reauthorize |
| `gtm_folder` | `gtm_folder_read`: get, list, entities | `gtm_folder_write`: create, update, remove, revert, moveEntitiesToFolder |
| `gtm_gtag_config` | `gtm_gtag_config_read`: get, list | `gtm_gtag_config_write`: create, update, remove |
| `gtm_tag` | `gtm_tag_read`: get, list | `gtm_tag_write`: create, update, remove, revert |
| `gtm_template` | `gtm_template_read`: get, list | `gtm_template_write`: create, update, remove, revert, importFromGallery |
| `gtm_transformation` | `gtm_transformation_read`: get, list | `gtm_transformation_write`: create, update, remove, revert |
| `gtm_trigger` | `gtm_trigger_read`: get, list | `gtm_trigger_write`: create, update, remove, revert |
| `gtm_user_permission` | `gtm_user_permission_read`: get, list | `gtm_user_permission_write`: create, update, remove |
| `gtm_variable` | `gtm_variable_read`: get, list | `gtm_variable_write`: create, update, remove, revert |
| `gtm_version` | `gtm_version_read`: get, live | `gtm_version_write`: publish, remove, setLatest, undelete, update |
| `gtm_workspace` | `gtm_workspace_read`: get, list, getStatus, quickPreview | `gtm_workspace_write`: create, update, remove, createVersion, sync, resolveConflict, bulkUpdate |
| `gtm_zone` | `gtm_zone_read`: get, list | `gtm_zone_write`: create, update, remove, revert |
| `gtag_destination` | `gtag_destination_read` | — |
| `gtm_version_header` | `gtm_version_header_read`: list, latest | — |

**Re-create your tool permission rules.** An allow or deny rule on an old tool name no longer matches anything, so a tool you had blocked can fall under a broader allow rule without a prompt. For example, to keep publishing behind a prompt, deny or ask for `gtm_version_write`; to approve every read at once, allow the `_read` tools.

`gtm_auth_status`, `gtm_guide` and the hosted server's `gtm_remove_session` keep their names. Send the same arguments to the tool that now holds the action. Two exceptions: arguments that take a single ID, and both container IDs in `combineConfig`, now accept only letters, digits, `-` and `_`, and `accountId` is no longer required by `gtm_account_read` for 'list' or by `gtm_container_read` for 'lookup'. One result changed shape: `gtm_account_read` 'list' returns `data` and `pagination`, like the other paged lists, instead of `account`. Each call returns at most 50 accounts, so follow `pagination.nextPage` to get the rest.

The tools themselves live in [`google-tag-manager-mcp-core`](https://www.npmjs.com/package/google-tag-manager-mcp-core), which you can reuse to build a server with your own authentication.

## Troubleshooting

The server logs to stderr, which your MCP client shows in its server logs. On a successful start it prints the credential type it uses, for example `ready on stdio (auth: service_account)`.

If it exits immediately, the log says why:

| Message | Cause |
| --- | --- |
| `No Google credentials configured` | The client didn't pass any of the [credentials](#credentials) to the server. |
| `Service account key is not valid JSON` | `GOOGLE_SERVICE_ACCOUNT_KEY` holds a file path or a badly escaped key. See [step 2](#2-add-the-server-to-your-mcp-client). |
| `GOOGLE_REFRESH_TOKEN also requires ...` | `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is missing. |

If tools fail with 401/403 errors, run `gtm_auth_status`. It reports whether Google accepts the token, when it expires and which scopes are missing. If the token is fine, check the credential's permissions in GTM.

Some clients cap the combined server name + tool name at 60 characters; keep the server name short (`gtm-mcp-server`) so no tools get filtered out.

## License

Apache-2.0
