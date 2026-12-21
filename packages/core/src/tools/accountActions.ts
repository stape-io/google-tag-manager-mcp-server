import { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { tagmanager_v2 } from "@googleapis/tagmanager";
import { z } from "zod";
import { GtmToolContext } from "../types/index.js";
import { AccountSchema } from "../schemas/AccountSchema.js";
import {
  createErrorResponse,
  getTagManagerClient,
  getServerGtmRuntime,
  getGtmRequestSignal,
  log,
  paginateArray,
} from "../utils/index.js";
import { READ_ONLY_ANNOTATIONS, writeAnnotations } from "./toolMetadata.js";
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";
import Schema$Account = tagmanager_v2.Schema$Account;

const PayloadSchema = AccountSchema.omit({
  accountId: true,
});

const ITEMS_PER_PAGE = 50;

const READ_ACTIONS = ["get", "list"] as const;
const WRITE_ACTIONS = ["update"] as const;

const fields = withGtmIdPatterns({
  accountId: z.string().describe("The unique ID of the GTM Account."),
  config: PayloadSchema.optional().describe(
    "Configuration for 'update' action. All fields correspond to the GTM Account resource. 'update' replaces the entire account — any field omitted here is deleted. Always read it with gtm_account_read first and send back the complete object with your modifications applied.",
  ),
  page: z
    .number()
    .int()
    .min(1)
    .default(1)
    .describe(
      `Page number for pagination (starts from 1). Each page contains up to itemsPerPage items.`,
    ),
  itemsPerPage: z
    .number()
    .int()
    .min(1)
    .max(ITEMS_PER_PAGE)
    .default(ITEMS_PER_PAGE)
    .describe(
      `Number of items to return per page (1-${ITEMS_PER_PAGE}). Default: ${ITEMS_PER_PAGE}. Use lower values if experiencing response issues.`,
    ),
});

type AccountArgs = {
  action: (typeof READ_ACTIONS)[number] | (typeof WRITE_ACTIONS)[number];
} & Partial<z.infer<z.ZodObject<typeof fields>>>;

export const accountActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  async function runAccountAction(
    tool: "gtm_account_read" | "gtm_account_write",
    {
      action,
      accountId,
      config,
      page = 1,
      itemsPerPage = ITEMS_PER_PAGE,
    }: AccountArgs,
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
          if (!accountId) {
            throw new Error(`accountId is required for ${action} action`);
          }

          const response = await tagmanager.accounts.get({
            path: `accounts/${accountId}`,
          });
          return {
            content: [
              { type: "text", text: JSON.stringify(response.data, null, 2) },
            ],
          };
        }
        case "list": {
          let all: Schema$Account[] = [];
          const seenPageTokens = new Set<string>();
          let currentPageToken: string | undefined;

          do {
            const response = await tagmanager.accounts.list({
              pageToken: currentPageToken,
            });

            if (response.data.account) {
              all = all.concat(response.data.account);
            }

            currentPageToken = response.data.nextPageToken || undefined;
            if (currentPageToken) {
              if (seenPageTokens.has(currentPageToken)) {
                throw new Error("Google returned a repeated pagination token.");
              }
              seenPageTokens.add(currentPageToken);
            }
          } while (currentPageToken);

          const paginatedResult = paginateArray(all, page, itemsPerPage);

          return {
            content: [
              { type: "text", text: JSON.stringify(paginatedResult, null, 2) },
            ],
          };
        }
        case "update": {
          if (!accountId) {
            throw new Error(`accountId is required for ${action} action`);
          }

          if (!config) {
            throw new Error(`config is required for ${action} action`);
          }

          const response = await tagmanager.accounts.update({
            path: `accounts/${accountId}`,
            requestBody: config,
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
        `Error performing ${action} on account`,
        error,
      );
    }
  }

  server.registerTool(
    "gtm_account_read",
    {
      title: "Read GTM accounts",
      description: `Reads GTM accounts (get, list). Never changes anything. The 'list' action returns up to itemsPerPage items per page.`,
      inputSchema: z.object({
        action: z
          .enum(READ_ACTIONS)
          .describe(
            "The GTM account read to perform. Must be one of: 'get', 'list'.",
          ),
        accountId: fields.accountId
          .optional()
          .describe("The unique ID of the GTM Account. Required for 'get'."),
        page: fields.page,
        itemsPerPage: fields.itemsPerPage,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (args, extra) => runAccountAction("gtm_account_read", args, extra),
  );

  server.registerTool(
    "gtm_account_write",
    {
      title: "Edit GTM accounts",
      description:
        "Changes GTM accounts (update). Use gtm_account_read to look them up first.",
      inputSchema: z.object({
        action: z
          .enum(WRITE_ACTIONS)
          .describe(
            "The GTM account change to make. Must be one of: 'update'.",
          ),
        accountId: fields.accountId,
        config: fields.config,
      }),
      annotations: writeAnnotations({ idempotent: true }),
    },
    (args, extra) => runAccountAction("gtm_account_write", args, extra),
  );
};
