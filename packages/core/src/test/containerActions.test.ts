import { describe, expect, it } from "vitest";
import { json, useGoogleApiStub } from "./googleApiStub.js";

const google = useGoogleApiStub();

const LOOKUP_PATH = "/tagmanager/v2/accounts/containers:lookup";

const lookupRequest = (): {
  method: string;
  pathname: string;
  params: Record<string, string>;
} => {
  expect(google.calls).toHaveLength(1);
  const url = new URL(google.calls[0].url);
  return {
    method: google.calls[0].method,
    pathname: url.pathname,
    params: Object.fromEntries(url.searchParams),
  };
};

describe("gtm_container_read lookup", () => {
  it("finds a container by GTM ID without an accountId", async () => {
    const container = {
      accountId: "1",
      containerId: "2",
      publicId: "GTM-ABC123",
    };
    google.respond = (): Response => json(container);

    const { isError, text } = await google.callTool("gtm_container_read", {
      action: "lookup",
      tagId: "GTM-ABC123",
    });

    expect(isError, text).toBeFalsy();
    expect(JSON.parse(text)).toEqual(container);
    expect(lookupRequest()).toEqual({
      method: "GET",
      pathname: LOOKUP_PATH,
      params: { tagId: "GTM-ABC123" },
    });
  });

  it("still finds a container by destination ID", async () => {
    const { isError, text } = await google.callTool("gtm_container_read", {
      action: "lookup",
      accountId: "1",
      destinationId: "AW-123456789",
    });

    expect(isError, text).toBeFalsy();
    expect(lookupRequest()).toEqual({
      method: "GET",
      pathname: LOOKUP_PATH,
      params: { destinationId: "AW-123456789" },
    });
  });

  it("treats an empty destinationId as absent", async () => {
    const { isError, text } = await google.callTool("gtm_container_read", {
      action: "lookup",
      tagId: "GTM-ABC123",
      destinationId: "",
    });

    expect(isError, text).toBeFalsy();
    expect(lookupRequest().params).toEqual({ tagId: "GTM-ABC123" });
  });

  it("uppercases a GTM ID, because Google matches it case-sensitively", async () => {
    const { isError, text } = await google.callTool("gtm_container_read", {
      action: "lookup",
      tagId: "gtm-abc123",
    });

    expect(isError, text).toBeFalsy();
    expect(lookupRequest().params).toEqual({ tagId: "GTM-ABC123" });
  });

  it.each([
    ["neither ID", {}],
    ["both IDs", { tagId: "GTM-ABC123", destinationId: "AW-123456789" }],
    ["two empty IDs", { tagId: "", destinationId: "" }],
  ])("refuses %s without calling Google", async (_case, ids) => {
    const { isError, text } = await google.callTool("gtm_container_read", {
      action: "lookup",
      ...ids,
    });

    expect(isError).toBe(true);
    expect(text).toContain("lookup needs exactly one of tagId");
    expect(google.calls).toHaveLength(0);
  });

  it.each(["GTM-ABC123", "gtm-abc123"])(
    "points %s to tagId when it is sent as destinationId",
    async (destinationId) => {
      const { isError, text } = await google.callTool("gtm_container_read", {
        action: "lookup",
        destinationId,
      });

      expect(isError).toBe(true);
      expect(text).toContain(`${destinationId} is a GTM ID; pass it as tagId`);
      expect(google.calls).toHaveLength(0);
    },
  );

  it("returns Google's error for an unknown GTM ID", async () => {
    google.respond = (): Response =>
      json(
        { error: { code: 404, message: "Not found or permission denied." } },
        404,
      );

    const { isError, text } = await google.callTool("gtm_container_read", {
      action: "lookup",
      tagId: "GTM-ZZZZ0000",
    });

    expect(isError).toBe(true);
    expect(text).toContain("Not found or permission denied.");
  });
});

describe("gtm_container_read without schema-required accountId", () => {
  it.each(["get", "list", "snippet"])(
    "%s still needs an accountId",
    async (action) => {
      const { isError, text } = await google.callTool("gtm_container_read", {
        action,
        containerId: "2",
      });

      expect(isError).toBe(true);
      expect(text).toContain(`accountId is required for ${action} action`);
      expect(google.calls).toHaveLength(0);
    },
  );

  // The registry-wide crafted-ID test fills in only required arguments, so
  // here it would stop at the missing accountId. The field name in the error
  // proves the ID pattern did the rejecting.
  const crafted = "2/versions/7:publish#";
  it.each([
    ["accountId", { action: "list", accountId: crafted }],
    ["containerId", { action: "get", accountId: "1", containerId: crafted }],
    ["tagId", { action: "lookup", tagId: crafted }],
    ["destinationId", { action: "lookup", destinationId: crafted }],
  ])("rejects a crafted %s", async (field, args) => {
    const { isError, text } = await google.callTool("gtm_container_read", args);

    expect(isError).toBe(true);
    expect(text).toContain(`${field}: Invalid string: must match pattern`);
    expect(google.calls).toHaveLength(0);
  });
});
