import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { CustomTemplateSchema } from "../schemas/CustomTemplateSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import Schema$CustomTemplate = tagmanager_v2.Schema$CustomTemplate;
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const PayloadSchema = CustomTemplateSchema.omit({
  accountId: true,
  containerId: true,
  workspaceId: true,
  templateId: true,
  fingerprint: true,
});

const ITEMS_PER_PAGE = 20;

const READ_ACTIONS = ["get", "list"] as const;
const WRITE_ACTIONS = [
  "create",
  "update",
  "remove",
  "revert",
  "importFromGallery",
] as const;

const fields = withGtmIdPatterns({
  accountId: z
    .string()
    .describe(
      "The unique ID of the GTM Account containing the custom template.",
    ),
  containerId: z
    .string()
    .describe(
      "The unique ID of the GTM Container containing the custom template.",
    ),
  workspaceId: z
    .string()
    .describe(
      "The unique ID of the GTM Workspace containing the custom template.",
    ),
  templateId: z
    .string()
    .optional()
    .describe(
      "The unique ID of the GTM custom template. Required for 'get', 'update', 'remove', and 'revert' actions.",
    ),
  createOrUpdateConfig: PayloadSchema.optional().describe(
    "Configuration for 'create' and 'update' actions. All fields correspond to the GTM custom template resource, except IDs. 'update' replaces the entire custom template — any field omitted here is deleted. Always read it with gtm_template_read first and send back the complete object with your modifications applied.",
  ),
  fingerprint: z
    .string()
    .optional()
    .describe(
      "The fingerprint for optimistic concurrency control. Required for 'update' and 'revert' actions.",
    ),
  galleryOwner: z
    .string()
    .optional()
    .describe(
      "GitHub owner of the Community Template Gallery template, e.g. 'stape-io'. Required for 'importFromGallery' action.",
    ),
  galleryRepository: z
    .string()
    .optional()
    .describe(
      "GitHub repository of the Community Template Gallery template, e.g. 'facebook-tag'. Required for 'importFromGallery' action.",
    ),
  gallerySha: z
    .string()
    .optional()
    .describe(
      "Commit SHA of the gallery template version to import. Defaults to the latest version. Only used by 'importFromGallery' action.",
    ),
  acknowledgePermissions: z
    .boolean()
    .optional()
    .describe(
      "Must be true for 'importFromGallery': confirms the user reviewed and accepts the permissions the template requests. Google rejects the import otherwise.",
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

type TemplateArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const templateActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runTemplateAction(
    tool: "gtm_template_read" | "gtm_template_write",
    {
      action,
      accountId,
      containerId,
      workspaceId,
      templateId,
      createOrUpdateConfig,
      fingerprint,
      galleryOwner,
      galleryRepository,
      gallerySha,
      acknowledgePermissions,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: TemplateArgs,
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
            await tagmanager.accounts.containers.workspaces.templates.create({
              parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
              requestBody: createOrUpdateConfig as Schema$CustomTemplate,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "get": {
          if (!templateId) {
            throw new Error(`templateId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.templates.get({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/templates/${templateId}`,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "list": {
          let all: Schema$CustomTemplate[] = [];
          let currentPageToken = "";

          do {
            const response =
              await tagmanager.accounts.containers.workspaces.templates.list({
                parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                pageToken: currentPageToken,
              });
            if (response.data.template) {
              all = all.concat(response.data.template);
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
          if (!templateId) {
            throw new Error(`templateId is required for ${action} action`);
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
            await tagmanager.accounts.containers.workspaces.templates.update({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/templates/${templateId}`,
              fingerprint,
              requestBody: createOrUpdateConfig as Schema$CustomTemplate,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "remove": {
          if (!templateId) {
            throw new Error(`templateId is required for ${action} action`);
          }

          await tagmanager.accounts.containers.workspaces.templates.delete({
            path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/templates/${templateId}`,
          });

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    success: true,
                    message: `Template ${templateId} was successfully deleted`,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }
        case "revert": {
          if (!templateId) {
            throw new Error(`templateId is required for ${action} action`);
          }

          const response =
            await tagmanager.accounts.containers.workspaces.templates.revert({
              path: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}/templates/${templateId}`,
              fingerprint,
            });

          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "importFromGallery": {
          if (!galleryOwner || !galleryRepository) {
            throw new Error(
              `galleryOwner and galleryRepository are required for ${action} action`,
            );
          }

          if (acknowledgePermissions !== true) {
            throw new Error(
              `acknowledgePermissions must be true for ${action} action`,
            );
          }

          const response =
            await tagmanager.accounts.containers.workspaces.templates.import_from_gallery(
              {
                parent: `accounts/${accountId}/containers/${containerId}/workspaces/${workspaceId}`,
                galleryOwner,
                galleryRepository,
                gallerySha,
                acknowledgePermissions,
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
        `Error performing ${action} on GTM custom template`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_template_read",
    {
      title: "Read GTM custom templates",
      description: `Reads GTM custom templates (get, list). Never changes anything. The 'list' action returns up to itemsPerPage items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM custom template read to perform. Must be one of: 'get', 'list'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        templateId: fields.templateId.describe(
          "The unique ID of the GTM custom template. Required for 'get'.",
        ),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runTemplateAction("gtm_template_read", args, extra),
  );

  server.registerTool(
    "gtm_template_write",
    {
      title: "Edit GTM custom templates",
      description:
        "Changes GTM custom templates (create, update, remove, revert, importFromGallery). Use gtm_template_read to look them up first. 'importFromGallery' adds a Community Template Gallery template (github.com/<galleryOwner>/<galleryRepository>) to the workspace; the template must support the container's type (web or server).",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM custom template change to make. Must be one of: 'create', 'update', 'remove', 'revert', 'importFromGallery'.",
          ),
        accountId: fields.accountId,
        containerId: fields.containerId,
        workspaceId: fields.workspaceId,
        templateId: fields.templateId.describe(
          "The unique ID of the GTM custom template. Required for 'update', 'remove', and 'revert' actions.",
        ),
        createOrUpdateConfig: fields.createOrUpdateConfig,
        fingerprint: fields.fingerprint,
        galleryOwner: fields.galleryOwner,
        galleryRepository: fields.galleryRepository,
        gallerySha: fields.gallerySha,
        acknowledgePermissions: fields.acknowledgePermissions,
      }),
      annotations: writeAnnotations({ openWorld: true }),
    },
    (args, extra) => runTemplateAction("gtm_template_write", args, extra),
  );
};
