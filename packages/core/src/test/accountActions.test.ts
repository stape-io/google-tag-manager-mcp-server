import { describe, expect, it } from "vitest";
import { FetchCall, json, useGoogleApiStub } from "./googleApiStub.js";

const google = useGoogleApiStub();

const pageTokens = (): (string | null)[] =>
  google.calls.map(({ url }) => new URL(url).searchParams.get("pageToken"));

const firstPageThen =
  (second: () => Response) =>
  ({ url }: FetchCall): Response =>
    new URL(url).searchParams.get("pageToken")
      ? second()
      : json({ account: [{ accountId: "1" }], nextPageToken: "p2" });

describe("gtm_account_read list", () => {
  it("returns the accounts of every page", async () => {
    google.respond = firstPageThen(() =>
      json({ account: [{ accountId: "2" }] }),
    );

    const { isError, text } = await google.callTool("gtm_account_read", {
      action: "list",
    });

    expect(isError, text).toBeFalsy();
    expect(JSON.parse(text)).toMatchObject({
      data: [{ accountId: "1" }, { accountId: "2" }],
      pagination: { totalItems: 2, hasNextPage: false },
    });
    expect(pageTokens()).toEqual([null, "p2"]);
  });

  it("makes one request when there is one page", async () => {
    google.respond = (): Response => json({ account: [{ accountId: "1" }] });

    const { text } = await google.callTool("gtm_account_read", {
      action: "list",
    });

    expect(JSON.parse(text).data).toEqual([{ accountId: "1" }]);
    expect(pageTokens()).toEqual([null]);
  });

  it("returns an empty list when Google returns no accounts", async () => {
    const { isError, text } = await google.callTool("gtm_account_read", {
      action: "list",
    });

    expect(isError, text).toBeFalsy();
    expect(JSON.parse(text)).toMatchObject({
      data: [],
      pagination: { totalItems: 0, hasNextPage: false },
    });
  });

  it.each([
    ["the first 50 by default", {}, 1, 50, 2],
    ["the rest on the last page", { page: 3 }, 101, 20, null],
    ["itemsPerPage accounts", { page: 2, itemsPerPage: 10 }, 11, 10, 3],
  ])(
    "returns %s of 120 accounts",
    async (_case, paging, firstId, returned, nextPage) => {
      const accounts = Array.from({ length: 120 }, (_, i) => ({
        accountId: String(i + 1),
      }));
      google.respond = ({ url }): Response =>
        new URL(url).searchParams.get("pageToken")
          ? json({ account: accounts.slice(70) })
          : json({ account: accounts.slice(0, 70), nextPageToken: "p2" });

      const { isError, text } = await google.callTool("gtm_account_read", {
        action: "list",
        ...paging,
      });

      expect(isError, text).toBeFalsy();
      const { data, pagination } = JSON.parse(text);
      expect(data[0]).toEqual({ accountId: String(firstId) });
      expect(data).toHaveLength(returned);
      expect(pagination).toMatchObject({ totalItems: 120, nextPage });
    },
  );

  it.each([{ page: 1.5 }, { itemsPerPage: 2.5 }])(
    "refuses %o, which would skip accounts",
    async (paging) => {
      const { isError, text } = await google.callTool("gtm_account_read", {
        action: "list",
        ...paging,
      });

      expect(isError).toBe(true);
      expect(text).toContain("Input validation error");
      expect(google.calls).toHaveLength(0);
    },
  );

  it("stops with an error when Google repeats a page token", async () => {
    google.respond = (): Response => {
      // Keeps a missing guard from looping until the test times out.
      if (google.calls.length > 5) return json({});
      return json({ account: [{ accountId: "1" }], nextPageToken: "p2" });
    };

    const { isError, text } = await google.callTool("gtm_account_read", {
      action: "list",
    });

    expect(isError).toBe(true);
    expect(text).toContain("Google returned a repeated pagination token.");
    expect(pageTokens()).toEqual([null, "p2"]);
  });

  it("returns an error, not a partial list, when a later page fails", async () => {
    google.respond = firstPageThen(() =>
      json({ error: { code: 403, message: "Page two denied" } }, 403),
    );

    const { isError, text } = await google.callTool("gtm_account_read", {
      action: "list",
    });

    expect(isError).toBe(true);
    expect(text).toContain("Page two denied");
    expect(text).not.toContain('"accountId"');
  });
});
