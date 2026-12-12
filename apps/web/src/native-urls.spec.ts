import { describe, expect, it } from "vitest";
import { isNativeOrigin, nativeBackAction, nativeUrls, publicWebsite } from "./native-urls";

const release = "https://android.folkstead.app";
const debug = "http://localhost";

describe("native URLs", () => {
  it("keeps API paths relative and shares the browser origin in a browser", () => {
    const urls = nativeUrls("http://127.0.0.1:5173", false);
    expect(urls.api("/api/session")).toBe("/api/session");
    expect(urls.share("/c/oak/chat?message=4")).toBe("http://127.0.0.1:5173/c/oak/chat?message=4");
  });

  it("ignores the backend in a browser, even an invalid one", () => {
    expect(nativeUrls("https://folkstead.app", false, "nonsense").api("/api/x")).toBe("/api/x");
  });

  it("calls the public API and shares the public website in the release app", () => {
    const urls = nativeUrls(release, true);
    expect(urls.api("/api/session")).toBe("https://folkstead.app/api/session");
    expect(urls.share("/c/oak/meetups/m1")).toBe("https://folkstead.app/c/oak/meetups/m1");
    expect(publicWebsite).toBe("https://folkstead.app");
  });

  it("calls a localhost backend in the debug app but still shares the public website", () => {
    const urls = nativeUrls(debug, true, "http://localhost:3001");
    expect(urls.api("/api/session")).toBe("http://localhost:3001/api/session");
    expect(urls.share("/c/oak/chat")).toBe("https://folkstead.app/c/oak/chat");
  });

  it.each([
    ["not a URL", release],
    ["http://folkstead.app", release],
    ["http://localhost:3001", release],
    ["http://localhost", release],
    ["http://127.0.0.1:3001", debug],
    ["http://localhost.evil.test:3001", debug],
    ["https://folkstead.app/", release],
    ["https://folkstead.app/api", release],
    ["https://folkstead.app?x=1", release],
    ["https://user@folkstead.app", release],
    ["ftp://folkstead.app", release],
    ["", release],
  ])("rejects the backend %j for the WebView origin %s", (backend, origin) => {
    expect(() => nativeUrls(origin, true, backend)).toThrow("Invalid native backend origin.");
  });

  it("accepts an exact https backend from any WebView origin", () => {
    expect(nativeUrls(debug, true, "https://staging.folkstead.app").api("/api/x")).toBe("https://staging.folkstead.app/api/x");
  });

  it.each(["", "c/oak", "//evil.test/x", "/\\evil.test", "https://evil.test/x", "/c/oak chat", "/c/oak\n", "/c/\u0000"])(
    "rejects the unsafe share path %j", (path) => {
      expect(() => nativeUrls(release, true).share(path)).toThrow("Invalid share path.");
      expect(() => nativeUrls("https://folkstead.app", false).share(path)).toThrow("Invalid share path.");
    },
  );

  it("rejects an API path that is not rooted", () => {
    expect(() => nativeUrls(release, true).api("//evil.test/api")).toThrow("Invalid API path.");
    expect(() => nativeUrls(release, true).api("api/session")).toThrow("Invalid API path.");
  });
});

describe("Back button", () => {
  it("goes back only when history has an earlier entry", () => {
    expect(nativeBackAction(true, 2)).toBe("back");
    expect(nativeBackAction(true, 1)).toBe("back");
    expect(nativeBackAction(true, 0)).toBe("minimize");
    expect(nativeBackAction(false, 3)).toBe("minimize");
    expect(nativeBackAction(true, undefined)).toBe("minimize");
    expect(nativeBackAction(true, "2")).toBe("minimize");
  });
});

describe("native origins", () => {
  it.each(["https://android.folkstead.app", "http://localhost"])("accepts the app's WebView origin %s", (origin) => {
    expect(isNativeOrigin(origin)).toBe(true);
  });

  it.each(["https://folkstead.app", "http://localhost:3000", "https://android.folkstead.app:8443", "http://android.folkstead.app",
    "https://evil.test", "https://localhost", ""])("treats %j as an ordinary website", (origin) => {
    expect(isNativeOrigin(origin)).toBe(false);
  });
});
