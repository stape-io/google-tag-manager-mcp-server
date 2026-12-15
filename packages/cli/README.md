# google-tag-manager-mcp-server

A local MCP server for the Google Tag Manager API. It runs on your machine and authenticates with credentials you provide, so no data passes through anyone else's server.

If you would rather not manage credentials, use the hosted server instead — it handles Google OAuth for you, see the [repository README](../../README.md).

Testing an unreleased fix or contributing to this repo? Don't use `npx` here — see [Test your changes locally](../../README.md#test-your-changes-locally) in the repository README instead, it builds from source so your changes are actually included.

## Usage

Add it to your MCP client. Nothing to install first — `npx` fetches it on demand:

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

## Credentials

Set one of these in the server's environment.

### Service account (recommended)

1. In the [Google Cloud Console](https://console.cloud.google.com/), create a service account and enable the **Tag Manager API** for its project.
2. Create a JSON key for it.
3. In GTM, add the service account's email (`...@....iam.gserviceaccount.com`) as a user on each account or container it should manage.

See it plugged into an MCP client config in [Usage](#usage) above. The key can also be split into `GOOGLE_CLIENT_EMAIL` + `GOOGLE_PRIVATE_KEY`. For Google Workspace domain-wide delegation, add `GOOGLE_IMPERSONATED_USER`.

### OAuth refresh token

Acts as one specific Google account — useful when GTM access cannot be shared with a service account.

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

Expires within the hour and is not refreshed — debugging only.

Optionally, `GTM_SCOPES` overrides the requested scopes (space or comma separated). The default set covers everything the tools do, from reading containers to publishing versions.

## List caching

The CLI caches tag, trigger, and variable lists for 30 seconds by default. Set `GTM_SNAPSHOT_CACHE_ENABLED=false` in the MCP server's environment to disable caching. Changes made in the GTM UI can remain invisible until expiry; `fresh: true` forces a new list scan. Resource `get` calls always reach Google.

## Tools

One tool per GTM resource, each taking an `action` parameter (`list`, `get`, `create`, `update`, `remove`, …):

`gtm_account_read`, `gtm_account_write`, `gtm_container_read`, `gtm_container_write`, `gtm_workspace_read`, `gtm_workspace_write`, `gtm_tag_read`, `gtm_tag_write`, `gtm_trigger_read`, `gtm_trigger_write`, `gtm_variable_read`, `gtm_variable_write`, `gtm_built_in_variable_read`, `gtm_built_in_variable_write`, `gtm_folder_read`, `gtm_folder_write`, `gtm_client_read`, `gtm_client_write`, `gtm_template_read`, `gtm_template_write`, `gtm_transformation_read`, `gtm_transformation_write`, `gtm_zone_read`, `gtm_zone_write`, `gtm_environment_read`, `gtm_environment_write`, `gtm_version_read`, `gtm_version_write`, `gtm_version_header_read`, `gtm_gtag_config_read`, `gtm_gtag_config_write`, `gtag_destination_read`, `gtm_user_permission_read`, `gtm_user_permission_write`, plus `gtm_guide` (best-practice guidance) and `gtm_auth_status` (credential diagnostics).

The tools themselves live in [`google-tag-manager-mcp-core`](https://www.npmjs.com/package/google-tag-manager-mcp-core), which you can reuse to build a server with your own authentication.

## Troubleshooting

The server logs to stderr — your MCP client shows it in its server logs. If it exits immediately, the message says which environment variable is missing. If tools fail with 401/403 errors, run `gtm_auth_status`: it reports whether the token is accepted, when it expires and which scopes are missing.

Some clients cap the combined server name + tool name at 60 characters; keep the server name short (`gtm-mcp-server`) so no tools get filtered out.

## License

Apache-2.0
