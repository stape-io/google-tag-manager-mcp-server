import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { FolderSchema } from "../schemas/FolderSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$Folder = tagmanager_v2.Schema$Folder;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const PayloadSchema = FolderSchema.omit({
  accountId: true,
  containerId: true,
  workspaceId: true,
  folderId: true,
  fingerprint: true,
});

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["get", "list", "entities"] as const;
const WRITE_ACTIONS = [
  "create",
  "update",
  "remove",
  "revert",
  "moveEntitiesToFolder",
] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe("The unique ID of the GTM Account containing the folder."),
  containerId: z
    .string()
    .describe("The unique ID of the GTM Container containing the folder."),
  workspaceId: z
    .string()
    .describe("The unique ID of the GTM Workspace containing the folder."),
  folderId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the GTM Folder. Required for 'get', 'update', 'remove', 'revert', 'entities', and 'moveEntitiesToFolder' actions.",
    ),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM Folder resource, except IDs. 'update' replaces the entire folder — any field omitted here is deleted. Always read it with gtm_folder_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "The fingerprint for optimistic concurrency control. Required for 'update' and 'revert' actions.",
    ),
  tagId: z
    .array(z.string())
    .optional()
    .describe(
      "The tags to be moved to the folder. Required for 'moveEntitiesToFolder' action.",
    ),
  triggerId: z
    .array(z.string())
    .optional()
    .describe(
      "The triggers to be moved to the folder. Required for 'moveEntitiesToFolder' action.",
    ),
  variableId: z
    .array(z.string())
    .optional()
    .describe(
      "The variables to be moved to the folder. Required for 'moveEntitiesToFolder' action.",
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

type FolderArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const folderActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runFolderAction(
    tool: "gtm_folder_read" | "gtm_folder_write",
    {
      action,
      accountId,
      containerId,
      workspaceId,
      folderId,
      createOrUpdateConfig,
      fingerprint,
      tagId,
      triggerId,
      variableId,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: FolderArgs,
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
            throw new Error(
              `createOrUpdateConfig is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.workspaces.folders.create({
              parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
              requestBody: createOrUpdateConfig as Schema$Folder,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "get": {
          if (!folderId) {
            throw new Error(`folderId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.folders.get({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/folders/${folderId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "list": {
          let all: Schema$Folder[] = [];
          let currentPageToken = "";

          do {
            const response =
              await tagmanager.accounts.containers.workspaces.folders.list({
                parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                pageToken: currentPageToken,
              });

            if (response.data.folder) {
              all = all.concat(response.data.folder);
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
          if (!folderId) {
            throw new Error(`folderId is required for ${action} action`);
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
            await tagmanager.accounts.containers.workspaces.folders.update({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/folders/${folderId}`,
              fingerprint,
              requestBody: createOrUpdateConfig as Schema$Folder,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "remove": {
          if (!folderId) {
            throw new Error(`folderId is required for ${action} action`);
          }

          await tagmanager.accounts.containers.workspaces.folders.delete({
            path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/folders/${folderId}`,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Folder ${folderId} was successfully deleted`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        case "revert": {
          if (!folderId) {
            throw new Error(`folderId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.folders.revert({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/folders/${folderId}`,
              fingerprint,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "entities": {
          if (!folderId) {
            throw new Error(`folderId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.folders.entities({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/folders/${folderId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "moveEntitiesToFolder": {
          if (!folderId) {
            throw new Error(`folderId is required for ${action} action`);
          }

          if (!tagId && !triggerId && !variableId) {
            throw new Error(
              `At least one of tagId, triggerId, or variableId is required for ${action} action`,
            );
          }

          await tagmanager.accounts.containers.workspaces.folders.move_entities_to_folder(
            {
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/folders/${folderId}`,
              tagId,
              triggerId,
              variableId,
            },
          );

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Entities moved to folder ${folderId} in workspace ${workspaceId} for container ${containerId} in account ${accountId}`,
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
      return createErrorResponse(`Error performing ${action} on folder`, error);
    }
  }

  server.registerTool(
    "gtm_folder_read",
    {
      title: "Read GTM folders",
      description: `Reads GTM folders (get, list, entities). Never changes anything. The 'list' action returns up to ${ITEMS_PER_PAGE} items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM folder read to perform. Must be one of: 'get', 'list', 'entities'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        folderId: fields.folderId.describe(
          "The unique ID of the GTM Folder. Required for 'get' and 'entities' actions.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runFolderAction("gtm_folder_read", args, extra),
  );

  server.registerTool(
    "gtm_folder_write",
    {
      title: "Edit GTM folders",
      description:
        "Changes GTM folders (create, update, remove, revert, moveEntitiesToFolder). Use gtm_folder_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM folder change to make. Must be one of: 'create', 'update', 'remove', 'revert', 'moveEntitiesToFolder'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        folderId: fields.folderId.describe(
          "The unique ID of the GTM Folder. Required for 'update', 'remove', 'revert', and 'moveEntitiesToFolder' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
        tagId: fields.tagId,
        triggerId: fields.triggerId,
        variableId: fields.variableId,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) => runFolderAction("gtm_folder_write", args, extra),
  );
};
