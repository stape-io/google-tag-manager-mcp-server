import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { GtagConfigSchema } from "../schemas/GtagConfigSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$GtagConfig = tagmanager_v2.Schema$GtagConfig;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const PayloadSchema = GtagConfigSchema.omit({
  accountId: true,
  containerId: true,
  workspaceId: true,
  gtagConfigId: true,
  fingerprint: true,
});

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["get", "list"] as const;
const WRITE_ACTIONS = ["create", "update", "remove"] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe(
      "The unique ID of the GTM Account containing the Google tag config.",
    ),
  containerId: z
    .string()
    .describe(
      "The unique ID of the GTM Container containing the Google tag config.",
    ),
  workspaceId: z
    .string()
    .describe(
      "The unique ID of the GTM Workspace containing the Google tag config.",
    ),
  gtagConfigId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the Google tag config. Required for 'get', 'update', and 'remove' actions.",
    ),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the Google tag config resource, except IDs. 'update' replaces the entire Google tag config — any field omitted here is deleted. Always read it with gtm_gtag_config_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "The fingerprint for optimistic concurrency control. Required for 'update' action.",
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

type GtagConfigArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const gtagConfigActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runGtagConfigAction(
    tool: "gtm_gtag_config_read" | "gtm_gtag_config_write",
    {
      action,
      accountId,
      containerId,
      workspaceId,
      gtagConfigId,
      createOrUpdateConfig,
      fingerprint,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: GtagConfigArgs,
    extra: Parameters<typeof getGtmRequestSignal>[0],
  ): Promise<CallToolResult> {
    log(`Running tool: ${tool} with action ${action}`);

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
            throw new Error(`config is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.gtag_config.create({
              parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
              requestBody: createOrUpdateConfig as Schema$GtagConfig,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "get": {
          if (!gtagConfigId) {
            throw new Error(`gtagConfigId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.gtag_config.get({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/gtag_config/${gtagConfigId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "list": {
          let all: Schema$GtagConfig[] = [];
          let currentPageToken = "";

          do {
            const response =
              await tagmanager.accounts.containers.workspaces.gtag_config.list({
                parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                pageToken: currentPageToken,
              });

            if (response.data.gtagConfig) {
              all = all.concat(response.data.gtagConfig);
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
          if (!gtagConfigId) {
            throw new Error(`gtagConfigId is required for ${action} action`);
          }

          if (!createOrUpdateConfig) {
            throw new Error(`config is required for ${action} action`);
          }

          if (!fingerprint) {
            throw new Error(`fingerprint is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.gtag_config.update({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/gtag_config/${gtagConfigId}`,
              fingerprint,
              requestBody: createOrUpdateConfig as Schema$GtagConfig,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "remove": {
          if (!gtagConfigId) {
            throw new Error(`gtagConfigId is required for ${action} action`);
          }

          await tagmanager.accounts.containers.workspaces.gtag_config.delete({
            path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/gtag_config/${gtagConfigId}`,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Google tag config ${gtagConfigId} was successfully deleted`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        default:
          throw new Error(`Unknown action: ${action}`);
      }
    } catch (error) {
      return createErrorResponse(
        `Error performing ${action} on Google tag config`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_gtag_config_read",
    {
      title: "Read GTM Google tag configs",
      description: `Reads GTM Google tag configs (get, list). Never changes anything. The 'list' action returns up to itemsPerPage items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM Google tag config read to perform. Must be one of: 'get', 'list'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        gtagConfigId: fields.gtagConfigId.describe(
          "The unique ID of the Google tag config. Required for 'get'.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runGtagConfigAction("gtm_gtag_config_read", args, extra),
  );

  server.registerTool(
    "gtm_gtag_config_write",
    {
      title: "Edit GTM Google tag configs",
      description:
        "Changes GTM Google tag configs (create, update, remove). Use gtm_gtag_config_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM Google tag config change to make. Must be one of: 'create', 'update', 'remove'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        gtagConfigId: fields.gtagConfigId.describe(
          "The unique ID of the Google tag config. Required for 'update' and 'remove' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) => runGtagConfigAction("gtm_gtag_config_write", args, extra),
  );
};
