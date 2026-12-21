import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { TransformationSchema } from "../schemas/TransformationSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$Transformation = tagmanager_v2.Schema$Transformation;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const PayloadSchema = TransformationSchema.omit({
  accountId: true,
  containerId: true,
  workspaceId: true,
  transformationId: true,
  fingerprint: true,
});

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["get", "list"] as const;
const WRITE_ACTIONS = ["create", "update", "remove", "revert"] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe(
      "The unique ID of the GTM Account containing the transformation.",
    ),
  containerId: z
    .string()
    .describe(
      "The unique ID of the GTM Container containing the transformation.",
    ),
  workspaceId: z
    .string()
    .describe(
      "The unique ID of the GTM Workspace containing the transformation.",
    ),
  transformationId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the GTM transformation. Required for 'get', 'update', 'remove', and 'revert' actions.",
    ),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM transformation resource, except IDs. 'update' replaces the entire transformation — any field omitted here is deleted. Always read it with gtm_transformation_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "The fingerprint for optimistic concurrency control. Required for 'update' and 'revert' actions.",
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

type TransformationArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const transformationActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runTransformationAction(
    tool: "gtm_transformation_read" | "gtm_transformation_write",
    {
      action,
      accountId,
      containerId,
      workspaceId,
      transformationId,
      createOrUpdateConfig,
      fingerprint,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: TransformationArgs,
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
            await tagmanager.accounts.containers.workspaces.transformations.create(
              {
                parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                requestBody: createOrUpdateConfig as Schema$Transformation,
              },
            );

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "get": {
          if (!transformationId) {
            throw new Error(
              `transformationId is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.workspaces.transformations.get(
              {
                path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/transformations/${transformationId}`,
              },
            );

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "list": {
          let all: Schema$Transformation[] = [];
          let currentPageToken = "";

          do {
            const response =
              await tagmanager.accounts.containers.workspaces.transformations.list(
                {
                  parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                  pageToken: currentPageToken,
                },
              );
            if (response.data.transformation) {
              all = all.concat(response.data.transformation);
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
          if (!transformationId) {
            throw new Error(
              `transformationId is required for ${action} action`,
            );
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
            await tagmanager.accounts.containers.workspaces.transformations.update(
              {
                path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/transformations/${transformationId}`,
                fingerprint,
                requestBody: createOrUpdateConfig as Schema$Transformation,
              },
            );

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "remove": {
          if (!transformationId) {
            throw new Error(
              `transformationId is required for ${action} action`,
            );
          }

          await tagmanager.accounts.containers.workspaces.transformations.delete(
            {
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/transformations/${transformationId}`,
            },
          );

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Transformation ${transformationId} was successfully deleted`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        case "revert": {
          if (!transformationId) {
            throw new Error(
              `transformationId is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.workspaces.transformations.revert(
              {
                path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/transformations/${transformationId}`,
                fingerprint,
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
        `Error performing ${action} on GTM transformation`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_transformation_read",
    {
      title: "Read GTM transformations",
      description: `Reads GTM transformations (get, list). Never changes anything. The 'list' action returns up to itemsPerPage items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM transformation read to perform. Must be one of: 'get', 'list'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        transformationId: fields.transformationId.describe(
          "The unique ID of the GTM transformation. Required for 'get'.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) =>
      runTransformationAction("gtm_transformation_read", args, extra),
  );

  server.registerTool(
    "gtm_transformation_write",
    {
      title: "Edit GTM transformations",
      description:
        "Changes GTM transformations (create, update, remove, revert). Use gtm_transformation_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM transformation change to make. Must be one of: 'create', 'update', 'remove', 'revert'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        transformationId: fields.transformationId.describe(
          "The unique ID of the GTM transformation. Required for 'update', 'remove', and 'revert' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) =>
      runTransformationAction("gtm_transformation_write", args, extra),
  );
};
