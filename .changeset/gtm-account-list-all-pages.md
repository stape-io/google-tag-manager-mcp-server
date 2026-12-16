---
"google-tag-manager-mcp-core": minor
"google-tag-manager-mcp-server": minor
---

List every GTM account, 50 at a time: 'list' on `gtm_account_read` stopped after Google's first page of results. It now reads all of them and takes `page` and `itemsPerPage`, like the other paged lists. The result changed from `{ account: [...] }` to `{ data: [...], pagination: {...} }`.
