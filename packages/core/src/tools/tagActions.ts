import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { TagSchema } from "../schemas/TagSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$Tag = tagmanager_v2.Schema$Tag;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const PayloadSchema = TagSchema.omit({
  accountId: true,
  containerId: true,
  workspaceId: true,
  tagId: true,
  fingerprint: true,
});

const ITEMS_PER_PAGE = 20;

const READ_ACTIONS = ["get", "list"] as const;
const WRITE_ACTIONS = ["create", "update", "remove", "revert"] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe("The unique ID of the GTM Account containing the tag."),
  containerId: z
    .string()
    .describe("The unique ID of the GTM Container containing the tag."),
  workspaceId: z
    .string()
    .describe("The unique ID of the GTM Workspace containing the tag."),
  tagId: z.string().optional(),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM tag resource, except IDs. 'update' replaces the entire tag — any field omitted here is deleted. Always read the tag with gtm_tag_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "The fingerprint for optimistic concurrency control. Required for 'update' and 'revert' actions.",
    ),
  fresh: z
    .boolean()
    .default(false)
    .describe("Bypass the cached list snapshot. Applies only to list."),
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

type TagArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const tagActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runTagAction(
    tool: "gtm_tag_read" | "gtm_tag_write",
    {
      action,
      accountId,
      containerId,
      workspaceId,
      tagId,
      createOrUpdateConfig,
      fingerprint,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
      fresh = false,
    }: TagArgs,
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
      if (action === "list") {
        const result = await invocation.listPage(
          `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/tags`,
          fresh,
          page,
          itemsPerPage,
        );
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }
      const tagmanager = await getTagManagerClient(auth, invocation);

      switch (action) {
        case "create": {
          if (!createOrUpdateConfig) {
            throw new Error(
              `createOrUpdateConfig is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.workspaces.tags.create({
              parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
              requestBody: createOrUpdateConfig as Schema$Tag,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "get": {
          if (!tagId) {
            throw new Error(`tagId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.tags.get({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/tags/${tagId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "update": {
          if (!tagId) {
            throw new Error(`tagId is required for ${action} action`);
          }

          if (!createOrUpdateConfig) {
            throw new Error(
              `createOrUpdateConfig is required for ${action} action`,
            );
          }

          if (!fingerprint) {
            throw new Error(`fingerprint is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.tags.update({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/tags/${tagId}`,
              fingerprint,
              requestBody: createOrUpdateConfig as Schema$Tag,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "remove": {
          if (!tagId) {
            throw new Error(`tagId is required for ${action} action`);
          }

          await tagmanager.accounts.containers.workspaces.tags.delete({
            path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/tags/${tagId}`,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Tag ${tagId} was successfully deleted`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        case "revert": {
          if (!tagId) {
            throw new Error(`tagId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.tags.revert({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/tags/${tagId}`,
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
        `Error performing ${action} on GTM tag`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_tag_read",
    {
      title: "Read GTM tags",
      description: `Reads GTM tags (get, list). Never changes anything. The 'list' action returns up to ${ITEMS_PER_PAGE} items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM tag read to perform. Must be one of: 'get', 'list'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        tagId: fields.tagId.describe(
          "The unique ID of the GTM tag. Required for 'get'.",
        ),
        fresh: fields.fresh,
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runTagAction("gtm_tag_read", args, extra),
  );

  server.registerTool(
    "gtm_tag_write",
    {
      title: "Edit GTM tags",
      description:
        "Changes GTM tags (create, update, remove, revert). Use gtm_tag_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM tag change to make. Must be one of: 'create', 'update', 'remove', 'revert'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        tagId: fields.tagId.describe(
          "The unique ID of the GTM tag. Required for 'update', 'remove', and 'revert' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) => runTagAction("gtm_tag_write", args, extra),
  );
};
