---
"google-tag-manager-mcp-core": major
"google-tag-manager-mcp-server": major
---

'list' on `gtm_account_read` stopped after Google's first page of results. It now reads every page and returns the accounts 50 at a time, with `page` and `itemsPerPage` like the other paged lists. The result changed from `{ account: [...] }` to `{ data: [...], pagination: {...} }`.
