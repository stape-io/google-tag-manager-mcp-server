import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import {
  createErrorResponse,
  withGtmCacheTimeout,
  writeAnnotations,
} from "google-tag-manager-mcp-core";
import { TAG_MANAGER_REMOVE_MCP_SERVER_DATA } from "../constants/tools";
import { McpAgentPropsModel } from "../models/McpAgentModel";
import { isPastCutover, OLD_HOST } from "../utils/hostNotice";

export const removeMCPServerData = (
  server: McpServer,
  {
    props,
    oauth,
    oldHost = false,
    clearSnapshots,
  }: {
    props: McpAgentPropsModel;
    oauth: OAuthHelpers;
    /**
     * True on gtm-mcp.stape.ai. Both deployments use the same Google OAuth
     * client, and this deployment can't see the grants the user has on .io,
     * which a Google revoke could sign out too, so it never revokes at Google.
     * From the cutover its success text also stops sending users to sign in
     * again here.
     */
    oldHost?: boolean;
    clearSnapshots?: () => Promise<void>;
  },
): void => {
  server.registerTool(
    TAG_MANAGER_REMOVE_MCP_SERVER_DATA,
    {
      title: "Sign out of the GTM MCP server",
      // Signing out twice leaves the same state as once.
      annotations: writeAnnotations({ idempotent: true }),
      description:
        "Sign this MCP client out of the GTM MCP server. Signs out every place this client is used (for a Claude connector, all Claude apps on the account; for mcp-remote, every process on this machine using this server). Other MCP clients of the same Google account stay signed in. Only call this when the user explicitly asks to sign out or to reset this connection.",
    },
    async () => {
      const snapshotsCleared = withGtmCacheTimeout(async (): Promise<void> => {
        await clearSnapshots?.();
      }).catch(() => {
        console.warn("[gtm_remove_session] Snapshot cache clear failed");
      });
      try {
        // Only this client's grants: the user's other clients (Desktop,
        // Cursor, ...) have their own and must stay signed in.
        let cursor: string | undefined;
        do {
          const page = await oauth.listUserGrants(props.userId, { cursor });
          await Promise.all(
            page.items
              .filter((grant) => grant.clientId === props.clientId)
              .map((grant) => oauth.revokeGrant(grant.id, grant.userId)),
          );
          cursor = page.cursor;
        } while (cursor);

        // Google doesn't document whether revoking one token drops the whole
        // app authorization, which the other clients rely on. So only revoke
        // once none of them is left.
        // An empty page can still carry a cursor, so keep paging until a
        // grant turns up or the listing is exhausted.
        let othersRemain = false;
        cursor = undefined;
        do {
          const page = await oauth.listUserGrants(props.userId, {
            limit: 1,
            cursor,
          });
          othersRemain = page.items.length > 0;
          cursor = page.cursor;
        } while (!othersRemain && cursor);
        if (!oldHost && !othersRemain && props.refreshToken) {
          await fetch("https://oauth2.googleapis.com/revoke", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ token: props.refreshToken }),
          }).catch((error) => {
            // Already signed out on our side; Google drops unused tokens.
            console.warn("[gtm_remove_session] Google revoke failed", error);
          });
        }
      } catch (error) {
        return createErrorResponse(
          `Error removing client in the ${TAG_MANAGER_REMOVE_MCP_SERVER_DATA} tool for client ${props.clientId}`,
          error,
        );
      } finally {
        await snapshotsCleared;
      }

      if (oldHost && isPastCutover()) {
        return {
          content: [{ type: "text", text: `Signed out of ${OLD_HOST}.` }],
        };
      }

      return {
        content: [
          {
            type: "text",
            text: "Signed out of the GTM MCP server. The next GTM request asks the user to sign in with Google again (if nothing happens, restart or reconnect the MCP client). No local files need to be deleted.",
          },
        ],
      };
    },
  );
};
