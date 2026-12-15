import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { UserPermissionSchema } from "../schemas/UserPermissionSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$Account = tagmanager_v2.Schema$Account;
import Schema$UserPermission = tagmanager_v2.Schema$UserPermission;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["get", "list"] as const;
const WRITE_ACTIONS = ["create", "update", "remove"] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe(
      "The unique ID of the GTM Account containing the user permission.",
    ),
  userPermissionId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the user permission. Required for 'get', 'update', and 'remove' actions.",
    ),
  createOrUpdateConfig: UserPermissionSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM user permission resource. 'update' replaces the entire user permission — any field omitted here is deleted. Always read it with gtm_user_permission_read first and send back the complete object with your modifications applied.",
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

type UserPermissionArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const userPermissionActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runUserPermissionAction(
    tool: "gtm_user_permission_read" | "gtm_user_permission_write",
    {
      action,
      accountId,
      userPermissionId,
      createOrUpdateConfig,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: UserPermissionArgs,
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

          const response = await tagmanager.accounts.user_permissions.create({
            parent: `accounts/${accountId}`,
            requestBody: createOrUpdateConfig as Schema$UserPermission,
          });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "get": {
          if (!userPermissionId) {
            throw new Error(
              `userPermissionId is required for ${action} action`,
            );
          }

          const response = await tagmanager.accounts.user_permissions.get({
            path: `accounts/${accountId}/user_permissions/${userPermissionId}`,
          });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "list": {
          let all: Schema$Account[] = [];
          let currentPageToken = "";

          do {
            const response = await tagmanager.accounts.user_permissions.list({
              parent: `accounts/${accountId}`,
              pageToken: currentPageToken,
            });

            if (response.data.userPermission) {
              all = all.concat(response.data.userPermission);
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
          if (!userPermissionId) {
            throw new Error(
              `userPermissionId is required for ${action} action`,
            );
          }

          if (!createOrUpdateConfig) {
            throw new Error(
              `createOrUpdateConfig is required for ${action} action`,
            );
          }

          const response = await tagmanager.accounts.user_permissions.update({
            path: `accounts/${accountId}/user_permissions/${userPermissionId}`,
            requestBody: createOrUpdateConfig as Schema$UserPermission,
          });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "remove": {
          if (!userPermissionId) {
            throw new Error(
              `userPermissionId is required for ${action} action`,
            );
          }

          await tagmanager.accounts.user_permissions.delete({
            path: `accounts/${accountId}/user_permissions/${userPermissionId}`,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `User permission ${userPermissionId} was successfully deleted`,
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
        `Error performing ${action} on user permission`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_user_permission_read",
    {
      title: "Read GTM user permissions",
      description: `Reads GTM user permissions (get, list). Never changes anything. The 'list' action returns up to ${ITEMS_PER_PAGE} items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM user permission read to perform. Must be one of: 'get', 'list'.",
          ),
        accountId: fields.accountId,
        userPermissionId: fields.userPermissionId.describe(
          "The unique ID of the user permission. Required for 'get'.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) =>
      runUserPermissionAction("gtm_user_permission_read", args, extra),
  );

  server.registerTool(
    "gtm_user_permission_write",
    {
      title: "Edit GTM user permissions",
      description:
        "Changes GTM user permissions (create, update, remove). Use gtm_user_permission_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM user permission change to make. Must be one of: 'create', 'update', 'remove'.",
          ),
        accountId: fields.accountId,
        userPermissionId: fields.userPermissionId.describe(
          "The unique ID of the user permission. Required for 'update' and 'remove' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) =>
      runUserPermissionAction("gtm_user_permission_write", args, extra),
  );
};
