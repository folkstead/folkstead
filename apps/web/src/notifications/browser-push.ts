import { notificationDeviceSchema, notificationKeySchema } from "@folkstead/contracts/notifications";
import { api, ApiError, isNative, jsonPost } from "#platform/web";

const workerPath = "/notification-worker.js";
export const pushDevicePath = "/api/notifications/device";

interface AvailablePush {
  availability: "available";
  registration: ServiceWorkerRegistration;
  publicKey: string;
  subscription: PushSubscription | null;
  on: boolean;
}

export function browserPushAvailability() {
  if (isNative) return "android";
  const ios = /iPad|iPhone|iPod/i.test(navigator.userAgent) || (/Mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || ("standalone" in navigator && navigator.standalone === true);
  if (ios && !installed) return "ios";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return Notification.permission === "denied" ? "blocked" : "available";
}

export async function currentPushSubscription() {
  if (browserPushAvailability() !== "available" || Notification.permission !== "granted") return undefined;
  const registration = await navigator.serviceWorker.getRegistration(workerPath);
  return registration?.pushManager.getSubscription();
}

async function confirmedSubscription(subscription: PushSubscription | null | undefined, signal: AbortSignal) {
  if (!subscription) return null;
  const { on } = await api(`${pushDevicePath}/status`, notificationDeviceSchema, { ...jsonPost({ endpoint: subscription.endpoint }), signal });
  signal.throwIfAborted();
  if (on) return subscription;
  // The browser retires its local subscription. The earlier server registration stays protected by its session.
  await subscription.unsubscribe();
  return null;
}

export async function reconcileBrowserPush(signal: AbortSignal) {
  await confirmedSubscription(await currentPushSubscription(), signal);
}

async function registerWorker(signal: AbortSignal) {
  signal.throwIfAborted();
  await navigator.serviceWorker.register(workerPath, { type: "module" });
  signal.throwIfAborted();
  return new Promise<ServiceWorkerRegistration>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => { cleanup(); reject(new Error("Notification worker setup was interrupted")); };
    const timer = window.setTimeout(abort, 10_000);
    signal.addEventListener("abort", abort, { once: true });
    void navigator.serviceWorker.ready.then((registration) => {
      cleanup();
      resolve(registration);
    });
  });
}

type UnavailablePush = { availability: Exclude<ReturnType<typeof browserPushAvailability>, "available"> };

export async function loadBrowserPush(signal: AbortSignal): Promise<AvailablePush | UnavailablePush> {
  const availability = browserPushAvailability();
  if (availability !== "available") return { availability };
  const [registration, { publicKey }] = await Promise.all([
    registerWorker(signal), api("/api/notifications/key", notificationKeySchema, { signal }),
  ]);
  const subscription = await confirmedSubscription(await registration.pushManager.getSubscription(), signal);
  return { availability, registration, publicKey, subscription, on: subscription !== null };
}

export async function turnPushOn(current: AvailablePush) {
  const subscribe = () => current.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: current.publicKey });
  const save = (subscription: PushSubscription) => api(pushDevicePath, notificationDeviceSchema, {
    ...jsonPost(subscription.toJSON()), method: "PUT",
  });
  // Call subscribe directly from the switch gesture so the browser can ask for permission.
  let subscription: PushSubscription;
  try {
    subscription = current.subscription ?? await subscribe();
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") return false;
    throw error;
  }
  try {
    await save(subscription);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "PUSH_SUBSCRIPTION_IN_USE") throw error;
    // A different sign-in may still own the old browser endpoint. Get a new endpoint without transferring its registration.
    await subscription.unsubscribe();
    await save(await subscribe());
  }
  return true;
}

export async function turnPushOff(current: AvailablePush) {
  const subscription = current.subscription ?? await current.registration.pushManager.getSubscription();
  if (!subscription) return;
  await api(pushDevicePath, notificationDeviceSchema, { ...jsonPost({ endpoint: subscription.endpoint }), method: "DELETE" });
  await subscription.unsubscribe().catch(() => undefined);
}
