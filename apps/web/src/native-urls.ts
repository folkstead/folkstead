/** The public website and the release API. Share links always use it, because a phone cannot reach a debug backend's web origin. */
export const publicWebsite = "https://folkstead.app";

/** The origins the native shells serve the bundled app from. Add the iOS origin here when that shell exists. */
const nativeOrigins: readonly string[] = ["https://android.folkstead.app", "http://localhost"];

/** Only the app's own WebView origins count: the website opened in another app's Capacitor WebView is an ordinary website. */
export function isNativeOrigin(origin: string) {
  return nativeOrigins.includes(origin);
}

const unsafePath = /^(?!\/(?![/\\]))|[\u0000-\u0020]/;

function checkBackend(backend: string, webViewOrigin: string) {
  let url: URL;
  try {
    url = new URL(backend);
  } catch {
    throw new Error("Invalid native backend origin.");
  }
  const secure = url.protocol === "https:";
  const localDebug = url.protocol === "http:" && url.hostname === "localhost" && webViewOrigin === "http://localhost";
  // An exact origin: no path, query, credentials, or trailing slash.
  if (backend !== url.origin || (!secure && !localDebug)) throw new Error("Invalid native backend origin.");
}

/**
 * Builds every URL that leaves the page. In a browser, API paths stay relative to the page's origin. In the native app the
 * page is served from the WebView origin, so API paths are absolute against the backend and shared links use the website.
 */
export function nativeUrls(browserOrigin: string, native: boolean, backend = publicWebsite) {
  if (native) checkBackend(backend, browserOrigin);
  const apiOrigin = native ? backend : "";
  return {
    /** The backend origin in the native app; empty in a browser, where the page's own origin serves the API. */
    apiOrigin,
    api(path: string) {
      if (unsafePath.test(path)) throw new Error("Invalid API path.");
      return apiOrigin + path;
    },
    share(path: string) {
      if (unsafePath.test(path)) throw new Error("Invalid share path.");
      return new URL(path, native ? publicWebsite : browserOrigin).href;
    },
  };
}

/** Back goes through the app's own history while there is an earlier entry; otherwise the app minimizes. */
export function nativeBackAction(canGoBack: boolean, historyIndex: unknown) {
  return canGoBack && typeof historyIndex === "number" && historyIndex > 0 ? "back" : "minimize";
}
