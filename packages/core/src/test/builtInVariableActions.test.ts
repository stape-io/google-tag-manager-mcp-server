import { describe, expect, it } from "vitest";
import {
  json,
  TEST_WORKSPACE_PATH,
  useGoogleApiStub,
} from "./googleApiStub.js";

const google = useGoogleApiStub();

const ids = { accountId: "1", containerId: "2", workspaceId: "3" };
const BUILT_IN_PATH = `/tagmanager/v2/${TEST_WORKSPACE_PATH}/built_in_variables`;

describe("gtm_built_in_variable_write revert", () => {
  it("posts to the workspace's built_in_variables:revert", async () => {
    google.respond = (): Response => json({ enabled: true });

    const { isError, text } = await google.callTool(
      "gtm_built_in_variable_write",
      { action: "revert", ...ids, type: "pageUrl" },
    );

    expect(isError).toBeFalsy();
    expect(JSON.parse(text)).toEqual({ enabled: true });
    expect(google.calls).toHaveLength(1);
    expect(google.calls[0].method).toBe("POST");
    const url = new URL(google.calls[0].url);
    expect(url.pathname).toBe(`${BUILT_IN_PATH}:revert`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ type: "pageUrl" });
  });

  it("refuses without calling Google when type is missing", async () => {
    const { isError, text } = await google.callTool(
      "gtm_built_in_variable_write",
      { action: "revert", ...ids },
    );

    expect(isError).toBe(true);
    expect(text).toContain("type is required for revert action");
    expect(google.calls).toHaveLength(0);
  });

  it("keeps a type with path characters in the query string", async () => {
    const { isError } = await google.callTool("gtm_built_in_variable_write", {
      action: "revert",
      ...ids,
      type: "a/b:c#d",
    });

    expect(isError).toBeFalsy();
    const url = new URL(google.calls[0].url);
    expect(url.pathname).toBe(`${BUILT_IN_PATH}:revert`);
    expect(url.searchParams.get("type")).toBe("a/b:c#d");
  });

  it("returns Google's error when Google rejects the revert", async () => {
    google.respond = (): Response =>
      json({ error: { code: 404, message: "Not found: type" } }, 404);

    const { isError, text } = await google.callTool(
      "gtm_built_in_variable_write",
      { action: "revert", ...ids, type: "pageUrl" },
    );

    expect(isError).toBe(true);
    expect(text).toContain("Not found: type");
  });
});

describe("gtm_built_in_variable create, list and remove requests", () => {
  it("create posts to the workspace's built_in_variables", async () => {
    await google.callTool("gtm_built_in_variable_write", {
      action: "create",
      ...ids,
      types: ["clickId", "clickUrl"],
    });

    expect(google.calls).toHaveLength(1);
    expect(google.calls[0].method).toBe("POST");
    const url = new URL(google.calls[0].url);
    expect(url.pathname).toBe(BUILT_IN_PATH);
    expect(url.searchParams.getAll("type")).toEqual(["clickId", "clickUrl"]);
  });

  it("list gets the workspace's built_in_variables", async () => {
    google.respond = (): Response =>
      json({ builtInVariable: [{ type: "pageUrl" }] });

    const { text } = await google.callTool("gtm_built_in_variable_read", {
      action: "list",
      ...ids,
    });

    expect(google.calls).toHaveLength(1);
    expect(google.calls[0].method).toBe("GET");
    expect(new URL(google.calls[0].url).pathname).toBe(BUILT_IN_PATH);
    expect(text).toContain("pageUrl");
  });

  it("remove deletes the workspace's built_in_variables", async () => {
    await google.callTool("gtm_built_in_variable_write", {
      action: "remove",
      ...ids,
      types: ["pageUrl"],
    });

    expect(google.calls).toHaveLength(1);
    expect(google.calls[0].method).toBe("DELETE");
    const url = new URL(google.calls[0].url);
    expect(url.pathname).toBe(BUILT_IN_PATH);
    expect(url.searchParams.getAll("type")).toEqual(["pageUrl"]);
  });
});
