import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { ContainerVersionSchema } from "../schemas/ContainerVersionSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  ITEMS_PER_PAGE,
  log,
  processVersionData,
  ResourceType,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$ContainerVersion = tagmanager_v2.Schema$ContainerVersion;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const PayloadSchema = ContainerVersionSchema.omit({
  accountId: true,
  containerId: true,
  containerVersionId: true,
});

const READ_ACTIONS = ["get", "live"] as const;
const WRITE_ACTIONS = [
  "publish",
  "remove",
  "setLatest",
  "undelete",
  "update",
] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe(
      "The unique ID of the GTM Account containing the container version.",
    ),
  containerId: z
    .string()
    .describe("The unique ID of the GTM Container containing the version."),
  containerVersionId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the GTM container version. Required for 'get', 'publish', 'remove', 'setLatest', 'undelete', and 'update' actions.",
    ),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'update' action. All fields correspond to the GTM container version resource, except IDs. 'update' replaces the entire container version — any field omitted here is deleted. Always read it with gtm_version_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "The fingerprint for optimistic concurrency control. Required for 'publish' and 'update' actions.",
    ),
  resourceType: z
    .enum([
      "tag",
      "trigger",
      "variable",
      "folder",
      "builtInVariable",
      "zone",
      "customTemplate",
      "client",
      "gtagConfig",
      "transformation",
    ])
    .optional()
    .describe(
      "Specific resource type to retrieve with pagination (only for 'get' and 'live' actions). If not specified, returns summary with sample items.",
    ),
  page: z
    .number()
    .min(1)
    .default(1)
    .describe(
      "Page number for pagination (starts from 1). Only used when resourceType is specified.",
    ),
  itemsPerPage: z
    .number()
    .min(1)
    .max(ITEMS_PER_PAGE)
    .default(ITEMS_PER_PAGE)
    .describe(
      `Number of items to return per page (1-${ITEMS_PER_PAGE}). Only used when resourceType is specified.`,
    ),
  includeSummary: z
    .boolean()
    .default(true)
    .describe(
      "Include counts and metadata for all resource types. Only used when resourceType is specified.",
    ),
});

type VersionArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const versionActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runVersionAction(
    tool: "gtm_version_read" | "gtm_version_write",
    {
      action,
      accountId,
      containerId,
      containerVersionId,
      createOrUpdateConfig,
      fingerprint,
      resourceType,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
      includeSummary = true,
    }: VersionArgs,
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
        case "get": {
          if (!containerVersionId) {
            throw new Error(
              `containerVersionId is required for ${action} action`,
            );
          }

          const response = await tagmanager.accounts.containers.versions.get({
            path: `accounts/${accountId}/containers/${containerId}/versions/${containerVersionId}`,
          });

          const processedData = processVersionData(
            response.data,
            resourceType as ResourceType | undefined,
            page,
            itemsPerPage,
            includeSummary,
          );

          return {
            content: [
              { type: "text", text: JSON.stringify(processedData, null, 2) },
            ],
          };
        }
        case "live": {
          const response = await tagmanager.accounts.containers.versions.live({
            parent: `accounts/${accountId}/containers/${containerId}`,
          });

          const processedData = processVersionData(
            response.data,
            resourceType as ResourceType | undefined,
            page,
            itemsPerPage,
            includeSummary,
          );

          return {
            content: [
              { type: "text", text: JSON.stringify(processedData, null, 2) },
            ],
          };
        }
        case "publish": {
          if (!containerVersionId) {
            throw new Error(
              `containerVersionId is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.versions.publish({
              path: `accounts/${accountId}/containers/${containerId}/versions/${containerVersionId}`,
              fingerprint,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "remove": {
          if (!containerVersionId) {
            throw new Error(
              `containerVersionId is required for ${action} action`,
            );
          }

          await tagmanager.accounts.containers.versions.delete({
            path: `accounts/${accountId}/containers/${containerId}/versions/${containerVersionId}`,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Container version ${containerVersionId} was successfully deleted`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        case "setLatest": {
          if (!containerVersionId) {
            throw new Error(
              `containerVersionId is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.versions.set_latest({
              path: `accounts/${accountId}/containers/${containerId}/versions/${containerVersionId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "undelete": {
          if (!containerVersionId) {
            throw new Error(
              `containerVersionId is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.versions.undelete({
              path: `accounts/${accountId}/containers/${containerId}/versions/${containerVersionId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "update": {
          if (!containerVersionId) {
            throw new Error(
              `containerVersionId is required for ${action} action`,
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

          const response = await tagmanager.accounts.containers.versions.update(
            {
              path: `accounts/${accountId}/containers/${containerId}/versions/${containerVersionId}`,
              fingerprint,
              requestBody: createOrUpdateConfig as Schema$ContainerVersion,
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
        `Error performing ${action} on container version`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_version_read",
    {
      title: "Read GTM container versions",
      description: `Reads GTM container versions (get, live). Never changes anything. For 'get' and 'live' actions, use 'resourceType' to paginate specific resource arrays (up to ${ITEMS_PER_PAGE} items per page) to avoid response truncation.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM container version read to perform. Must be one of: 'get', 'live'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        containerVersionId: fields.containerVersionId.describe(
          "The unique ID of the GTM container version. Required for 'get'.",
        ),
        resourceType: fields.resourceType,
        includeSummary: fields.includeSummary,
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runVersionAction("gtm_version_read", args, extra),
  );

  server.registerTool(
    "gtm_version_write",
    {
      title: "Publish or edit GTM container versions",
      description:
        "Changes GTM container versions (publish, remove, setLatest, undelete, update). Use gtm_version_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM container version change to make. Must be one of: 'publish', 'remove', 'setLatest', 'undelete', 'update'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        containerVersionId: fields.containerVersionId.describe(
          "The unique ID of the GTM container version. Required for 'publish', 'remove', 'setLatest', 'undelete', and 'update' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) => runVersionAction("gtm_version_write", args, extra),
  );
};
