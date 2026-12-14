/// <reference lib="webworker" />

import { isDirectNotificationPath, isNotificationId, isQuickInviteNotificationPath } from "@folkstead/contracts/notification-path";

interface Target { deviceId: string; messageId: string; timingRevision?: number; kind?: "quick-invite" }
interface Alert { path: string; title: string; body: string }
/** False means the server denied the current session or message. Undefined means it could not be reached. */
type Lookup = (target: Target) => Promise<Alert | false | undefined>;

function targetFrom(value: unknown): Target | undefined {
  if (!value || typeof value !== "object" || !("deviceId" in value) || !("messageId" in value)) return;
  if (!isNotificationId(value.deviceId) || !isNotificationId(value.messageId)) return;
  const { deviceId, messageId } = value;
  const kind = "kind" in value ? value.kind : undefined;
  if (kind !== undefined && kind !== "quick-invite") return;
  const timingRevision = "timingRevision" in value ? value.timingRevision : undefined;
  if (typeof timingRevision === "number" && Number.isSafeInteger(timingRevision) && timingRevision >= 0) {
    return { deviceId, messageId, timingRevision, ...(kind ? { kind } : {}) };
  }
  if (timingRevision === undefined && kind === undefined) return { deviceId, messageId };
}

function addressFor(target: Target, path: unknown): path is string {
  return target.kind === "quick-invite" ? isQuickInviteNotificationPath(path) : isDirectNotificationPath(path);
}

async function checkAlert(target: Target) {
  const { deviceId, messageId, kind, timingRevision } = target;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_000);
  try {
    const query = new URLSearchParams({ timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (timingRevision !== undefined) query.set("timingRevision", String(timingRevision));
    const response = await fetch(`/api/notifications/device/${deviceId}/${kind ? "quick-invites" : "messages"}/${messageId}?${query}`, {
      cache: "no-store", credentials: "same-origin", redirect: "error", signal: controller.signal,
    });
    if (response.status >= 400 && response.status < 500) return false;
    if (!response.ok) return;
    const data: unknown = await response.json();
    if (data && typeof data === "object" && "path" in data && "title" in data && "body" in data &&
      addressFor(target, data.path) && typeof data.title === "string" && typeof data.body === "string") {
      return { path: data.path, title: data.title, body: data.body };
    }
  } catch {
    // The session or its timing may have changed since this push was sent.
  } finally {
    clearTimeout(timer);
  }
  return undefined;
}

export async function notificationToShow(input: unknown, lookup: Lookup, focused: (path: string) => Promise<boolean>) {
  const target = targetFrom(input);
  if (!target || !input || typeof input !== "object" || !("tag" in input) || !isNotificationId(input.tag)) return;
  const alert = await lookup(target);
  if (!alert || !addressFor(target, alert.path) || await focused(alert.path)) return;
  return { title: alert.title, body: alert.body, data: target, tag: input.tag };
}

export async function notificationDestination(input: unknown, lookup: Lookup) {
  if (input === null) return "/";
  const target = targetFrom(input);
  if (!target) return;
  const alert = await lookup(target);
  if (alert === false) return;
  if (!alert) return "/";
  return addressFor(target, alert.path) ? alert.path : undefined;
}

function installWorker(worker: ServiceWorkerGlobalScope) {
  const windows = () => worker.clients.matchAll({ type: "window", includeUncontrolled: true });

  worker.addEventListener("push", (event) => {
    event.waitUntil((async () => {
      let input: unknown;
      try {
        input = event.data?.json();
      } catch {
        return;
      }
      const notice = await notificationToShow(input, checkAlert, async (path) => (await windows()).some((client) => {
        const current = new URL(client.url);
        return client.focused && client.visibilityState === "visible" && current.origin === worker.location.origin && current.pathname === path;
      }));
      if (notice) {
        const { title, ...options } = notice;
        await worker.registration.showNotification(title, { ...options, icon: "/icons/folkstead-192.png" });
      }
    })());
  });

  worker.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil((async () => {
      const path = await notificationDestination(event.notification.data, checkAlert);
      if (!path) return;
      const destination = new URL(path, worker.location.origin).href;
      const clients = await windows();
      const existing = clients.find((client) => client.url === destination);
      if (existing) {
        await existing.focus();
        return;
      }
      const app = clients.find((client) => new URL(client.url).origin === worker.location.origin);
      const opened = await app?.navigate(destination).catch(() => null);
      if (opened) await opened.focus();
      else await worker.clients.openWindow(destination);
    })());
  });
}

if (typeof ServiceWorkerGlobalScope !== "undefined" && self instanceof ServiceWorkerGlobalScope) installWorker(self);
