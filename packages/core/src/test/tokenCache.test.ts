import { afterEach, describe, expect, it, vi } from "vitest";
import { requestGoogleToken } from "../auth/tokenCache.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("requestGoogleToken", () => {
  it("gives up when the token endpoint stalls", async () => {
    const deadline = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(deadline.signal);
    // A server that accepts the request and never answers; only abort ends it.
    vi.stubGlobal(
      "fetch",
      (_url: string, init?: RequestInit): Promise<Response> =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );

    const pending = requestGoogleToken("https://example.test/token", {
      grant_type: "refresh_token",
    });
    expect(timeout).toHaveBeenCalledWith(10_000);
    deadline.abort();

    await expect(pending).rejects.toThrow("aborted");
  });
});
