import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { withAccountQuery } from "./account";
import { isNativeOrigin, nativeBackAction, nativeUrls } from "./native-urls";

declare global {
  // Declared here rather than in a separate .d.ts so that every program that includes this file sees it, including the
  // lint programs of libraries that import it.
  interface ImportMetaEnv {
    /** The backend origin of a `native-debug` build; unset in every other build. Defined by apps/web/vite.config.ts. */
    readonly FOLKSTEAD_NATIVE_BACKEND?: string;
  }
}

/** True inside the Capacitor shell, which serves the bundled web app from its own origin. */
export const isNative = Capacitor.isNativePlatform() && isNativeOrigin(window.location.origin);

/** The debug build sets its backend at build time; a release build and a browser use the defaults. */
export const urls = nativeUrls(window.location.origin, isNative, import.meta.env.FOLKSTEAD_NATIVE_BACKEND);

/** The native shell saves the WebView's cookies to disk, so a new session survives the app being killed. */
const nativeSession = registerPlugin<{ flush(): Promise<void> }>("NativeSession");
const nativeSms = registerPlugin<{ openDraft(input: { body: string }): Promise<void> }>("NativeSms");

export async function openNativeSmsDraft(body: string) {
  if (!isNative || Capacitor.getPlatform() !== "android") throw new Error("SMS drafts require the Android app.");
  await nativeSms.openDraft({ body });
}

/** Call after the session changes: sign-in or sign-out. Never throws; the shell may not provide it. */
export async function flushSession() {
  if (!isNative) return;
  try {
    await nativeSession.flush();
  } catch {
    // The session cookie is still set; only its early save to disk failed.
  }
}

export async function openExternal(url: string) {
  if (!["http:", "https:"].includes(new URL(url).protocol)) throw new Error("This link must use HTTP or HTTPS.");
  await Browser.open({ url });
}

/** `EventSource` that carries the session cookie across origins in the native app. */
export function openEventStream(path: string) {
  const claimed = withAccountQuery(path);
  return isNative ? new EventSource(urls.api(claimed), { withCredentials: true }) : new EventSource(claimed);
}

function openExternalLink(event: MouseEvent) {
  if (event.defaultPrevented || !(event.target instanceof Element)) return;
  const link = event.target.closest("a[href]");
  if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download")
    || !["http:", "https:"].includes(link.protocol) || link.origin === window.location.origin) return;
  event.preventDefault();
  void openExternal(link.href).catch(() => undefined);
}

function historyIndex() {
  const state: unknown = window.history.state;
  return typeof state === "object" && state !== null && "__TSR_index" in state ? state.__TSR_index : undefined;
}

/**
 * Asks the dialog in front to close, as Escape does, so whoever opened it decides. The browser keeps focus in the dialog in
 * front; without focus to go by, the last one in the page is it. False when no dialog is open.
 */
function cancelOpenDialog() {
  const open = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]"));
  const focused = document.activeElement?.closest("dialog[open]");
  const front = open.find((dialog) => dialog === focused) ?? open.at(-1);
  if (!front) return false;
  if (front.dispatchEvent(new Event("cancel", { cancelable: true }))) front.close();
  return true;
}

/**
 * Wires the native shell: links to other sites leave the app, and Android's Back button closes an open dialog or else walks
 * history. No-op in a browser.
 */
export function startNative() {
  if (!isNative) return () => undefined;
  document.addEventListener("click", openExternalLink);
  const backButton = App.addListener("backButton", ({ canGoBack }) => {
    if (cancelOpenDialog()) return;
    if (nativeBackAction(canGoBack, historyIndex()) === "back") window.history.back();
    else void App.minimizeApp();
  });
  return () => {
    document.removeEventListener("click", openExternalLink);
    void backButton.then((handle) => handle.remove());
  };
}
