import { readFileSync } from "node:fs";
import ts from "typescript";

type WranglerVars = Pick<
  Env,
  | "SHOW_HOST_NOTICE"
  | "GTM_SNAPSHOT_CACHE_ENABLED"
  | "GTM_REQUEST_SCHEDULER_ENABLED"
  | "GTM_QUOTA_PROJECT_ID"
  | "GTM_REQUEST_INTERVAL_MS"
  | "GTM_REQUEST_MAX_PENDING"
>;

type WranglerConfig = {
  vars?: WranglerVars;
  env: Record<string, { vars?: WranglerVars }>;
};

const { config, error } = ts.parseConfigFileTextToJson(
  "wrangler.jsonc",
  readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8"),
);

if (error) {
  throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
}

export const wranglerConfig = config as WranglerConfig;
