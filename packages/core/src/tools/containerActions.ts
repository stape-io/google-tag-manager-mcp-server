import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { CombineConfigSchema } from "../schemas/CombineConfigSchema.js";
import { ContainerSchema } from "../schemas/ContainerSchema.js";
import { MoveTagIdConfigSchema } from "../schemas/MoveTagIdConfigSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$Container = tagmanager_v2.Schema$Container;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const ContainerPayloadSchema = ContainerSchema.omit({
  accountId: true,
  containerId: true,
  fingerprint: true,
});

const MoveTagIdConfigPayloadSchema = MoveTagIdConfigSchema.omit({
  accountId: true,
  containerId: true,
});

const CombineConfigPayloadSchema = CombineConfigSchema.omit({
  accountId: true,
});

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["get", "list", "lookup", "snippet"] as const;
const WRITE_ACTIONS = [
  "create",
  "update",
  "remove",
  "combine",
  "moveTagId",
] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe("The unique ID of the GTM Account containing the container."),
  containerId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the GTM Container. Required for 'get', 'update', 'remove', 'combine', 'moveTagId', and 'snippet' actions.",
    ),
  tagId: z
    .string()
    .optional()
    .describe(
      "The container's GTM ID (e.g., GTM-ABC123). For the 'lookup' action: pass either tagId or destinationId, not both.",
    ),
  destinationId: z
    .string()
    .optional()
    .describe(
      "The destination ID linked to a GTM Container (e.g., AW-123456789). For the 'lookup' action: pass either destinationId or tagId, not both. A GTM-… ID goes in tagId.",
    ),
  createOrUpdateConfig: ContainerPayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM Container resource. 'update' replaces the entire container — any field omitted here is deleted. Always read it with gtm_container_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "The fingerprint for optimistic concurrency control. Required for 'update' action.",
    ),
  combineConfig: CombineConfigPayloadSchema.optional().describe(
    "Configuration for 'combine' action. Specifies which containers to combine.",
  ),
  moveTagIdConfig: MoveTagIdConfigPayloadSchema.optional().describe(
    "Configuration for 'moveTagId' action. Specifies tag ID mapping for moving tags between containers.",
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

type ContainerArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const containerActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runContainerAction(
    tool: "gtm_container_read" | "gtm_container_write",
    {
      action,
      accountId,
      containerId,
      tagId,
      destinationId,
      createOrUpdateConfig,
      fingerprint,
      combineConfig,
      moveTagIdConfig,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: ContainerArgs,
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

          const response = await tagmanager.accounts.containers.create({
            parent: `accounts/${accountId}`,
            requestBody: createOrUpdateConfig,
          });
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "get": {
          if (!accountId) {
            throw new Error(`accountId is required for ${action} action`);
          }

          if (!containerId) {
            throw new Error(`containerId is required for ${action} action`);
          }

          const response = await tagmanager.accounts.containers.get({
            path: `accounts/${accountId}/containers/${containerId}`,
          });
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "update": {
          if (!createOrUpdateConfig) {
            throw new Error(
              `createOrUpdateConfig is required for ${action} action`,
            );
          }

          if (!containerId) {
            throw new Error(`containerId is required for ${action} action`);
          }

          if (!fingerprint) {
            throw new Error(`fingerprint is required for ${action} action`);
          }

          const response = await tagmanager.accounts.containers.update({
            path: `accounts/${accountId}/containers/${containerId}`,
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
          if (!accountId) {
            throw new Error(`accountId is required for ${action} action`);
          }

          if (!containerId) {
            throw new Error(`containerId is required for ${action} action`);
          }

          await tagmanager.accounts.containers.delete({
            path: `accounts/${accountId}/containers/${containerId}`,
          });
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Container ${containerId} was successfully deleted`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        case "list": {
          if (!accountId) {
            throw new Error(`accountId is required for ${action} action`);
          }

          let all: Schema$Container[] = [];
          let currentPageToken = "";

          do {
            const response = await tagmanager.accounts.containers.list({
              parent: `accounts/${accountId}`,
              pageToken: currentPageToken,
            });

            if (response.data.container) {
              all = all.concat(response.data.container);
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
        case "combine": {
          if (!combineConfig) {
            throw new Error(`combineConfig is required for ${action} action`);
          }

          const {
            fromContainerId,
            toContainerId,
            allowUserPermissionFeatureUpdate,
            settingSource,
          } = combineConfig;

          const response = await tagmanager.accounts.containers.combine({
            path: `accounts/${accountId}/containers/${fromContainerId}`,
            containerId: toContainerId,
            allowUserPermissionFeatureUpdate,
            settingSource,
          });
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "lookup": {
          if (Boolean(tagId) === Boolean(destinationId)) {
            throw new Error(
              "lookup needs exactly one of tagId (a GTM ID, e.g. GTM-ABC123) or destinationId (e.g. AW-123456789)",
            );
          }

          // Google answers this with a 404 that reads like missing access.
          if (destinationId && /^GTM-/i.test(destinationId)) {
            throw new Error(
              `${destinationId} is a GTM ID; pass it as tagId, not destinationId`,
            );
          }

          // Google matches GTM IDs case-sensitively, and they are all uppercase.
          const response = await tagmanager.accounts.containers.lookup(
            tagId ? { tagId: tagId.toUpperCase() } : { destinationId },
          );
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "moveTagId": {
          if (!containerId) {
            throw new Error(`containerId is required for ${action} action`);
          }

          if (!moveTagIdConfig) {
            throw new Error(`moveTagIdConfig is required for ${action} action`);
          }

          const {
            tagId,
            tagName,
            allowUserPermissionFeatureUpdate,
            copySettings,
            copyTermsOfService,
            copyUsers,
          } = moveTagIdConfig;

          const response = await tagmanager.accounts.containers.move_tag_id({
            path: `accounts/${accountId}/containers/${containerId}`,
            tagId,
            tagName,
            allowUserPermissionFeatureUpdate,
            copySettings,
            copyTermsOfService,
            copyUsers,
          });
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "snippet": {
          if (!accountId) {
            throw new Error(`accountId is required for ${action} action`);
          }

          if (!containerId) {
            throw new Error(`containerId is required for ${action} action`);
          }

          const response = await tagmanager.accounts.containers.snippet({
            path: `accounts/${accountId}/containers/${containerId}`,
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
        `Error performing ${action} on container`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_container_read",
    {
      title: "Read GTM containers",
      description: `Reads GTM containers (get, list, lookup, snippet). Never changes anything. To find a container from its GTM ID (GTM-ABC123), use 'lookup' with tagId: it returns the numeric accountId and containerId that the other tools need. The 'list' action returns up to itemsPerPage items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM container read to perform. Must be one of: 'get', 'list', 'lookup', 'snippet'.",
          ),
        accountId: fields.accountId
          .optional()
          .describe(
            "The unique ID of the GTM Account containing the container. Required for 'get', 'list', and 'snippet' actions.",
          ),
        containerId: fields.containerId.describe(
          "The unique ID of the GTM Container. Required for 'get' and 'snippet' actions.",
        ),
        tagId: fields.tagId,
        destinationId: fields.destinationId,
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runContainerAction("gtm_container_read", args, extra),
  );

  server.registerTool(
    "gtm_container_write",
    {
      title: "Edit GTM containers",
      description:
        "Changes GTM containers (create, update, remove, combine, moveTagId). Use gtm_container_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM container change to make. Must be one of: 'create', 'update', 'remove', 'combine', 'moveTagId'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId.describe(
          "The unique ID of the GTM Container. Required for 'update', 'remove', 'combine', and 'moveTagId' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
        combineConfig: fields.combineConfig,
        moveTagIdConfig: fields.moveTagIdConfig,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) => runContainerAction("gtm_container_write", args, extra),
  );
};
