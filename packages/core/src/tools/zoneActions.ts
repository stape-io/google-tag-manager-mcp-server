import { McpServer, CallToolResult } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { ZoneSchema } from "../schemas/ZoneSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$Zone = tagmanager_v2.Schema$Zone;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const PayloadSchema = ZoneSchema.omit({
  accountId: true,
  containerId: true,
  workspaceId: true,
  zoneId: true,
  fingerprint: true,
});

const ITEMS_PER_PAGE = 20;

const READ_ACTIONS = ["get", "list"] as const;
const WRITE_ACTIONS = ["create", "update", "remove", "revert"] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe("The unique ID of the GTM Account containing the zone."),
  containerId: z
    .string()
    .describe("The unique ID of the GTM Container containing the zone."),
  workspaceId: z
    .string()
    .describe("The unique ID of the GTM Workspace containing the zone."),
  zoneId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the GTM Zone. Required for all actions except 'create' and 'list'.",
    ),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM zone resource, except IDs. 'update' replaces the entire zone — any field omitted here is deleted. Always read it with gtm_zone_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "Fingerprint for optimistic concurrency control. Required for 'update' and 'revert' actions.",
    ),
  page: z
    .number()
    .min(1)
    .default(1)
    .describe(
      `Page number for pagination (starts from 1). Each page contains up to itemsPerPage items.`,
    ),
  itemsPerPage: z
    .number()
    .min(1)
    .max(ITEMS_PER_PAGE)
    .default(ITEMS_PER_PAGE)
    .describe(
      `Number of items to return per page (1-${ITEMS_PER_PAGE}). Default: ${ITEMS_PER_PAGE}. Use lower values if experiencing response issues.`,
    ),
});

type ZoneArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const zoneActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runZoneAction(
    tool: "gtm_zone_read" | "gtm_zone_write",
    {
      action,
      accountId,
      containerId,
      workspaceId,
      zoneId,
      createOrUpdateConfig,
      fingerprint,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: ZoneArgs,
    extra: Parameters<typeof getGtmRequestSignal>[0],
  ): Promise<CallToolResult> {
    log(
      `Running tool: ${tool} for action '${action}' on account ${accountId}, container ${containerId}, workspace ${workspaceId}${
        zoneId ? `, zone ${zoneId}` : ""
      }`,
    );

    const invocation = runtime.startCall(
      auth,
      tool,
      action,
      getGtmRequestSignal(extra),
    );
    try {
      const tagmanager = await getTagManagerClient(auth, invocation);

      switch (action) {
        case "create": {
          if (!createOrUpdateConfig) {
            throw new Error(
              `createOrUpdateConfig is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.workspaces.zones.create({
              parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
              requestBody: createOrUpdateConfig as Schema$Zone,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "get": {
          if (!zoneId) {
            throw new Error(`zoneId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.zones.get({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/zones/${zoneId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "list": {
          let all: Schema$Zone[] = [];
          let currentPageToken = "";

          do {
            const response =
              await tagmanager.accounts.containers.workspaces.zones.list({
                parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                pageToken: currentPageToken,
              });

            if (response.data.zone) {
              all = all.concat(response.data.zone);
            }

            currentPageToken = response.data.nextPageToken || "";
          } while (currentPageToken);

          const paginatedResult = paginateArray(all, page, itemsPerPage);

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(paginatedResult, null, 2),
              },
            ],
          };
        }

        case "update": {
          if (!zoneId) {
            throw new Error(`zoneId is required for ${action} action`);
          }

          if (!createOrUpdateConfig) {
            throw new Error(
              `createOrUpdateConfig is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.workspaces.zones.update({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/zones/${zoneId}`,
              fingerprint,
              requestBody: createOrUpdateConfig as Schema$Zone,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "remove": {
          if (!zoneId) {
            throw new Error(`zoneId is required for ${action} action`);
          }

          await tagmanager.accounts.containers.workspaces.zones.delete({
            path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/zones/${zoneId}`,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Zone ${zoneId} removed successfully from workspace ${workspaceId} for container ${containerId} in account ${accountId}`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        case "revert": {
          if (!zoneId) {
            throw new Error(`zoneId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.zones.revert({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/zones/${zoneId}`,
              fingerprint,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        default:
          throw new Error(`Unknown action: ${action}`);
      }
    } catch (error) {
      return createErrorResponse(
        `Error performing ${action} action on zone${
          zoneId ? ` ${zoneId}` : ""
        } in workspace ${workspaceId} for container ${containerId} in account ${accountId}`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_zone_read",
    {
      title: "Read GTM zones",
      description: `Reads GTM zones (get, list). Never changes anything. The 'list' action returns up to ${ITEMS_PER_PAGE} items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM zone read to perform. Must be one of: 'get', 'list'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        zoneId: fields.zoneId.describe(
          "The unique ID of the GTM Zone. Required for 'get'.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runZoneAction("gtm_zone_read", args, extra),
  );

  server.registerTool(
    "gtm_zone_write",
    {
      title: "Edit GTM zones",
      description:
        "Changes GTM zones (create, update, remove, revert). Use gtm_zone_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM zone change to make. Must be one of: 'create', 'update', 'remove', 'revert'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        zoneId: fields.zoneId.describe(
          "The unique ID of the GTM Zone. Required for 'update', 'remove', and 'revert' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) => runZoneAction("gtm_zone_write", args, extra),
  );
};
