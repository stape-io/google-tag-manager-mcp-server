import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";

/**
 * GTM IDs (numeric IDs, "new_1" temporary IDs, "GTM-…"/"AW-…" public IDs) use
 * only these characters. googleapis expands paths with `{+path}`, which keeps
 * '/', ':', '#' and '..' as they are, so any other character would let an ID
 * rewrite the request URL: a read tool's POST (quickPreview, entities) could
 * become a publish.
 */
const GTM_ID = /^[A-Za-z0-9_-]+$/;

const isIdKey = (key: string): boolean => key.endsWith("Id");

function unsafeIdIn(
  values: Record<string, unknown>,
  prefix = "",
): string | undefined {
  for (const [key, value] of Object.entries(values)) {
    if (!isIdKey(key)) continue;
    const ids = Array.isArray(value) ? value : [value];
    if (ids.some((id) => typeof id === "string" && !GTM_ID.test(id)))
      return prefix + key;
  }
  return undefined;
}

/**
 * The first argument that would put an unsafe ID into a request path: a
 * top-level `…Id`, or one inside an action config such as `combineConfig`.
 * Resource bodies (`createOrUpdateConfig`, `changes`, `entity`) go into the
 * request body, not the URL, so they are not checked.
 */
export function findUnsafeGtmId(args: unknown): string | undefined {
  if (args === null || typeof args !== "object") return undefined;
  const values = args as Record<string, unknown>;
  const topLevel = unsafeIdIn(values);
  if (topLevel) return topLevel;
  for (const [key, value] of Object.entries(values)) {
    if (
      key.endsWith("Config") &&
      key !== "createOrUpdateConfig" &&
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      const nested = unsafeIdIn(value as Record<string, unknown>, `${key}.`);
      if (nested) return nested;
    }
  }
  return undefined;
}

type ToolHandler = (...args: unknown[]) => Promise<CallToolResult>;

/**
 * Registers every tool through a guard that refuses unsafe IDs before the
 * handler runs. A Proxy, not a prototype child, so everything else called
 * through it keeps acting on `server` itself.
 */
export function withGtmIdGuard(server: McpServer): McpServer {
  const registerTool = server.registerTool.bind(server) as (
    ...args: unknown[]
  ) => unknown;

  const guarded = (
    name: string,
    config: { inputSchema?: unknown },
    handler: ToolHandler,
  ): unknown =>
    // Without an inputSchema the SDK passes only `extra`, never arguments.
    registerTool(
      name,
      config,
      config.inputSchema === undefined
        ? handler
        : async (...callArgs: unknown[]): Promise<CallToolResult> => {
            const key = findUnsafeGtmId(callArgs[0]);
            if (key) {
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: `Invalid ${key}: a GTM ID may contain only letters, digits, '-' and '_'.`,
                  },
                ],
              };
            }
            return handler(...callArgs);
          },
    );

  return new Proxy(server, {
    get: (target, prop, receiver) =>
      prop === "registerTool" ? guarded : Reflect.get(target, prop, receiver),
  });
}
