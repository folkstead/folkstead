# Native app and phone calendar

Status: Approved. Slices 1 and 2 merged in PRs #65 and #73; Slices 3–4
proposed, each needing its own implementation thread.

[Planning index](../plans.md)

## Goal

Ship Folkstead as a Capacitor app, Android first, and use it to put Meetups in
the member's phone calendar and keep them current. A browser cannot write to
Google or Apple calendars without a provider review (Google) or an
app-specific password (Apple). A native app writes to the phone's own calendar
store, which already syncs whichever accounts the member uses.

The web app is unchanged for browser users and keeps its
[calendar file download](meetup-follow-ups.md#2-calendar-download).

## Confirmed decisions

- **Capacitor, Android first.** iOS follows in its own slice. Nothing in the
  first slices may assume Android where a platform-neutral name or seam costs
  the same. Use `native` for shared code, configuration, and build modes, and
  `android` only for the Android project and Android-only behavior.
- **Bundled assets.** The app ships the built web app inside the package and
  talks to the Folkstead API over HTTPS. It never loads the app from a remote
  URL, so a release has no `server.url`, `allowNavigation`, or cleartext.
- **Existing sessions.** The Android WebView loads from a virtual origin that
  is same-site with the API, so the existing `HttpOnly`, `SameSite=Lax`
  platform session cookie works unchanged. No tokens in JavaScript-readable
  storage.
- **Exact native origins on the server.** The API accepts credentialed requests
  from an explicit list of native origins and nothing else. Unset, the API
  behaves exactly as it does today.
- **Calendar links live on the device.** A phone calendar event identifier
  means nothing on another device, so the device owns the record of which
  Meetup maps to which event. The server stays the owner of Meetup data.
- **Calendar events carry what the calendar file carries.** Title, start, end,
  and the Folkstead link. Addresses, meeting URLs, descriptions, and attendees
  stay out by default.

## Reference

Inspected Virtue Crew at
[`59f08a4`](https://github.com/octadecimal/virtue-crew/tree/59f08a4f1139973cdc8a1db63acb170598594282),
source only, not a running app.

| Reference behavior and evidence | Folkstead treatment |
| --- | --- |
| `client/capacitor.config.ts`: bundled assets; release origin `https://android.virtue-crew.com`, debug origin `http://localhost`; separate web output per variant | Carry forward with `https://android.folkstead.app` and `http://localhost` |
| `client/src/native-urls.ts`: one pure module builds API, photo, and share URLs and rejects unsafe backend origins | Carry forward as the single URL seam, named `native` so iOS reuses it |
| `server/src/main.ts:43`, `:69`, `:92`–`:107`: one `NATIVE_APP_ORIGIN`, validated at startup, allowed for credentialed CORS and the write-origin check | Carry forward as a list, so iOS adds its origin without a rewrite |
| `client/android/app/src/main/java/.../NativeSessionPlugin.java`: flushes WebView cookies so a force-stop does not lose a new session | Carry forward |
| `.../MainActivity.java`: blocks same-host navigation on a different port; honors larger system font sizes | Carry forward |
| `client/android/app/build.gradle`: `.debug` package suffix; a Gradle check that the synced web assets match the build variant; version code and name from the environment | Carry forward. Upload signing waits for the store slice |
| `client/src/native.ts`: external links open in the system browser; Android Back goes back or minimizes | Carry forward |
| Debug manifest: cleartext to `localhost` only; `allowBackup="false"` | Carry forward |
| Firebase push, Google sign-in, App Links, Socket.IO | Not carried. Folkstead has no push or Google sign-in, and uses SSE. App Links wait for the store slice |
| `client/src/add-to-calendar.tsx`: web links to Google and Apple calendars | Not carried. Folkstead writes to the device calendar instead |

No device calendar integration exists in the reference. Checked
`client/src/add-to-calendar.tsx`, `client/src/calendar.ts`, and the Android
plugin sources.

## Slices

| # | Slice | Outcome | Needs |
| --- | --- | --- | --- |
| 1 | [Android app foundation](#slice-1--android-app-foundation) | An installable Android debug app that signs in and works like the website | Nothing |
| 2 | [Add to phone calendar](#slice-2--add-to-phone-calendar) | A member adds a Meetup to their phone calendar and Folkstead keeps that event current | Slice 1 |
| 3 | [Automatic calendar sync](#slice-3--automatic-calendar-sync) | Meetups a member is going to appear in their calendar without a tap | Slice 2 |
| 4 | [iOS](#slice-4--ios) | The same app and calendar behavior on iPhone | Slices 1–2 |

Store submission (signing, listing, review, App Links, branding assets) is a
separate decision and is not part of these slices.

## Slice 1 — Android app foundation

Status: Merged in PR #65 at `1e2d1af`.

### Server

- `FOLKSTEAD_NATIVE_ORIGINS`: optional, comma-separated. Each entry must be an
  exact origin. In production only `https://android.folkstead.app` is
  accepted; outside production `http://localhost` is also accepted. Any other
  value fails startup. Add the list to `AppConfig`.
- For `/api`, when the request `Origin` is a configured native origin: answer
  preflight, and send `Access-Control-Allow-Origin` with that exact origin,
  `Access-Control-Allow-Credentials: true`, and `Vary: Origin`. The write-origin
  check accepts the web origin or a configured native origin. Add the native
  origins to the auth library's trusted origins.
- With the variable unset there are no CORS headers and no behavior change.
- Cookie attributes do not change.
- The local test inbox (`/api/dev/inbox`) never answers a native origin. Any
  page on the developer's machine at `http://localhost` shares the debug
  origin and could otherwise read verification and reset links.
- The auth library uses one trusted list for both the request origin check and
  for redirect targets, and offers no way to split them. A reset or
  verification link could therefore be told to redirect, with its token, to a
  native origin. The release origin never resolves to a host, and the debug
  origin is refused in production. This is why `android.folkstead.app` must
  never get a DNS record.

### Web

- `apps/web/src/native-urls.ts`: pure URL rules, tested. API URLs are relative
  in a browser and absolute in the app. Share links (copied message links, the
  calendar link, profile date links) use the public website origin in the app.
- `apps/web/src/native.ts`: platform detection, external links through the
  system browser, Back handling, cookie flush after sign-in and sign-out.
  The app counts as native only when the page is also on one of its own
  WebView origins, so the website opened inside another app stays a website.
- Every request path goes through the seam: `api.ts`, the auth client,
  `EventSource` streams (with credentials), protected images, the demo probe.
- In the app, hide what cannot work there: the release update prompt (assets
  are bundled) and the calendar file download (Slice 2 replaces it).
- Build modes `native` and `native-debug` write to `dist/native` and
  `dist/native-debug`. Browser builds are byte-for-byte unaffected by mode.

### Android project

- `apps/native/`: `capacitor.config.ts`, an Nx project, and `android/`. A later
  `ios/` sits beside it.
- App name **Folkstead**, package `app.folkstead`; debug builds are
  **Folkstead Dev**, `app.folkstead.debug`, so both install side by side.
- Release: origin `https://android.folkstead.app`, API and share links
  `https://folkstead.app`. Debug: origin `http://localhost`, API
  `http://localhost:<port>` reached with `adb reverse`.
- `android.folkstead.app` is reserved for the WebView. Never serve a website
  there or give it a DNS record; it would share the app's browser origin.
- Capacitor 9.1 with Android API 36, minimum Android 8 (API 26). Contributor
  steps are in the [Android app guide](../android-app.md).

### Verification

- API tests: a configured native origin may read and write with credentials;
  any other origin is refused as today; preflight is answered only for
  configured origins; no CORS headers when unset; invalid configuration fails
  startup; sign-in from a native origin sets the same cookie attributes.
- Web tests: URL rules for browser, release, and debug; rejection of unsafe
  backend origins and share paths; Back handling.
- Build the debug APK locally for changes to the Android project. CI built it
  on every pull request at first; that step was removed to save CI time
  during early development and returns later.
- On an emulator or device with demo data: sign in, force-stop and reopen
  signed in, live chat arrives without reload, community logos load, a copied
  link uses the website origin, external links leave the app, Back works, sign
  out persists.

### Not in this slice

Push notifications, App Links, store signing and submission, app icon and
splash branding, offline use, iOS.

## Slice 2 — Add to phone calendar

Status: Merged in PR #73 at `c2596c0`.

In the app, an upcoming confirmed Meetup offers **Add to phone calendar**
instead of the file download. Folkstead creates the event, remembers it, and
keeps it current:

| Change | Calendar event |
| --- | --- |
| Rescheduled or renamed | Updated |
| Cancelled, deleted, or the member left the community | Removed |
| Meetup has passed | Left in place; Folkstead stops tracking it |
| Member deleted the event in their calendar | Not recreated; Folkstead stops tracking it |

Structure, under `apps/web/src/features/meetups/device-calendar/`:

- `device-calendar.ts`: `DeviceCalendar`, a small interface over the phone
  calendar (access state, request, create, update, remove, exists). iOS
  implements the same interface later.
- `plugin-calendar.ts`: the implementation over the calendar plugin, and the
  only file that imports it.
- `link-store.ts`: a device-local store of links: account, community, Meetup,
  device event identifier, the Folkstead link, the start last written, and a
  fingerprint of what was last written.
- `sync-plan.ts`: `planCalendarSync(links, meetups, context)`, a pure function
  from tracked links and current Meetup state to a list of operations. This is
  the sync engine, and Slice 3 feeds it a larger set of Meetups rather than
  replacing it.
- `sync-runner.ts`: applies the plan, one run at a time, so a resume and a tap
  cannot create two events.
- `calendar-sync.ts` and `use-device-calendar.ts`: connect the runner to the
  API and to React. Sync runs when the app opens or resumes, when a Meetup
  detail loads or refreshes, and after the member's own change on that page.

Decisions:

- **Plugin.** `@ebarooni/capacitor-calendar` 9.0.0. It supports Capacitor 9,
  creates, updates, deletes, and looks up events on Android, and was current
  when chosen. No in-repo plugin was needed.
- **Permission.** Keeping events current needs read and write access on
  Android. The app asks only when the member chooses the action, after an
  inline explanation. Sync never asks; without access it does nothing and
  keeps its links.
- **Event content.** Title, start, end, and the Folkstead link. Android's
  calendar has no link field, so the link is the event's notes text. The
  Meetup's own description, address, meeting URL, and attendees are never
  written.
- **Updates.** An update rewrites the title, start, and end only, so notes
  the member added to the event survive.
- **Passed Meetups.** The link remembers the start last written. Once that
  start has passed, a cancellation or lost access leaves the event in place.
- **Sync timing.** The app syncs when it runs. A member who never reopens the
  app after a reschedule keeps the old time; the hint says so. Push-triggered
  sync belongs with push notifications.
- **Rescheduled Meetups.** Rescheduling returns a confirmed Meetup to
  proposed. A tracked event still follows it to the new time.
- **Account scope.** Links are keyed by the signed-in email address, the only
  account identity the web client holds, and are never read for another
  account on the same device. Changing the address leaves existing events in
  place and untracked.
- **Sign-out.** Syncing stops and events stay. A sync that finds the session
  ended applies nothing.
- **Removing.** There is no remove action. A member deletes the event in
  their calendar and Folkstead stops tracking it.
- **Known limit.** Events are recognized by the device's event identifier
  alone. If the phone's calendar storage is wiped while Folkstead's data
  stays, an old identifier could match an unrelated event. Revisit with a
  marker on the event if this proves real.
- **Failures.** A Meetup whose state cannot be read (offline, server error)
  is left alone until the next sync. A failed calendar write is retried on
  the next sync.

No server change: the runner reads each tracked Meetup through the existing
community-scoped detail endpoint. A missing Meetup and a lost membership both
answer as unavailable, and both remove the event.

### Verification

- Unit tests: the planner's rules and their precedence, the link store's
  account isolation and tolerance of bad stored data, the runner's ordering,
  retries, and sign-out behavior, and the plugin mapping.
- Web tests: the website keeps **Download calendar file**; the app offers
  **Add to phone calendar**, explains before asking for access, and shows the
  added state.
- On an Android emulator or device: add an event, then reschedule, rename,
  and cancel the Meetup from a browser and reopen the app after each. See the
  [Android app guide](../android-app.md#phone-calendar).

## Slice 3 — Automatic calendar sync

Status: Proposed.

An opt-in setting per community: Meetups the member answered Yes to appear in
their phone calendar automatically and leave when they change their answer.
Decide then whether Maybe counts, which calendar receives events, and whether a
single member-scoped endpoint for "my calendar Meetups" is worth adding over
the existing lists.

## Slice 4 — iOS

Status: Proposed.

- **Sessions need their own decision.** An iOS WebView cannot load bundled
  assets from an `https` origin, so the app origin is cross-site to the API and
  the Android cookie approach does not carry over. Choose between native HTTP
  with the system cookie store and a token held in the Keychain. The server's
  native origin list and the web URL seam already isolate this choice.
- **Calendar permission.** iOS offers add-only access, which cannot update or
  remove events. Keeping events current needs full access.
- Add `apps/native/ios` and implement `DeviceCalendar` for iOS.
