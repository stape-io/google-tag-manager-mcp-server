import { afterEach, expect, it, vi } from "vitest";
import { isShutDown } from "../utils/hostNotice";
import { wranglerConfig as config } from "./wranglerConfig";

afterEach(() => vi.useRealTimers());

// Only the default env deploys the old host. A named env that turned the
// notice on would announce the shutdown, and later stop every tool, on a
// host that isn't shutting down.
it("shows the host notice from the default env only", () => {
  expect(config.vars?.SHOW_HOST_NOTICE).toBe("true");

  for (const [name, env] of Object.entries(config.env)) {
    expect(env.vars?.SHOW_HOST_NOTICE, name).not.toBe("true");
  }
});

it("keeps the snapshot rollout flags alongside the host notice flags", () => {
  expect(config.vars?.GTM_SNAPSHOT_CACHE_ENABLED).toBe("true");
  expect(config.env.dev.vars?.GTM_SNAPSHOT_CACHE_ENABLED).toBe("true");
  expect(config.env.io.vars?.GTM_SNAPSHOT_CACHE_ENABLED).toBe("true");
});

it("schedules both production hosts against the shared quota project", () => {
  for (const vars of [config.vars, config.env.io.vars]) {
    expect(vars?.GTM_REQUEST_SCHEDULER_ENABLED).toBe("true");
    expect(vars?.GTM_QUOTA_PROJECT_ID).toBe("gtm-mcp");
  }
});

it("keeps active production hosts within the hosted budget at the December 1 cutover", () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 1), toFake: ["Date"] });
  const perMinute = [config.vars, config.env.io.vars]
    .filter((vars) => !isShutDown(vars ?? {}))
    .reduce(
      (total, vars) => total + 60_000 / Number(vars?.GTM_REQUEST_INTERVAL_MS),
      0,
    );
  expect(perMinute).toBeLessThanOrEqual(48);
});
