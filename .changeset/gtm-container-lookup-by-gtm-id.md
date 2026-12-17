---
"google-tag-manager-mcp-core": minor
"google-tag-manager-mcp-server": minor
---

Find a container by its GTM ID: `gtm_container_read` 'lookup' now accepts `tagId` (e.g. `GTM-ABC123`) as an alternative to `destinationId`, and returns the container with its numeric account and container IDs. `accountId` is now optional on `gtm_container_read`, because 'lookup' doesn't use it; 'get', 'list' and 'snippet' still need it.
