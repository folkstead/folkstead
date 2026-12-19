import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import { assertOrdinaryStorage, demoStorage, hostedDemoStorage } from "./demo/storage.js";

const port = z.coerce.number().int().min(1).max(65_535);

export interface AppConfig {
  origin: string;
  secret: string;
  databasePath: string;
  local: boolean;
  clientAddress?: "cloudflare-tunnel";
  /** Exact WebView origins of the native app that may make credentialed cross-origin calls. */
  nativeOrigins: readonly string[];
  /** Lowercase emails of verified platform accounts that may review sole-owner reports. */
  staffEmails: readonly string[];
  demo?: { cookiePrefix: string };
  webPush?: "web" | "synthetic";
  /** How long a Yes waits before it becomes a Community Chat notice. Tests shorten it; production keeps the default. */
  attendanceNoticeDelayMs?: number;
}

export function demoPasskeyOrigin(config: AppConfig) {
  if (!config.local || !config.demo) return undefined;
  const origin = new URL(config.origin);
  if (origin.hostname !== "127.0.0.1") return undefined;
  origin.hostname = "localhost";
  return origin.origin;
}

const releaseNativeOrigin = "https://android.folkstead.app";
const debugNativeOrigin = "http://localhost";

function readNativeOrigins(value: string | undefined, local: boolean): string[] {
  if (value === undefined || value.trim() === "") return [];
  const allowed = local ? [releaseNativeOrigin, debugNativeOrigin] : [releaseNativeOrigin];
  const origins = value.split(",").map((entry) => entry.trim());
  for (const origin of origins) {
    if (!allowed.includes(origin)) {
      throw new Error("FOLKSTEAD_NATIVE_ORIGINS must list only " + allowed.join(" or ") + ".");
    }
  }
  return [...new Set(origins)];
}

function readStaffEmails(value: string | undefined): string[] {
  if (value === undefined || value.trim() === "") return [];
  const emails = value.split(",").map((entry) => entry.trim().toLowerCase());
  if (!emails.every((entry) => z.email().safeParse(entry).success)) {
    throw new Error("FOLKSTEAD_STAFF_EMAILS must be a comma-separated list of email addresses.");
  }
  return [...new Set(emails)];
}

export function readConfig(env: NodeJS.ProcessEnv) {
  const local = env.NODE_ENV !== "production";
  const clientAddress = env.FOLKSTEAD_CLIENT_ADDRESS;
  if (clientAddress !== undefined && clientAddress !== "cloudflare-tunnel") {
    throw new Error("FOLKSTEAD_CLIENT_ADDRESS must be cloudflare-tunnel or unset.");
  }
  if (clientAddress === "cloudflare-tunnel" && env.FOLKSTEAD_API_HOST !== "127.0.0.1") {
    throw new Error("FOLKSTEAD_CLIENT_ADDRESS=cloudflare-tunnel requires FOLKSTEAD_API_HOST=127.0.0.1.");
  }
  const apiPort = port.parse(env.FOLKSTEAD_API_PORT ?? 3001);
  const webPort = port.parse(env.FOLKSTEAD_WEB_PORT ?? 5173);
  const configuredUrl = new URL(env.FOLKSTEAD_ORIGIN ?? (local ? "http://127.0.0.1:" + webPort : ""));
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(configuredUrl.hostname);
  const validProtocol = local
    ? loopback && configuredUrl.protocol === "http:"
    : configuredUrl.protocol === "https:";
  if (!validProtocol || configuredUrl.href !== configuredUrl.origin + "/") {
    throw new Error("Set FOLKSTEAD_ORIGIN to the browser origin using HTTPS in production or HTTP loopback for development.");
  }
  const secret = z.string().min(32).parse(env.BETTER_AUTH_SECRET ?? (local ? randomBytes(32).toString("hex") : undefined));
  const demoEnabled = env.FOLKSTEAD_DEMO === "1";
  let demo: ReturnType<typeof demoStorage> | undefined;
  if (demoEnabled && local) {
    if (env.FOLKSTEAD_DATA_DIR !== undefined) {
      throw new Error("Local demo mode uses its checkout-owned storage; omit FOLKSTEAD_DATA_DIR");
    }
    demo = demoStorage();
  } else if (demoEnabled) {
    // The public hosted demo: anyone can reset its data, so it only claims an
    // explicitly configured directory that is empty or already marked as demo data.
    if (!env.FOLKSTEAD_DATA_DIR) throw new Error("The hosted demo requires an explicit FOLKSTEAD_DATA_DIR");
    demo = hostedDemoStorage(env.FOLKSTEAD_DATA_DIR);
  }
  const dataDirectory = demo?.directory ?? resolve(env.FOLKSTEAD_DATA_DIR ?? ".folkstead");
  if (!demo) assertOrdinaryStorage(dataDirectory);
  const config: AppConfig = {
    origin: configuredUrl.origin,
    local,
    ...(clientAddress === undefined ? {} : { clientAddress }),
    nativeOrigins: readNativeOrigins(env.FOLKSTEAD_NATIVE_ORIGINS, local),
    staffEmails: readStaffEmails(env.FOLKSTEAD_STAFF_EMAILS),
    ...(demo ? { demo: { cookiePrefix: demo.cookiePrefix } } : {}),
    ...(local && (demo || env.FOLKSTEAD_WEB_PUSH === "1") ? { webPush: "synthetic" }
      : !local && !demo && env.FOLKSTEAD_WEB_PUSH === "1" ? { webPush: "web" } : {}),
    secret,
    databasePath: resolve(dataDirectory, "folkstead.sqlite"),
  };

  // Development and demo mail stays in the in-process test inbox.
  const mail = local || demo ? undefined : {
    url: z.url({ protocol: /^smtps$/ }).parse(env.FOLKSTEAD_SMTP_URL),
    from: z.email().parse(env.FOLKSTEAD_SMTP_FROM),
  };
  return {
    config,
    apiPort,
    mail,
    dataDirectory,
    host: local ? "127.0.0.1" : env.FOLKSTEAD_API_HOST ?? "127.0.0.1",
  };
}
