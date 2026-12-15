import { describe, expect, it } from "vitest";
import { findUnsafeGtmId } from "../utils/gtmIdGuard.js";

describe("findUnsafeGtmId", () => {
  it("accepts numeric, temporary and public IDs", () => {
    expect(
      findUnsafeGtmId({
        accountId: "6227549546",
        containerId: "327966160",
        tagId: "new_1",
        destinationId: "AW-123456789",
      }),
    ).toBeUndefined();
  });

  it.each(["2/versions/7:publish#", "..", "3:sync", "1?x=1", "1 2", ""])(
    "rejects %j as a top-level ID",
    (id) => {
      expect(findUnsafeGtmId({ action: "get", workspaceId: id })).toBe(
        "workspaceId",
      );
    },
  );

  it("rejects an unsafe ID in an ID array", () => {
    expect(findUnsafeGtmId({ tagId: ["5", "6/x"] })).toBe("tagId");
  });

  it("rejects an unsafe ID inside an action config that feeds a path", () => {
    expect(
      findUnsafeGtmId({
        accountId: "1",
        combineConfig: { fromContainerId: "2/versions/7:publish#" },
      }),
    ).toBe("combineConfig.fromContainerId");
  });

  it("leaves resource bodies alone: they go into the request body", () => {
    expect(
      findUnsafeGtmId({
        accountId: "1",
        createOrUpdateConfig: { parentFolderId: "anything/at:all" },
        changes: [{ entity: { tag: { tagId: "x/y" } } }],
      }),
    ).toBeUndefined();
  });
});
