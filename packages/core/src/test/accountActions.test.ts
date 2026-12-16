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
    expect(JSON.parse(text)).toEqual({
      account: [{ accountId: "1" }, { accountId: "2" }],
    });
    expect(pageTokens()).toEqual([null, "p2"]);
  });

  it("makes one request when there is one page", async () => {
    google.respond = (): Response => json({ account: [{ accountId: "1" }] });

    const { text } = await google.callTool("gtm_account_read", {
      action: "list",
    });

    expect(JSON.parse(text)).toEqual({ account: [{ accountId: "1" }] });
    expect(pageTokens()).toEqual([null]);
  });

  it("returns an empty list when Google returns no accounts", async () => {
    const { isError, text } = await google.callTool("gtm_account_read", {
      action: "list",
    });

    expect(isError, text).toBeFalsy();
    expect(JSON.parse(text)).toEqual({ account: [] });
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
