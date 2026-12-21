import type {
  DiscoverResult,
  InitializeResult,
  ListToolsResult,
  Tool,
} from "@modelcontextprotocol/server";
import { createMcpApiHandler } from "../mcpHandler";

/** Drives the real `/mcp` handler over real `Request`/`Response` objects. */

export const MODERN_PROTOCOL_VERSION = "2026-07-28";

export const MODERN_META = {
  "io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientInfo": { name: "worker-test", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

export const PROPS = {
  userId: "user-1",
  name: "Test User",
  email: "test@example.com",
  accessToken: "test-access-token",
  // Unix seconds, as createStaticTokenAuth compares them.
  expiresAt: Math.floor(Date.now() / 1000) + 3_600,
  clientId: "client-1",
};

export const ENV = { WORKER_HOST: "https://gtm-mcp.example" } as unknown as Env;

function executionContext(props?: Record<string, unknown>): ExecutionContext {
  return {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props,
  } as unknown as ExecutionContext;
}

export async function post(
  body: {
    method: string;
    params?: Record<string, unknown>;
    [key: string]: unknown;
  },
  // `null` means "no props on the ExecutionContext"; `undefined` would silently
  // fall back to the default.
  props: Record<string, unknown> | null = PROPS,
): Promise<{
  status: number;
  json: {
    error?: unknown;
    result?: Partial<DiscoverResult & InitializeResult & ListToolsResult>;
  };
}> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };

  // The modern era requires the method to be restated in a header, so a proxy
  // can route without parsing the body. Legacy frames must NOT carry it.
  if (body.params?._meta) {
    headers["mcp-method"] = body.method;
  }

  const fetchHandler = createMcpApiHandler(ENV).fetch;
  const request = new Request("https://gtm-mcp.example/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }) as unknown as Parameters<typeof fetchHandler>[0];

  const response = await fetchHandler(
    request,
    ENV,
    executionContext(props ?? undefined),
  );

  const text = await response.text();

  // The modern path answers single exchanges as SSE unless told otherwise.
  const payload = text.startsWith("event:")
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("")
    : text;

  return {
    status: response.status,
    json: payload ? JSON.parse(payload) : undefined,
  };
}

/** `tools/list` from the real `/mcp` route, in the 2026-07-28 era. */
export async function listMcpTools(): Promise<Tool[]> {
  const { json } = await post({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: { _meta: MODERN_META },
  });
  return (json.result?.tools ?? []) as Tool[];
}
