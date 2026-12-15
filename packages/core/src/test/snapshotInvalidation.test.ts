import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ListSnapshotCache,
  type GtmSnapshotRequest,
} from "../utils/listSnapshotCache.js";
import { json, useGoogleApiStub } from "./googleApiStub.js";
import { createHarness, McpHarness } from "./mcpHarness.js";
const api = useGoogleApiStub();
const path = "accounts/1/containers/2/workspaces/3/tags";
const request = (client: string): GtmSnapshotRequest => ({
  path,
  token: `credential-${client}`,
  namespace: client,
  fresh: false,
  call: { tool: "gtm_tag_read", action: "list", callId: client },
});
afterEach(() => vi.useRealTimers());
it("invalidates every credential/client sharing a backend and bypasses reads during a write", async () => {
  const cache = new ListSnapshotCache();
  await cache.read(request("A"));
  await cache.read(request("B"));
  expect((await cache.read(request("B"))).cache).toBe("hit");
  const id = await cache.beginMutation();
  expect((await cache.read(request("B"))).cache).toBe("bypass");
  await cache.endMutation(id);
  expect((await cache.read(request("A"))).cache).toBe("miss");
  expect((await cache.read(request("B"))).cache).toBe("miss");
  expect(api.calls).toHaveLength(5);
});
it("recovers cache reuse after a lost mutation end's 120-second lease expires", async () => {
  vi.useFakeTimers({ now: 0 });
  const cache = new ListSnapshotCache();
  await cache.beginMutation("lost-end");
  expect((await cache.read(request("B"))).cache).toBe("bypass");
  await vi.advanceTimersByTimeAsync(119_999);
  expect((await cache.read(request("B"))).cache).toBe("bypass");
  await vi.advanceTimersByTimeAsync(1);
  expect((await cache.read(request("B"))).cache).toBe("miss");
  expect((await cache.read(request("B"))).cache).toBe("hit");
  expect(api.calls).toHaveLength(3);
});

describe("quickPreview", () => {
  const listArgs = {
    action: "list",
    accountId: "1",
    containerId: "2",
    workspaceId: "3",
  };
  const previewArgs = { ...listArgs, action: "quickPreview" };
  const isTagList = (call: { method: string; url: string }): boolean =>
    call.method === "GET" && new URL(call.url).pathname.endsWith("/tags");
  const isPreview = (call: { method: string; url: string }): boolean =>
    call.method === "POST" && call.url.includes(":quick_preview");
  let harness: McpHarness | undefined;
  afterEach(async () => {
    await harness?.close();
    harness = undefined;
  });

  it("through gtm_workspace_read leaves later tag lists correct", async () => {
    let tags = [{ tagId: "1", name: "before" }];
    api.respond = (call): Response =>
      isTagList(call) ? json({ tag: tags }) : json({});
    harness = await createHarness();
    await harness.client.callTool({
      name: "gtm_tag_read",
      arguments: listArgs,
    });
    tags = [{ tagId: "1", name: "after" }];

    const preview = await harness.client.callTool({
      name: "gtm_workspace_read",
      arguments: previewArgs,
    });
    expect(preview.isError ?? false).toBe(false);
    const second = await harness.client.callTool({
      name: "gtm_tag_read",
      arguments: listArgs,
    });

    expect((second.content as { text: string }[])[0].text).toContain("after");
    expect(api.calls.filter(isTagList)).toHaveLength(2);
  });

  it("reaches Google on every call", async () => {
    harness = await createHarness();
    await harness.client.callTool({
      name: "gtm_tag_write",
      arguments: {
        ...listArgs,
        action: "update",
        tagId: "1",
        fingerprint: "f",
        createOrUpdateConfig: { name: "edited", type: "html" },
      },
    });
    for (let index = 0; index < 2; index++)
      await harness.client.callTool({
        name: "gtm_workspace_read",
        arguments: previewArgs,
      });

    const put = api.calls.findIndex((call) => call.method === "PUT");
    expect(put).toBeGreaterThanOrEqual(0);
    expect(api.calls.slice(put + 1).filter(isPreview)).toHaveLength(2);
  });
});
