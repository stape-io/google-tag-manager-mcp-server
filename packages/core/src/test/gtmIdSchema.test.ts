import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { registerGtmTools } from "../createGtmMcpServer.js";
import { CombineConfigSchema } from "../schemas/CombineConfigSchema.js";
import { withGtmIdPatterns } from "../schemas/GtmIdSchema.js";
import { workspaceActions } from "../tools/workspaceActions.js";
import { GtmToolRegistration } from "../types/index.js";
import { getServerGtmRuntime } from "../utils/createGtmRuntime.js";
import { useGoogleApiStub } from "./googleApiStub.js";
import { createHarness } from "./mcpHarness.js";

const api = useGoogleApiStub();
const auth = { getAccessToken: async (): Promise<string> => "token" };

async function connect(
  server: McpServer,
): Promise<{ client: Client; close: () => Promise<void> }> {
  const client = new Client({ name: "id-schema-test", version: "0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { client, close: () => client.close() };
}

describe("GTM ID arguments", () => {
  it("lists accounts with an empty or missing accountId", async () => {
    api.respond = (): Response => Response.json({ account: [] });
    const harness = await createHarness();
    try {
      for (const args of [
        { action: "list", accountId: "" },
        { action: "list" },
      ]) {
        const result = await harness.client.callTool({
          name: "gtm_account_read",
          arguments: args,
        });
        expect(result.isError ?? false, JSON.stringify(result)).toBe(false);
      }
    } finally {
      await harness.close();
    }
  });

  it("rejects a crafted ID on a tool module registered directly", async () => {
    const server = new McpServer({ name: "embedder", version: "0" });
    workspaceActions(server, { auth });
    const { client, close } = await connect(server);
    try {
      const result = await client.callTool({
        name: "gtm_workspace_read",
        arguments: {
          action: "quickPreview",
          accountId: "1",
          containerId: "2/versions/7:publish#",
          workspaceId: "3",
        },
      });
      expect(result.isError).toBe(true);
      expect(api.calls).toEqual([]);
    } finally {
      await close();
    }
  });

  it("leaves an embedder's own tools alone", async () => {
    const server = new McpServer({ name: "embedder", version: "0" });
    let received: string | undefined;
    const gaTool: GtmToolRegistration = (target) =>
      target.registerTool(
        "ga_client",
        { inputSchema: z.object({ clientId: z.string() }) },
        async ({ clientId }) => {
          received = clientId;
          return { content: [{ type: "text", text: "ok" }] };
        },
      );
    registerGtmTools(server, { auth }, [gaTool]);
    const { client, close } = await connect(server);
    try {
      const result = await client.callTool({
        name: "ga_client",
        arguments: { clientId: "1234567890.1700000000" },
      });
      expect(result.isError ?? false).toBe(false);
      expect(received).toBe("1234567890.1700000000");
    } finally {
      await close();
    }
  });

  it("gives a registration that finds its own runtime the shared one", () => {
    const server = new McpServer({ name: "embedder", version: "0" });
    let own: unknown;
    let shared: unknown;
    registerGtmTools(server, { auth }, [
      (target, context): void => {
        own = getServerGtmRuntime(target);
        shared = context.runtime;
      },
    ]);
    expect(own).toBe(shared);
  });
});

describe("withGtmIdPatterns", () => {
  it("rejects a crafted ID inside combineConfig, whose fromContainerId goes into the path", () => {
    expect(
      CombineConfigSchema.safeParse({
        accountId: "1",
        fromContainerId: "2/versions/7:publish#",
        toContainerId: "3",
      }).success,
    ).toBe(false);
  });

  it.each([
    ["nullable", z.string().nullable()],
    ["nullish", z.string().nullish()],
    ["default", z.string().default("1")],
    ["number", z.number()],
  ])("refuses a %s ID field it cannot patch", (_kind, schema) => {
    expect(() => withGtmIdPatterns({ containerId: schema })).toThrow(
      /containerId/,
    );
  });

  it("leaves ID arrays and other fields alone, and keeps descriptions", () => {
    const fields = withGtmIdPatterns({
      tagId: z.array(z.string()),
      name: z.string(),
      folderId: z.string().optional().describe("The folder."),
    });
    expect(fields.tagId.safeParse(["a/b"]).success).toBe(true);
    expect(fields.name.safeParse("a/b").success).toBe(true);
    expect(fields.folderId.safeParse("a/b").success).toBe(false);
    expect(fields.folderId.safeParse(undefined).success).toBe(true);
    expect(fields.folderId.description).toBe("The folder.");
  });
});
