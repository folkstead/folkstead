import { createHash, ECDH } from "node:crypto";
import { request } from "node:https";
import { generateRequestDetails, generateVAPIDKeys } from "web-push";
import type { RequestDetails } from "web-push";
import type { NotificationSubscription } from "#contracts/notifications";

export interface PushIdentity {
  publicKey: string;
  privateKey: string;
}

export interface PushDelivery {
  device: { endpoint: string; p256dh: string; auth: string };
  identity: PushIdentity;
  id: string;
  payload: { deviceId: string; messageId: string; tag: string; timingRevision: number; kind?: "quick-invite" | "chat" | "daily-check-in" | "meetup" | "test" };
  ttl: number;
}

export interface PushResult { status: number; retryAfter?: string }
export type PushProvider = (delivery: PushDelivery) => Promise<PushResult>;

export const syntheticPushProvider: PushProvider = () => Promise.resolve({ status: 201 });
export const generatePushIdentity = generateVAPIDKeys;

export function allowedPushEndpoint(value: string): boolean {
  const url = URL.parse(value);
  if (!url || url.href !== value || url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return false;
  const { hostname, pathname } = url;
  if (hostname === "fcm.googleapis.com") return /^\/(?:wp|fcm\/send)\/.+/.test(pathname);
  if (hostname === "updates.push.services.mozilla.com") return /^\/wpush\/.+/.test(pathname);
  if (/^[a-z0-9-]+\.push\.apple\.com$/.test(hostname)) return pathname !== "/";
  return /^[a-z0-9-]+\.notify\.windows\.com$/.test(hostname) && pathname === "/w/";
}

export function validSubscription(subscription: NotificationSubscription): boolean {
  if (!allowedPushEndpoint(subscription.endpoint) || (subscription.expirationTime != null && subscription.expirationTime <= Date.now())) return false;
  try {
    const p256dh = Buffer.from(subscription.keys.p256dh, "base64url");
    const auth = Buffer.from(subscription.keys.auth, "base64url");
    if (p256dh[0] !== 4 || p256dh.toString("base64url") !== subscription.keys.p256dh || auth.toString("base64url") !== subscription.keys.auth) return false;
    ECDH.convertKey(p256dh, "prime256v1");
    return true;
  } catch {
    return false;
  }
}

export function webPushProvider(subject: string): PushProvider {
  return ({ device, identity, id, payload, ttl }) => {
    if (payload.kind === "test" || !allowedPushEndpoint(device.endpoint)) return Promise.resolve({ status: 400 });
    let details: RequestDetails;
    try {
      details = generateRequestDetails({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(payload), {
        TTL: ttl,
        topic: createHash("sha256").update(id).digest("base64url").slice(0, 32),
        vapidDetails: { ...identity, subject },
      });
    } catch {
      return Promise.resolve({ status: 400 });
    }
    // HTTPS only, no redirect following, and a shorter deadline than the queue lease. The service firewall denies non-public IPs.
    return new Promise((resolve) => {
      const outgoing = request(details.endpoint, { method: details.method, headers: details.headers, family: 4, signal: AbortSignal.timeout(10_000) }, (response) => {
        const retryAfter = response.headers["retry-after"];
        response.resume();
        resolve({ status: response.statusCode ?? 0, ...(retryAfter === undefined ? {} : { retryAfter }) });
      });
      outgoing.on("error", () => resolve({ status: 0 }));
      outgoing.end(details.body ?? undefined);
    });
  };
}
