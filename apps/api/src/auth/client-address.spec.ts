import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createApp } from "../app.module.js";
import { readConfig } from "../config.js";

const origin = "https://folkstead.example.test";
const tunnel = { FOLKSTEAD_CLIENT_ADDRESS: "cloudflare-tunnel", FOLKSTEAD_API_HOST: "127.0.0.1" };

it.each([undefined, "0.0.0.0", "::1", "localhost"])("refuses to start in tunnel mode with API host %s", (host) => {
  expect(() => readConfig({ ...tunnel, FOLKSTEAD_API_HOST: host })).toThrow(/FOLKSTEAD_API_HOST=127\.0\.0\.1/);
});

it.each(["", "unknown"])("refuses to start with an unsupported client address setting %j", (mode) => {
  expect(() => readConfig({ FOLKSTEAD_CLIENT_ADDRESS: mode })).toThrow(/FOLKSTEAD_CLIENT_ADDRESS/);
});

async function withProductionApi(env: NodeJS.ProcessEnv, test: (url: string) => Promise<void>) {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-client-address-"));
  let runtime: Awaited<ReturnType<typeof createApp>> | undefined;
  try {
    const { config, host } = readConfig({
      NODE_ENV: "production",
      FOLKSTEAD_ORIGIN: origin,
      FOLKSTEAD_DATA_DIR: directory,
      BETTER_AUTH_SECRET: "a-folkstead-test-secret-for-client-addresses",
      FOLKSTEAD_SMTP_URL: "smtps://smtp.example.test:465",
      FOLKSTEAD_SMTP_FROM: "folkstead@example.test",
      ...env,
    });
    runtime = await createApp(config, {
      send: () => Promise.reject(new Error("Sign-in checks should not send mail")),
      close() {},
    });
    await runtime.app.listen(0, host);
    await test(await runtime.app.getUrl());
  } finally {
    await runtime?.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

async function signInStatus(url: string, headers: Record<string, string>) {
  const response = await fetch(url + "/api/auth/sign-in/username", {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify({ username: "missing-gardener", password: "long-test-password" }),
  });
  return response.status;
}

it("limits failed sign-ins by the tunnel address and ignores changes to the forwarded address", async () => {
  await withProductionApi(tunnel, async (url) => {
    for (let attempt = 0; attempt < 10; attempt++) {
      expect(await signInStatus(url, { "cf-connecting-ip": "192.0.2.1", "x-forwarded-for": "198.51.100.1" })).toBe(401);
    }
    expect(await signInStatus(url, { "cf-connecting-ip": "192.0.2.1", "x-forwarded-for": "198.51.100.2" })).toBe(429);
    expect(await signInStatus(url, { "cf-connecting-ip": "2001:db8::2", "x-forwarded-for": "198.51.100.1" })).toBe(401);
  });
});

it("refuses missing, invalid, and multi-address tunnel headers", async () => {
  await withProductionApi(tunnel, async (url) => {
    const forwarded = { "x-forwarded-for": "203.0.113.1" };
    expect(await signInStatus(url, forwarded)).toBe(400);
    for (const value of ["not-an-ip", "192.0.2.1, 192.0.2.2", "fe80::1%eth0"]) {
      expect(await signInStatus(url, { ...forwarded, "cf-connecting-ip": value })).toBe(400);
    }
  });
});

it("uses Caddy's forwarded address by default and does not require a tunnel header", async () => {
  await withProductionApi({}, async (url) => {
    for (let attempt = 0; attempt < 10; attempt++) {
      expect(await signInStatus(url, { "x-forwarded-for": "203.0.113.2" })).toBe(401);
    }
    expect(await signInStatus(url, { "x-forwarded-for": "203.0.113.2", "cf-connecting-ip": "192.0.2.1" })).toBe(429);
    expect(await signInStatus(url, { "x-forwarded-for": "203.0.113.3", "cf-connecting-ip": "192.0.2.1" })).toBe(401);
  });
});
