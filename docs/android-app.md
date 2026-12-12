# Android app

[Back to README](../README.md)

This guide covers building and testing the Android app from a checkout. The [native app plan](plans/native-app-and-calendar.md) holds the decisions and scope. Contributor and delivery rules live in [AGENTS.md](../AGENTS.md).

The app packages the built web app inside the Android project and talks to the Folkstead API over HTTPS. It never loads the app from a remote URL. The debug build installs beside any release build as **Folkstead Dev** (`app.folkstead.debug`).

## Prerequisites

- Node.js as pinned in `.node-version`, and the repository dependencies installed (see the [development guide](development.md)).
- JDK 21, with `JAVA_HOME` pointing at it.
- Android SDK platform 36, with `ANDROID_HOME` pointing at the SDK.
- `adb` from the current Android platform-tools, on your `PATH`.
- An Android emulator or a device with USB debugging enabled. Check `adb devices` first. If several are attached, add `-s <serial>` to every `adb` command, so a command never reaches another device. For an emulator, create a virtual device from an installed system image, for example `avdmanager create avd -n Folkstead_API_36 -k "system-images;android-36;google_apis;x86_64" -d pixel_6`, and start it with `emulator -avd Folkstead_API_36 -no-snapshot-save -no-boot-anim`.

The checked-in Gradle wrapper selects the Gradle version. The minimum Android version is API 26.

## Build the debug app

Run these from the repository root in PowerShell:

```powershell
npx --yes pnpm@12.26.0 exec nx run native:android-debug
```

The target builds the debug web app (`web:build-native-debug` into `dist/native-debug`), copies it into the Android project with Capacitor (`native:sync-debug`), then runs `:app:assembleDebug` through the Gradle wrapper. The APK is written to `apps/native/android/app/build/outputs/apk/debug/app-debug.apk`. CI runs this target on every pull request. Nx never caches the native targets, so each run rebuilds the web app and the APK.

The debug web build talks to `http://localhost:3001` unless `FOLKSTEAD_NATIVE_BACKEND` is set in the shell when you build:

```powershell
$env:FOLKSTEAD_NATIVE_BACKEND = 'http://localhost:3001'
```

Only debug builds read this variable. A release build always uses `https://folkstead.app`. Gradle refuses to package web assets that were synced for the other variant.

## Start a backend the app can reach

The debug app runs at the origin `http://localhost`. The API accepts credentialed requests from that origin only when `FOLKSTEAD_NATIVE_ORIGINS=http://localhost` is set, and only outside production. The app reaches the API on your computer through `adb reverse`.

`pnpm dev:demo` passes the launch shell's environment to the API, so set the variable first. Use test data only.

```powershell
$env:FOLKSTEAD_NATIVE_ORIGINS = 'http://localhost'
npx --yes pnpm@12.26.0 dev:demo
```

The demo launcher picks its own ports for this checkout and prints only the browser URL, ending in `/dev/demo`. It chooses the API port next to the browser port (browser port plus one) when that port is free, and a free port otherwise. Confirm the API port by opening `http://127.0.0.1:<port>/api/health`, which should answer `{"status":"ok"}`.

Because `adb reverse` can map different ports, point the device's port 3001 at the API port. That matches the debug build's default backend, so the app needs no rebuild:

```powershell
adb -s <serial> reverse tcp:3001 tcp:<api port>
```

If you built with a different `FOLKSTEAD_NATIVE_BACKEND`, reverse that device port instead.

## Install and launch

```powershell
adb -s <serial> install -r apps/native/android/app/build/outputs/apk/debug/app-debug.apk
adb -s <serial> shell am start -n app.folkstead.debug/app.folkstead.MainActivity
```

`-r` replaces an earlier debug install and keeps its data. When you finish, stop the backend with Ctrl+C in its terminal and remove the forwarding rule with `adb -s <serial> reverse --remove tcp:3001`. To close an emulator you started, run `adb -s <serial> emu kill`.

## Sign in

The app shows the demo pages whenever the backend it reaches is a demo stack. No special build flag is needed; `FOLKSTEAD_DEMO` has no effect on the native build.

1. On Sign in, open the bug icon in the header and choose **Local Demo**.
2. Choose **Seed examples**, then **Enter as Alex**, **Enter as Blair**, or **Enter as Casey**. You land on Your Communities.

The page says "This is a public demo" even on your local stack. Ignore that wording.

The seeded communities have no Meetups, messages, or logos. Add them for the checklist below: create them as a member in a browser, or upload a logo in the community's admin area. A Meetup's meeting link must use HTTPS.

To try password sign-in instead, create an account in the browser web app, open its verification link from the stack's test inbox at `http://127.0.0.1:<browser port>/dev/inbox`, then sign in on the phone with that address and password.

## Manual test checklist

Use a second browser profile on the local web stack as another member.

1. Sign in. You reach your communities.
2. Force-stop the app (`adb -s <serial> shell am force-stop app.folkstead.debug`) and reopen it. You are still signed in.
3. Open a community's Chat on the phone. Send a message from the browser profile. It appears on the phone without a reload.
4. Give a community a logo. On Your Communities, the logo shows in its card.
5. In Chat, open a message's **More** menu and choose **Copy link**. Paste it into the message box. It starts with `https://folkstead.app/`, not `http://localhost`.
6. Open a confirmed online Meetup and choose **Join online**. The link opens in a Chrome tab over the app, not inside the app. Press Back. The Meetup page is unchanged.
7. On that Meetup, there is no **Download calendar file** button. No update prompt appears anywhere in the app.
8. Open a few screens, then press Back repeatedly. Each press returns to the previous screen. On the first screen it sends the app to the background instead of closing it.
9. Reload a deep page, such as a Meetup. The same page returns.
10. Sign out from the account menu. The app returns to Sign in and stays signed out after a force-stop and reopen.
11. Set a larger font size with `adb -s <serial> shell settings put system font_scale 1.3`. Text grows and nothing is cut off. Restore it with `... font_scale 1.0`.

## Release configuration

| Setting | Value |
| --- | --- |
| Package | `app.folkstead` (debug adds `.debug`) |
| WebView origin | `https://android.folkstead.app` |
| API and share links | `https://folkstead.app` |
| Server setting | `FOLKSTEAD_NATIVE_ORIGINS=https://android.folkstead.app` |

`android.folkstead.app` exists only as the WebView's virtual origin. Never serve a website there and never give it a DNS record. A website at that address would share the app's browser origin and could receive password reset redirects.

Enabling `FOLKSTEAD_NATIVE_ORIGINS` on the hosted server changes the deployed configuration. That is a deployment change and needs its own approval. See the [VM runbook](../deploy/gce/README.md) for where server settings live.

## Not done yet

- Release signing and Play Store listing and submission. A release build is unsigned.
- Push notifications and verified App Links.
- App icon and splash screen branding.
- Offline use.
- iOS.
- Adding Meetups to the phone calendar, planned as the next slices.
