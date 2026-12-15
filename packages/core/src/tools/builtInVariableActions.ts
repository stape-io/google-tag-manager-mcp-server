import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$BuiltInVariable = tagmanager_v2.Schema$BuiltInVariable;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["list"] as const;
const WRITE_ACTIONS = ["create", "remove", "revert"] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe(
      "The unique ID of the GTM Account containing the built-in variable.",
    ),
  containerId: z
    .string()
    .describe(
      "The unique ID of the GTM Container containing the built-in variable.",
    ),
  workspaceId: z
    .string()
    .describe(
      "The unique ID of the GTM Workspace containing the built-in variable.",
    ),
  type: z
    .string()
    .optional()
    .describe(
      "The built-in variable type. Required for 'revert' and 'remove' actions.",
    ),
  types: z
    .array(z.string())
    .optional()
    .describe("Array of built-in variable types. Optional for 'list' action."),
  pageToken: z
    .string()
    .optional()
    .describe("A token for pagination. Optional for 'list' action."),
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

type BuiltInVariableArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const builtInVariableActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runBuiltInVariableAction(
    tool: "gtm_built_in_variable_read" | "gtm_built_in_variable_write",
    {
      action,
      accountId,
      containerId,
      workspaceId,
      types,
      type,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: BuiltInVariableArgs,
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
          if (!types) {
            throw new Error(`types is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.built_in_variables.create(
              {
                parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                type: types,
              },
            );

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "list": {
          let all: Schema$BuiltInVariable[] = [];
          let currentPageToken = "";

          do {
            const response =
              await tagmanager.accounts.containers.workspaces.built_in_variables.list(
                {
                  parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                  pageToken: currentPageToken,
                },
              );

            if (response.data.builtInVariable) {
              all = all.concat(response.data.builtInVariable);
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
        case "remove": {
          if (!types) {
            throw new Error(`types is required for ${action} action`);
          }

          await tagmanager.accounts.containers.workspaces.built_in_variables.delete(
            {
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/built_in_variables`,
              type: types,
            },
          );

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Built-in variables deleted in workspace ${workspaceId} for container ${containerId} in account ${accountId}`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        case "revert": {
          if (!type) {
            throw new Error(`type is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.built_in_variables.revert(
              {
                path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/built_in_variables`,
                type,
              },
            );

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
        `Error performing ${action} on built-in variable`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_built_in_variable_read",
    {
      title: "Read GTM built-in variables",
      description: `Reads GTM built-in variables (list). Never changes anything. The 'list' action returns up to itemsPerPage items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM built-in variable read to perform. Must be one of: 'list'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        pageToken: fields.pageToken.describe(
          "A token for pagination. Optional.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) =>
      runBuiltInVariableAction("gtm_built_in_variable_read", args, extra),
  );

  server.registerTool(
    "gtm_built_in_variable_write",
    {
      title: "Edit GTM built-in variables",
      description:
        "Changes GTM built-in variables (create, remove, revert). Use gtm_built_in_variable_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM built-in variable change to make. Must be one of: 'create', 'remove', 'revert'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        types: fields.types.describe(
          "Array of built-in variable types. Required for 'create' and 'remove' actions.",
        ),
        type: fields.type.describe(
          "The built-in variable type. Required for 'revert' action.",
        ),
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) =>
      runBuiltInVariableAction("gtm_built_in_variable_write", args, extra),
  );
};
