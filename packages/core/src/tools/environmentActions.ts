import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { EnvironmentSchema } from "../schemas/EnvironmentSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$Environment = tagmanager_v2.Schema$Environment;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const PayloadSchema = EnvironmentSchema.omit({
  accountId: true,
  containerId: true,
  environmentId: true,
  fingerprint: true,
});

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["get", "list"] as const;
const WRITE_ACTIONS = ["create", "update", "remove", "reauthorize"] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe("The unique ID of the GTM Account containing the environment."),
  containerId: z
    .string()
    .describe("The unique ID of the GTM Container containing the environment."),
  environmentId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the GTM Environment. Required for 'get', 'update', 'remove', and 'reauthorize' actions.",
    ),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM Environment resource, except IDs. 'update' replaces the entire environment — any field omitted here is deleted. Always read it with gtm_environment_read first and send back the complete object with your modifications applied.",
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

type EnvironmentArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const environmentActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runEnvironmentAction(
    tool: "gtm_environment_read" | "gtm_environment_write",
    {
      action,
      accountId,
      containerId,
      environmentId,
      createOrUpdateConfig,
      fingerprint,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: EnvironmentArgs,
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
            await tagmanager.accounts.containers.environments.create({
              parent: `accounts/${accountId}/containers/${containerId}`,
              requestBody: createOrUpdateConfig,
            });
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "get": {
          if (!environmentId) {
            throw new Error(`environmentId is required for ${action} action`);
          }
          const response =
            await tagmanager.accounts.containers.environments.get({
              path: `accounts/${accountId}/containers/${containerId}/environments/${environmentId}`,
            });
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "list": {
          let all: Schema$Environment[] = [];
          let currentPageToken = "";

          do {
            const response =
              await tagmanager.accounts.containers.environments.list({
                parent: `accounts/${accountId}/containers/${containerId}`,
                pageToken: currentPageToken,
              });

            if (response.data.environment) {
              all = all.concat(response.data.environment);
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
          if (!environmentId) {
            throw new Error(`environmentId is required for ${action} action`);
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
            await tagmanager.accounts.containers.environments.update({
              path: `accounts/${accountId}/containers/${containerId}/environments/${environmentId}`,
              fingerprint,
              requestBody: createOrUpdateConfig,
            });
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "remove": {
          if (!environmentId) {
            throw new Error(`environmentId is required for ${action} action`);
          }
          await tagmanager.accounts.containers.environments.delete({
            path: `accounts/${accountId}/containers/${containerId}/environments/${environmentId}`,
          });
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Environment ${environmentId} was successfully deleted`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        case "reauthorize": {
          if (!environmentId) {
            throw new Error(`environmentId is required for ${action} action`);
          }
          const response =
            await tagmanager.accounts.containers.environments.reauthorize({
              path: `accounts/${accountId}/containers/${containerId}/environments/${environmentId}`,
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
        `Error performing ${action} on environment`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_environment_read",
    {
      title: "Read GTM environments",
      description: `Reads GTM environments (get, list). Never changes anything. The 'list' action returns up to ${ITEMS_PER_PAGE} items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM environment read to perform. Must be one of: 'get', 'list'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        environmentId: fields.environmentId.describe(
          "The unique ID of the GTM Environment. Required for 'get'.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runEnvironmentAction("gtm_environment_read", args, extra),
  );

  server.registerTool(
    "gtm_environment_write",
    {
      title: "Edit GTM environments",
      description:
        "Changes GTM environments (create, update, remove, reauthorize). Use gtm_environment_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM environment change to make. Must be one of: 'create', 'update', 'remove', 'reauthorize'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        environmentId: fields.environmentId.describe(
          "The unique ID of the GTM Environment. Required for 'update', 'remove', and 'reauthorize' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) => runEnvironmentAction("gtm_environment_write", args, extra),
  );
};
