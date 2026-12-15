import { McpServer, CallToolResult } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { BuiltInVariableSchema } from "../schemas/BuiltInVariableSchema.js";
import { ClientSchema } from "../schemas/ClientSchema.js";
import { CustomTemplateSchema } from "../schemas/CustomTemplateSchema.js";
import { FolderSchema } from "../schemas/FolderSchema.js";
import { GtagConfigSchema } from "../schemas/GtagConfigSchema.js";
import { TagSchema } from "../schemas/TagSchema.js";
import { TransformationSchema } from "../schemas/TransformationSchema.js";
import { TriggerSchema } from "../schemas/TriggerSchema.js";
import { VariableSchema } from "../schemas/VariableSchema.js";
import { WorkspaceSchema } from "../schemas/WorkspaceSchema.js";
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
import Schema$Entity = tagmanager_v2.Schema$Entity;
import Schema$Workspace = tagmanager_v2.Schema$Workspace;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const EntitySchema = z
  .union([
    z.object({ tag: TagSchema }),
    z.object({ trigger: TriggerSchema }),
    z.object({ variable: VariableSchema }),
    z.object({ folder: FolderSchema }),
    z.object({ client: ClientSchema }),
    z.object({ transformation: TransformationSchema }),
    z.object({ zone: ZoneSchema }),
    z.object({ customTemplate: CustomTemplateSchema }),
    z.object({ builtInVariable: BuiltInVariableSchema }),
    z.object({ gtagConfig: GtagConfigSchema }),
    // The id emits this union once under $defs: it is used by both 'entity' and
    // 'changes', and inlining it twice would double the tool's schema size.
  ])
  .meta({ id: "GtmEntity" });

const BulkChangeSchema = z.object({
  changeStatus: z
    .enum(["added", "updated", "deleted"])
    .describe("What to do with this entity."),
  entity: EntitySchema.describe(
    "The entity, holding exactly one entity type key (tag, trigger, variable, ...). Any additional key is dropped.",
  ),
});

const PayloadSchema = WorkspaceSchema.omit({
  accountId: true,
  containerId: true,
  workspaceId: true,
  fingerprint: true,
});

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["get", "list", "getStatus", "quickPreview"] as const;
const WRITE_ACTIONS = [
  "create",
  "update",
  "remove",
  "createVersion",
  "sync",
  "resolveConflict",
  "bulkUpdate",
] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe("The unique ID of the GTM Account containing the workspace."),
  containerId: z
    .string()
    .describe("The unique ID of the GTM Container containing the workspace."),
  workspaceId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the GTM Workspace. Required for all actions except 'create' and 'list'.",
    ),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM workspace resource, except IDs. 'update' replaces the entire workspace — any field omitted here is deleted. Always read it with gtm_workspace_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "Fingerprint for optimistic concurrency control. Required for 'update' and 'resolveConflict' actions.",
    ),
  entity: EntitySchema.optional().describe(
    "The resolved entity for 'resolveConflict' action.",
  ),
  changeStatus: z
    .string()
    .optional()
    .describe(
      "The status of the change for the entity in the workspace for 'resolveConflict' action. Possible values: 'added', 'updated', 'deleted', 'none'.",
    ),
  changes: z
    .array(BulkChangeSchema)
    .optional()
    .describe(
      "The entity changes for 'bulkUpdate' action, applied atomically. Each item is { changeStatus, entity }, e.g. { changeStatus: 'added', entity: { trigger: {...} } }. New entities must use unique temporary IDs of the form 'new_1', 'new_2', ... in their ID field; other entities in the same request can reference them by that ID (e.g. a new tag's firingTriggerId). Updated entities are full replacements - send the complete entity as its read tool returns it (e.g. gtm_tag_read), including its fingerprint.",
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

type WorkspaceArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const workspaceActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runWorkspaceAction(
    tool: "gtm_workspace_read" | "gtm_workspace_write",
    {
      action,
      accountId,
      containerId,
      workspaceId,
      createOrUpdateConfig,
      fingerprint,
      entity,
      changeStatus,
      changes,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: WorkspaceArgs,
    extra: Parameters<typeof getGtmRequestSignal>[0],
  ): Promise<CallToolResult> {
    log(
      `Running tool: ${tool} for action '${action}' on account ${accountId}, container ${containerId}${
        workspaceId ? `, workspace ${workspaceId}` : ""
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
            await tagmanager.accounts.containers.workspaces.create({
              parent: `accounts/${accountId}/containers/${containerId}`,
              requestBody: createOrUpdateConfig as Schema$Workspace,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "get": {
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          const response = await tagmanager.accounts.containers.workspaces.get({
            path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
          });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "list": {
          let all: Schema$Workspace[] = [];
          let currentPageToken = "";

          do {
            const response =
              await tagmanager.accounts.containers.workspaces.list({
                parent: `accounts/${accountId}/containers/${containerId}`,
                pageToken: currentPageToken,
              });

            if (response.data.workspace) {
              all = all.concat(response.data.workspace);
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
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          if (!createOrUpdateConfig) {
            throw new Error(
              `createOrUpdateConfig is required for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.workspaces.update({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
              fingerprint,
              requestBody: createOrUpdateConfig as Schema$Workspace,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "remove": {
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          await tagmanager.accounts.containers.workspaces.delete({
            path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Workspace ${workspaceId} removed successfully from container ${containerId} for account ${accountId}`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        case "createVersion": {
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.create_version({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
              requestBody: createOrUpdateConfig || {},
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "getStatus": {
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.getStatus({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "sync": {
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          const response = await tagmanager.accounts.containers.workspaces.sync(
            {
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
            },
          );

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "quickPreview": {
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.quick_preview({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }

        case "resolveConflict": {
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          if (!fingerprint) {
            throw new Error(`fingerprint is required for ${action} action`);
          }

          if (!entity) {
            throw new Error(`entity is required for ${action} action`);
          }

          if (!changeStatus) {
            throw new Error(`changeStatus is required for ${action} action`);
          }

          const entityName = Object.keys(entity);

          await tagmanager.accounts.containers.workspaces.resolve_conflict({
            path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
            fingerprint,
            requestBody: {
              changeStatus,
              // @ts-expect-error
              [entityName[0]]: entity[entityName[0]],
            } as Schema$Entity,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Conflict resolved in workspace ${workspaceId} for account ${accountId}`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        case "bulkUpdate": {
          if (!workspaceId) {
            throw new Error(`workspaceId is required for ${action} action`);
          }

          if (!changes?.length) {
            throw new Error(`changes is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.bulk_update({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
              requestBody: {
                changes: changes.map(
                  ({ changeStatus, entity }) =>
                    ({ changeStatus, ...entity }) as Schema$Entity,
                ),
              },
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
        `Error performing ${action} action on workspace${
          workspaceId ? ` ${workspaceId}` : ""
        } in container ${containerId} for account ${accountId}`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_workspace_read",
    {
      title: "Read GTM workspaces",
      description: `Reads GTM workspaces (get, list, getStatus, quickPreview). Never changes anything. 'getStatus' lists the workspace's changes and merge conflicts; 'quickPreview' compiles the workspace and reports compiler errors without publishing. The 'list' action returns up to ${ITEMS_PER_PAGE} items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM workspace read to perform. Must be one of: 'get', 'list', 'getStatus', 'quickPreview'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId.describe(
          "The unique ID of the GTM Workspace. Required for 'get', 'getStatus', and 'quickPreview' actions.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runWorkspaceAction("gtm_workspace_read", args, extra),
  );

  server.registerTool(
    "gtm_workspace_write",
    {
      title: "Edit GTM workspaces",
      description:
        "Changes GTM workspaces (create, update, remove, createVersion, sync, resolveConflict, bulkUpdate). Use gtm_workspace_read to look them up first. 'bulkUpdate' applies several entity changes atomically in one call.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM workspace change to make. Must be one of: 'create', 'update', 'remove', 'createVersion', 'sync', 'resolveConflict', 'bulkUpdate'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId.describe(
          "The unique ID of the GTM Workspace. Required for all actions except 'create'.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
        entity: fields.entity,
        changeStatus: fields.changeStatus,
        changes: fields.changes,
      }),
      annotations: writeAnnotations(),
    },
    (args, extra) => runWorkspaceAction("gtm_workspace_write", args, extra),
  );
};
