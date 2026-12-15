import { McpServer } from "@modelcontextprotocol/server";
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
import { READ_ONLY_ANNOTATIONS } from "./toolMetadata.js";
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";

const ITEMS_PER_PAGE = 50;

export const destinationActions = (
  server: McpServer,
  { auth, runtime = getServerGtmRuntime(server) }: GtmToolContext,
): void => {
  server.registerTool(
    "gtag_destination_read",
    {
      title: "List Google tag destinations",
      annotations: READ_ONLY_ANNOTATIONS,
      description: `Reads the Google Tag destinations listed under https://tagmanager.google.com/#/home#tags. Never changes anything. This is not the classic GTM "destination" concept from the tagmanager.google.com UI; passing a regular GTM Container ID here typically returns no results. It only returns data for Google Tag IDs, i.e. the tags listed under tagmanager.google.com/#/home#tags. Returns up to ${ITEMS_PER_PAGE} items per page. Note: this is the only action the underlying Google API still supports; 'get' and 'link' are deprecated by Google, and 'unlink' was never part of the API.`,
      inputSchema: z.object(
        withGtmIdPatterns({
          accountId: z
            .string()
            .describe(
              "The unique ID of the GTM Account containing the destination.",
            ),
          containerId: z
            .string()
            .describe(
              "The unique ID of the GTM Container (or Google Tag) containing the destination.",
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
        }),
      ),
    },
    async ({ accountId, containerId, page, itemsPerPage }, extra) => {
      log(`Running tool: gtag_destination_read with action list`);

      const invocation = runtime.startCall(
        auth,
        "gtag_destination_read",
        "list",
        getGtmRequestSignal(extra),
      );
      try {
        const tagmanager = await getTagManagerClient(auth, invocation);

        const response = await tagmanager.accounts.containers.destinations.list(
          {
            parent: `accounts/${accountId}/containers/${containerId}`,
          },
        );

        // ponytail: the API returns `{}` (no `destination` key) when there are no results,
        // instead of `{ destination: [] }`.
        const all = response.data.destination ?? [];
        const paginatedResult = paginateArray(all, page, itemsPerPage);

        return {
          content: [
            { type: "text", text: JSON.stringify(paginatedResult, null, 2) },
          ],
        };
      } catch (error) {
        return createErrorResponse(
          "Error performing list on destination",
          error,
        );
      }
    },
  );
};
