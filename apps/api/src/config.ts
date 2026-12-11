import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import { assertOrdinaryStorage, demoStorage } from "./demo/storage.js";

export const APP_CONFIG = Symbol("app-config");

const port = z.coerce.number().int().min(1).max(65_535);

export interface AppConfig {
  origin: string;
  secret: string;
  databasePath: string;
  local: boolean;
  demo?: { cookiePrefix: string };
}

export function readConfig(env: NodeJS.ProcessEnv) {
  const local = env.NODE_ENV !== "production";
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
  const demoEnabled = env.FOLKSTEAD_DEMO === "1";
  if (demoEnabled && (!local || env.FOLKSTEAD_DATA_DIR !== undefined)) {
    throw new Error("Demo mode requires development and its checkout-owned storage; omit FOLKSTEAD_DATA_DIR");
  }
  const demo = demoEnabled ? demoStorage() : undefined;
  const dataDirectory = demo?.directory ?? resolve(env.FOLKSTEAD_DATA_DIR ?? ".folkstead");
  if (!demo) assertOrdinaryStorage(dataDirectory);
  const config: AppConfig = {
    origin: configuredUrl.origin,
    local,
    ...(demo ? { demo: { cookiePrefix: demo.cookiePrefix } } : {}),
    secret: z.string().min(32).parse(env.BETTER_AUTH_SECRET ?? (local ? randomBytes(32).toString("hex") : undefined)),
    databasePath: resolve(dataDirectory, "folkstead.sqlite"),
  };

  const mail = local ? undefined : {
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
