import type { CapacitorConfig } from "@capacitor/cli";

const debug = process.env.FOLKSTEAD_NATIVE_DEBUG === "1";

// The app ships the built web app and never loads it from a remote URL, so there is no `server.url`, `allowNavigation`,
// or cleartext. The WebView origin is `https://android.folkstead.app` (release) or `http://localhost` (debug).
export default {
  appId: "app.folkstead",
  appName: "Folkstead",
  webDir: debug ? "../../dist/native-debug" : "../../dist/native",
  server: {
    hostname: debug ? "localhost" : "android.folkstead.app",
    androidScheme: debug ? "http" : "https",
  },
  plugins: {
    SystemBars: {
      insetsHandling: "native",
      initialViewportFitValueHint: "contain",
    },
  },
} satisfies CapacitorConfig;
