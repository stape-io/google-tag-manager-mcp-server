---
"google-tag-manager-mcp-core": patch
"google-tag-manager-mcp-server": patch
---

Time out Google OAuth token requests after 10 seconds, so a stalled token endpoint fails the tool call instead of leaving it and every later call waiting on the same refresh.
