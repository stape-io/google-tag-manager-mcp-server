import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Tool } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GUIDES } from "../tools/guideActions.js";
import { tools as toolModules } from "../tools/index.js";
import { REMOVED_TOOLS } from "../tools/toolMetadata.js";
import { GtmToolRegistration } from "../types/index.js";
import { useGoogleApiStub } from "./googleApiStub.js";
import { createHarness, McpHarness } from "./mcpHarness.js";

/**
 * Registry-wide metadata rules, checked against the real `tools/list` that
 * createGtmMcpServer() serves in both protocol eras. The classification of
 * actions lives here, not in production code, so these tests check the
 * annotations instead of restating them.
 */

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../..");

const READ_ACTIONS = new Set([
  "get",
  "list",
  "lookup",
  "snippet",
  "entities",
  "live",
  "latest",
  "getStatus",
  "quickPreview",
]);
const WRITE_ACTIONS = new Set([
  "create",
  "update",
  "remove",
  "revert",
  "combine",
  "moveTagId",
  "reauthorize",
  "moveEntitiesToFolder",
  "importFromGallery",
  "publish",
  "setLatest",
  "undelete",
  "createVersion",
  "sync",
  "resolveConflict",
  "bulkUpdate",
]);

// Read-only tools that take no `action` parameter.
const NO_ACTION_READ_ONLY = new Set([
  "gtm_auth_status",
  "gtm_guide",
  "gtag_destination_read",
]);
// Tools that don't act on a GTM resource keep a name without _read/_write.
const UTILITY_TOOLS = new Set([
  "gtm_auth_status",
  "gtm_guide",
  "gtm_remove_session",
]);
// Registered by the worker, not by core, but named in shared docs.
const WORKER_ONLY_TOOLS = new Set(["gtm_remove_session"]);
// importFromGallery pulls a template from a public GitHub repository named in
// the arguments. Every other tool only works inside the user's GTM accounts.
const OPEN_WORLD_TOOLS = new Set(["gtm_template_write"]);
// MCP's destructiveHint: false promises that every action only adds
// something. Each such action must be listed here as `tool:action`.
const ADDITIVE_ACTIONS: string[] = [];

const SPLIT_TOOLS: Array<{
  old: string;
  read: string[];
  write: string[];
  args: Record<string, string>;
}> = [
  {
    old: "gtm_workspace",
    read: ["get", "list", "getStatus", "quickPreview"],
    write: [
      "create",
      "update",
      "remove",
      "createVersion",
      "sync",
      "resolveConflict",
      "bulkUpdate",
    ],
    args: { accountId: "1", containerId: "1", workspaceId: "1" },
  },
  {
    old: "gtm_account",
    read: ["get", "list"],
    write: ["update"],
    args: { accountId: "1" },
  },
  {
    old: "gtm_container",
    read: ["get", "list", "lookup", "snippet"],
    write: ["create", "update", "remove", "combine", "moveTagId"],
    args: { accountId: "1", containerId: "1" },
  },
  {
    old: "gtm_environment",
    read: ["get", "list"],
    write: ["create", "update", "remove", "reauthorize"],
    args: { accountId: "1", containerId: "1", environmentId: "1" },
  },
  {
    old: "gtm_user_permission",
    read: ["get", "list"],
    write: ["create", "update", "remove"],
    args: { accountId: "1", userPermissionId: "1" },
  },
  {
    old: "gtm_version",
    read: ["get", "live"],
    write: ["publish", "remove", "setLatest", "undelete", "update"],
    args: { accountId: "1", containerId: "1", containerVersionId: "1" },
  },
  {
    old: "gtm_folder",
    read: ["get", "list", "entities"],
    write: ["create", "update", "remove", "revert", "moveEntitiesToFolder"],
    args: { accountId: "1", containerId: "1", workspaceId: "1", folderId: "1" },
  },
  {
    old: "gtm_template",
    read: ["get", "list"],
    write: ["create", "update", "remove", "revert", "importFromGallery"],
    args: {
      accountId: "1",
      containerId: "1",
      workspaceId: "1",
      templateId: "1",
    },
  },
  {
    old: "gtm_built_in_variable",
    read: ["list"],
    write: ["create", "remove", "revert"],
    args: { accountId: "1", containerId: "1", workspaceId: "1" },
  },
  {
    old: "gtm_gtag_config",
    read: ["get", "list"],
    write: ["create", "update", "remove"],
    args: {
      accountId: "1",
      containerId: "1",
      workspaceId: "1",
      gtagConfigId: "1",
    },
  },
  {
    old: "gtm_tag",
    read: ["get", "list"],
    write: ["create", "update", "remove", "revert"],
    args: { accountId: "1", containerId: "1", workspaceId: "1", tagId: "1" },
  },
  {
    old: "gtm_trigger",
    read: ["get", "list"],
    write: ["create", "update", "remove", "revert"],
    args: {
      accountId: "1",
      containerId: "1",
      workspaceId: "1",
      triggerId: "1",
    },
  },
  {
    old: "gtm_variable",
    read: ["get", "list"],
    write: ["create", "update", "remove", "revert"],
    args: {
      accountId: "1",
      containerId: "1",
      workspaceId: "1",
      variableId: "1",
    },
  },
  {
    old: "gtm_client",
    read: ["get", "list"],
    write: ["create", "update", "remove", "revert"],
    args: { accountId: "1", containerId: "1", workspaceId: "1", clientId: "1" },
  },
  {
    old: "gtm_transformation",
    read: ["get", "list"],
    write: ["create", "update", "remove", "revert"],
    args: {
      accountId: "1",
      containerId: "1",
      workspaceId: "1",
      transformationId: "1",
    },
  },
  {
    old: "gtm_zone",
    read: ["get", "list"],
    write: ["create", "update", "remove", "revert"],
    args: { accountId: "1", containerId: "1", workspaceId: "1", zoneId: "1" },
  },
];

const RENAMED_TOOLS: Array<{
  old: string;
  renamed: string;
  call: Record<string, unknown>;
}> = [
  {
    old: "gtag_destination",
    renamed: "gtag_destination_read",
    call: { accountId: "1", containerId: "1" },
  },
  {
    old: "gtm_version_header",
    renamed: "gtm_version_header_read",
    call: { action: "latest", accountId: "1", containerId: "1" },
  },
];

// Files that tell a model or a person which tool to call.
const SCANNED_FILES = [
  ...readdirSync(join(REPO_ROOT, "packages/core/src/tools"))
    // toolMetadata.ts lists the removed names on purpose (REMOVED_TOOLS).
    .filter((file) => file.endsWith(".ts") && file !== "toolMetadata.ts")
    .map((file) => `packages/core/src/tools/${file}`),
  "apps/worker/src/constants/llmsTxt.ts",
  "README.md",
  "packages/core/README.md",
  "packages/cli/README.md",
  "skills/google-tag-manager/SKILL.md",
  "scripts/smoke-cli.mjs",
  "scripts/local-station/run.mjs",
  "scripts/local-station/worker.ts",
  "docs/gtm-production-rollout.md",
  "docs/gtm-quota-qa-plan.md",
  "apps/worker/README.md",
];
// `gtag_config` alone is a Google API resource path, not a tool name, so
// gtag_ names are matched only as gtag_destination with an optional suffix.
const TOOL_NAME = /\b(gtm_[a-z_]+|gtag_destination(?:_[a-z]+)?)\b/g;
// From the "Migrating from …" heading to the next heading.
const MIGRATION_SECTION = /^#+ Migrating from[\s\S]*?(?=^#)/m;
const TOOL_ACTION_PAIR =
  /\\?`(gtm_[a-z_]+|gtag_destination(?:_[a-z]+)?)\\?`\s*(?:with action\s*)?\\?[`']([A-Za-z]+)\\?[`']/g;

type Annotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
};

const actionsOf = (tool: Tool): string[] => {
  const properties = (
    tool.inputSchema as {
      properties?: Record<string, { enum?: unknown[] }>;
    }
  ).properties;
  return (properties?.action?.enum ?? []).map(String);
};

const annotationsOf = (tool: Tool): Annotations =>
  (tool.annotations ?? {}) as Annotations;

// The SDK reports an unknown tool as a thrown ProtocolError today, but either
// a thrown error or an isError result tells a client the same thing, so both
// are accepted on purpose; the message must still name the missing tool.
const errorText = async (
  harness: McpHarness,
  name: string,
  args: Record<string, unknown>,
): Promise<string> => {
  try {
    const result = await harness.client.callTool({ name, arguments: args });
    expect(result.isError, `${name} should fail`).toBe(true);
    return JSON.stringify(result.content);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

// Stubs every outbound request, so no test in this file can reach Google.
const api = useGoogleApiStub();

// In the modern era every call builds a server with all the schemas it serves.
// Tests that make many calls to one tool serve only that tool's module;
// otherwise they time out on CI.
const moduleOf = new Map<string, GtmToolRegistration>();
beforeAll(async () => {
  for (const module of toolModules) {
    const single = await createHarness({ tools: [module] });
    const { tools } = await single.client.listTools();
    for (const { name } of tools) moduleOf.set(name, module);
    await single.close();
  }
});
const modulesOf = (...names: string[]): GtmToolRegistration[] => [
  ...new Set(
    names.map((name) => {
      const module = moduleOf.get(name);
      if (!module) throw new Error(`No module registers ${name}`);
      return module;
    }),
  ),
];

describe.each(["legacy", "modern"] as const)(
  "tool metadata (%s era)",
  (era) => {
    let harness: McpHarness;
    let tools: Tool[];
    let byName: Map<string, Tool>;

    beforeAll(async () => {
      harness = await createHarness({ era });
      ({ tools } = await harness.client.listTools());
      byName = new Map(tools.map((tool) => [tool.name, tool]));
    });

    afterAll(async () => {
      await harness.close();
    });

    it("every action is classified", () => {
      const offenders = tools.flatMap((tool) =>
        actionsOf(tool)
          .filter(
            (action) => READ_ACTIONS.has(action) === WRITE_ACTIONS.has(action),
          )
          .map((action) => `${tool.name}:${action} is not classified`),
      );
      expect(offenders).toEqual([]);
    });

    it("no tool mixes read and write actions", () => {
      const offenders = tools
        .filter((tool) => {
          const actions = actionsOf(tool);
          return (
            actions.some((a) => READ_ACTIONS.has(a)) &&
            actions.some((a) => WRITE_ACTIONS.has(a))
          );
        })
        .map((tool) => `${tool.name} mixes reads and writes; split it`);
      expect(offenders).toEqual([]);
    });

    it("readOnlyHint is true exactly when every action reads", () => {
      const offenders = tools.flatMap((tool) => {
        const actions = actionsOf(tool);
        const readsOnly =
          actions.length === 0
            ? NO_ACTION_READ_ONLY.has(tool.name)
            : actions.every((action) => READ_ACTIONS.has(action));
        return annotationsOf(tool).readOnlyHint === readsOnly
          ? []
          : [`${tool.name}: readOnlyHint should be ${readsOnly}`];
      });
      expect(offenders).toEqual([]);
    });

    it("every _read tool is read-only, non-destructive and idempotent", () => {
      for (const tool of tools.filter((t) => t.name.endsWith("_read"))) {
        const { readOnlyHint, destructiveHint, idempotentHint } =
          annotationsOf(tool);
        expect(
          { readOnlyHint, destructiveHint, idempotentHint },
          tool.name,
        ).toEqual({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
        });
      }
    });

    it("every _read tool's description says it never changes anything", () => {
      const offenders = tools
        .filter((tool) => tool.name.endsWith("_read"))
        .filter(
          (tool) =>
            !tool.description?.startsWith("Reads ") ||
            !tool.description.includes("Never changes anything."),
        )
        .map((tool) => tool.name);
      expect(offenders).toEqual([]);
    });

    it("every _write tool is not read-only", () => {
      for (const tool of tools.filter((t) => t.name.endsWith("_write"))) {
        expect(annotationsOf(tool).readOnlyHint, tool.name).toBe(false);
      }
    });

    it("a write tool says destructiveHint: false only when every action is in ADDITIVE_ACTIONS", () => {
      const offenders = tools
        .filter(
          (tool) =>
            annotationsOf(tool).readOnlyHint !== true &&
            annotationsOf(tool).destructiveHint === false,
        )
        .flatMap((tool) => {
          const actions = actionsOf(tool);
          if (actions.length === 0) {
            return [`${tool.name} has no action enum to prove it only adds`];
          }
          return actions
            .filter(
              (action) => !ADDITIVE_ACTIONS.includes(`${tool.name}:${action}`),
            )
            .map(
              (action) =>
                `${tool.name} sets destructiveHint: false but exposes ${action}`,
            );
        });
      expect(offenders).toEqual([]);
    });

    it("openWorldHint is true exactly for OPEN_WORLD_TOOLS", () => {
      const offenders = tools
        .filter(
          (tool) =>
            (annotationsOf(tool).openWorldHint === true) !==
            OPEN_WORLD_TOOLS.has(tool.name),
        )
        .map((tool) => `${tool.name}: openWorldHint is wrong`);
      expect(offenders).toEqual([]);
    });

    it("every tool sets all four hints as booleans", () => {
      const hints = [
        "readOnlyHint",
        "destructiveHint",
        "idempotentHint",
        "openWorldHint",
      ] as const;
      const offenders = tools.flatMap((tool) =>
        hints
          .filter((hint) => typeof annotationsOf(tool)[hint] !== "boolean")
          .map((hint) => `${tool.name}: ${hint} is not set`),
      );
      expect(offenders).toEqual([]);
    });

    it("every tool has a unique title of at most 60 characters", () => {
      const offenders = tools
        .filter(
          (tool) =>
            typeof tool.title !== "string" ||
            tool.title.trim().length === 0 ||
            tool.title.length > 60,
        )
        .map((tool) => `${tool.name}: title is missing or too long`);
      expect(offenders).toEqual([]);
      const titles = tools.map((tool) => tool.title);
      expect(new Set(titles).size).toBe(titles.length);
    });

    it("every tool name ends in _read or _write, except UTILITY_TOOLS", () => {
      const offenders = tools
        .filter((tool) => !UTILITY_TOOLS.has(tool.name))
        .filter((tool) => !/_(read|write)$/.test(tool.name))
        .map((tool) => tool.name);
      expect(offenders).toEqual([]);
    });

    it("no tool's text names an action it does not offer", () => {
      const offenders = tools.flatMap((tool) => {
        const own = new Set(actionsOf(tool));
        if (own.size === 0) return [];
        const text = `${tool.description ?? ""} ${JSON.stringify(tool.inputSchema)}`;
        return [...text.matchAll(/'([A-Za-z]+)'/g)]
          .map((match) => match[1])
          .filter(
            (word) =>
              (READ_ACTIONS.has(word) || WRITE_ACTIONS.has(word)) &&
              !own.has(word),
          )
          .map((word) => `${tool.name} mentions '${word}'`);
      });
      expect([...new Set(offenders)]).toEqual([]);
    });

    it("rejects a crafted ID before any request reaches Google", async () => {
      // `{+path}` expansion keeps '/', ':' and '#', so an ID like this would
      // turn a POST read (quickPreview, entities) into a publish.
      const crafted = "2/versions/7:publish#";
      const offenders: string[] = [];
      for (const tool of tools) {
        const schema = tool.inputSchema as {
          properties?: Record<string, { type?: string; enum?: unknown[] }>;
          required?: string[];
        };
        const properties = schema.properties ?? {};
        const base: Record<string, unknown> = {};
        for (const name of schema.required ?? [])
          base[name] = properties[name]?.enum?.[0] ?? "1";
        const ids = Object.keys(properties).filter(
          (name) => name.endsWith("Id") && properties[name].type === "string",
        );
        const single = await createHarness({
          era,
          tools: modulesOf(tool.name),
        });
        for (const name of ids) {
          // The guard runs before any handler, whatever the action; the two
          // POST reads are listed because they are the reachable ones.
          const actions = (properties.action?.enum ?? [undefined]).filter(
            (action, index) =>
              index === 0 || action === "quickPreview" || action === "entities",
          );
          for (const action of actions) {
            const args = {
              ...base,
              [name]: crafted,
              ...(action ? { action } : {}),
            };
            const result = await single.client.callTool({
              name: tool.name,
              arguments: args,
            });
            if (!result.isError)
              offenders.push(`${tool.name} ${String(action)} accepted ${name}`);
          }
        }
        await single.close();
      }
      expect(offenders).toEqual([]);
      expect(api.calls.map(({ url }) => url)).toEqual([]);
    }, 30_000);

    it("REMOVED_TOOLS names only unregistered tools and registered replacements", () => {
      const removed = Object.keys(REMOVED_TOOLS);
      expect(removed.filter((name) => byName.has(name))).toEqual([]);
      expect(
        Object.values(REMOVED_TOOLS)
          .flat()
          .filter((name) => !byName.has(name)),
      ).toEqual([]);
      expect(removed.sort()).toEqual(
        [
          ...SPLIT_TOOLS.map(({ old }) => old),
          ...RENAMED_TOOLS.map(({ old }) => old),
        ].sort(),
      );
    });

    it.each(SPLIT_TOOLS)(
      "$old is split into _read and _write",
      async ({ old, read, write, args }) => {
        expect(byName.has(old), `${old} is still registered`).toBe(false);
        const readTool = byName.get(`${old}_read`);
        const writeTool = byName.get(`${old}_write`);
        expect(readTool && actionsOf(readTool)).toEqual(read);
        expect(writeTool && actionsOf(writeTool)).toEqual(write);

        const getAccessToken = vi.fn(async () => "test-access-token");
        const spy = await createHarness({
          era,
          auth: { getAccessToken },
          tools: modulesOf(`${old}_read`, `${old}_write`),
        });
        try {
          for (const [tool, actions] of [
            [`${old}_read`, write],
            [`${old}_write`, read],
          ] as const) {
            for (const action of actions) {
              const result = await spy.client.callTool({
                name: tool,
                arguments: { action, ...args },
              });
              expect(result.isError, `${tool} ${action}`).toBe(true);
              expect(JSON.stringify(result.content)).toMatch(
                /input validation error/i,
              );
            }
          }
          expect(getAccessToken).not.toHaveBeenCalled();

          expect(
            await errorText(harness, old, { action: read[0], ...args }),
          ).toMatch(new RegExp(`Tool ${old} not found`));
        } finally {
          await spy.close();
        }
      },
      30_000,
    );

    it.each(RENAMED_TOOLS)(
      "$old is renamed to $renamed",
      async ({ old, renamed, call }) => {
        expect(byName.has(old), `${old} is still registered`).toBe(false);
        expect(byName.has(renamed), `${renamed} is missing`).toBe(true);

        const result = await harness.client.callTool({
          name: renamed,
          arguments: call,
        });
        expect(result.isError ?? false, JSON.stringify(result.content)).toBe(
          false,
        );
        expect(await errorText(harness, old, call)).toMatch(
          new RegExp(`Tool ${old} not found`),
        );
      },
    );

    it("every guide line that quotes an action names a tool offering it", () => {
      // A step like "run 'sync'" with no tool sends the model to whichever
      // tool the previous step named, which after the split may be _read.
      const offenders: string[] = [];
      for (const [topic, guide] of Object.entries(GUIDES)) {
        for (const line of String(guide).split("\n")) {
          const named = [...line.matchAll(TOOL_NAME)]
            .map(([, name]) => byName.get(name))
            .filter((tool): tool is Tool => tool !== undefined);
          for (const [, action] of line.matchAll(/'([A-Za-z]+)'/g)) {
            if (!READ_ACTIONS.has(action) && !WRITE_ACTIONS.has(action))
              continue;
            if (!named.some((tool) => actionsOf(tool).includes(action))) {
              offenders.push(
                `${topic}: '${action}' with no tool offering it: ${line.slice(0, 80)}`,
              );
            }
          }
        }
      }
      expect(offenders).toEqual([]);
    });

    it("every tool name in docs and prompts is registered, and every named tool/action pair exists", () => {
      const offenders: string[] = [];
      for (const file of SCANNED_FILES) {
        // The migration table names removed tools on purpose.
        const text = readFileSync(join(REPO_ROOT, file), "utf-8").replace(
          MIGRATION_SECTION,
          "",
        );
        for (const [, name] of text.matchAll(TOOL_NAME)) {
          if (!byName.has(name) && !WORKER_ONLY_TOOLS.has(name)) {
            offenders.push(`${file}: ${name} is not a registered tool`);
          }
        }
        for (const [, name, action] of text.matchAll(TOOL_ACTION_PAIR)) {
          const tool = byName.get(name);
          if (tool && !actionsOf(tool).includes(action)) {
            offenders.push(`${file}: ${name} has no '${action}' action`);
          }
        }
      }
      expect([...new Set(offenders)]).toEqual([]);
    });
  },
);
