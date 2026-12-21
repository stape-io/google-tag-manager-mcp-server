import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { McpServer } from "@modelcontextprotocol/server";
import {
  type GtmAuthProvider,
  registerGtmTools,
  REMOVED_TOOLS,
} from "google-tag-manager-mcp-core";
import { createHostedGtmRuntime } from "../createHostedGtmRuntime";
import { McpAgentPropsModel } from "../models/McpAgentModel";
import {
  hostNoticeInstructions,
  showsHostNotice,
  withHostNotice,
} from "../utils/hostNotice";
import { removeMCPServerData } from "./removeMCPServerData";

/**
 * Constructor options for the `McpServer` of either route (`/mcp` and `/sse`):
 * the old host's server carries the notice in its `instructions`.
 */
export function hostNoticeServerOptions(
  env: Env,
): { instructions: string } | undefined {
  return showsHostNotice(env)
    ? { instructions: hostNoticeInstructions() }
    : undefined;
}

/**
 * Registers everything the worker serves, the same way for `/mcp` and `/sse`,
 * so the old-host behavior (notice wrapper, no Google revoke on sign-out)
 * can't be set up on one route and missed on the other.
 */
export function registerWorkerTools(
  server: McpServer,
  env: Env,
  {
    auth,
    props,
    oauth,
  }: {
    auth: GtmAuthProvider;
    props: McpAgentPropsModel;
    oauth: OAuthHelpers;
  },
): void {
  const oldHost = showsHostNotice(env);
  const target = oldHost ? withHostNotice(server) : server;

  const runtime = createHostedGtmRuntime(env, props);
  registerGtmTools(target, { auth, runtime });
  if (oldHost) registerRemovedToolNames(target);
  removeMCPServerData(target, {
    props,
    oauth,
    oldHost,
    clearSnapshots: (): Promise<void> => runtime.clear(),
  });
}

/**
 * The old host is shut down, and a client with a tool list cached from before
 * 7.0 calls the old names. An unknown name fails at the protocol level, which
 * some clients show as an unreachable server, so the moved notice would never
 * reach the user. Registered through the host notice wrapper, these answer
 * with the moved notice after the cutover, and name the replacements before it.
 */
function registerRemovedToolNames(server: McpServer): void {
  for (const [name, replacements] of Object.entries(REMOVED_TOOLS)) {
    const text = `${name} was replaced by ${replacements.join(" and ")}. Call that tool instead.`;
    server.registerTool(name, { description: text }, async () => ({
      content: [{ type: "text", text }],
    }));
  }
}
