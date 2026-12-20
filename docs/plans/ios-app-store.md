# iOS App Store readiness

**Status:** proposed

Proposed on Dec 18, 2026; revised after review on Dec 18, 2026. Readiness plan
and pre-submission checklist for shipping Folkstead as a Capacitor iOS app on
the Apple App Store. Nothing in this plan is authorized for implementation yet.

[Planning index](../plans.md) ·
[Native app and phone calendar](native-app-and-calendar.md) ·
[Notifications](notifications.md) ·
[Accounts and owner access](accounts-and-owner-access.md) ·
[Community email requirements](community-email-policy.md) ·
[Community Chat](community-chat.md) ·
[Discussions](discussions.md) ·
[Monetization](monetization.md) ·
[Deployment](deployment.md)

## Goal

Ship Folkstead on the Apple App Store as a Capacitor iOS app with native push
notifications (APNs) and direct iPhone calendar sync (EventKit), and submit
with no known guideline gaps.

## Why this plan exists

Apple's Guideline 4.2 ("repackaged website") is often the first concern with
Capacitor apps, but it is manageable when an app bundles its assets locally,
behaves like a real interactive app, and offers genuine native value. Folkstead
already plans bundled assets (never a remote `server.url` wrapper), APNs push
notifications, and EventKit Meetup calendar sync.

In practice, several *other* App Store requirements—leaving public demo mode,
in-app account deletion for ordinary members and sole community owners,
user-generated content (UGC) safety across every posting surface, push privacy,
Sign in with Apple if Google Sign-In is visible, iPad compatibility, and
monetization rules—are stricter blockers and intersect with existing Folkstead
plans. This document tracks the open decisions, iOS-specific slices, and final
pre-submission checklist in one place.

## Decisions needed before submission

1. **iOS session transport** (owned by
   [Native app Slice 4](native-app-and-calendar.md#slice-4--ios)). `WKWebView`
   cannot load bundled assets from an `https://` origin, so the app origin is
   cross-site to `https://folkstead.app` and Android's same-site cookie setup
   does not carry over. Choose between a Keychain-backed token and native HTTP
   with the system cookie store.
2. **iOS push notification privacy architecture (Option B recommended).**
   Folkstead's confirmed design stores no message text in notification jobs and
   sends opaque references only; Android uses reference-only pushes specifically
   because FCM is not end-to-end encrypted ([Notifications](notifications.md#delivery)
   and Slice 6). The same reasoning applies to APNs, and Guideline 4.5.4 states
   that push notifications should not send sensitive personal or confidential
   information (`Full` is the default and includes message previews).
   - **Option B (Recommended — reference-only via Swift `UNNotificationServiceExtension`):**
     Send opaque references with `mutable-content: 1` and fallback alert text
     `"Folkstead · New activity"`. A small native Swift Notification Service
     Extension fetches the current wording from the API within Apple's ~30-second
     window using a narrow, revocable, device-bound lookup credential stored in
     a shared App Group Keychain item readable after first unlock
     (`kSecAttrAccessibleAfterFirstUnlock`)—not the full session token.
     **Constraint:** an extension cannot normally suppress an alert once APNs
     delivers it; suppressing requires Apple's `usernotifications.filtering`
     entitlement, which can carry long approval waits. Unless that entitlement
     is granted, a denied or failed lookup falls back to displaying
     `"Folkstead · New activity"` rather than staying silent.
   - **Option A (Server-filtered APNs payload):** The API computes the
     privacy-filtered title and body (`Full`, `Names`, or `Private`) at send
     time and sends them through APNs. Simpler to build, but **reverses the
     confirmed zero-content-in-push decision** and sends `Full` previews through
     Apple's push servers; requires explicit user reversal before adoption.
3. **Blocking scope for Guideline 1.2.** Folkstead's current blocking design
   applies per community, starts from a direct conversation, and keeps history
   and shared-feed posts visible ([Community Chat](community-chat.md#blocking)).
   Decide whether blocking should also hide the blocked member's posts in shared
   feeds (and be reachable from shared feeds/profiles) to avoid Guideline 1.2
   pushback.
4. **Retained posts on account deletion (Guideline 5.1.1(v)).** Apple's account
   deletion guidance states that people expect deletion to include shared
   user-generated content such as posts and photos. Folkstead's confirmed
   lifecycle keeps shared posts and direct messages under `"Deleted member"`
   ([Accounts](accounts-and-owner-access.md#confirmed-lifecycle-defaults)).
   Decide whether to keep that policy (disclosed before confirmation) and accept
   potential review friction, or add an option to delete the user's posts and
   photos alongside their account.
5. **Google Sign-In and private-relay policy (Guideline 4.8).** Guideline 4.8
   requires an *equivalent* privacy-preserving login (Sign in with Apple is the
   practical choice) whenever third-party social login is shown. Email/password,
   username/password, and passkeys do not trigger it. Hiding Google Sign-In on
   iOS avoids Guideline 4.8 in the interim, but would lock Google-only members
   out of the iOS app and in-app deletion unless they have another sign-in
   method. Also decide how Apple private-relay addresses interact with
   recipient-bound invitations and verified-email communities (parity decision
   52).
6. **Paid communities on iOS (Guideline 3.1.1 / 3.1.3).** Simply hiding Stripe
   Checkout is **not** a safe harbor once a paid plan unlocks features in the
   iOS app: Guideline 3.1.3(f) names only narrow multiplatform services (VoIP,
   cloud storage, email, web hosting), and 3.1.3(b) allows web-purchased
   features only when also offered via In-App Purchase. The pilot's paid month
   by manual invoice ([Monetization](monetization.md#pilot-and-decision))
   arrives before self-serve billing. Gate before *any* paid community uses the
   iOS app, and choose among: (a) offer Apple In-App Purchase on iOS, (b) keep
   no paid-only feature differences inside the iOS app, or (c) confirm a
   documented position with Apple.
7. **Universal app (iPhone + iPad) vs. iPhone-only (Guideline 2.4.1).** Apple
   expects iPhone apps to run on iPad whenever possible. Decide now: Universal
   fits Folkstead's tablet layout work and requires 13-inch iPad screenshots
   plus rotation and multitasking verification; iPhone-only still must run
   without layout breaks in compatibility mode on iPad.
8. **Apple Developer enrollment, macOS build host, and EU trader status.**
   Requires separate authorization for an Apple Developer Program membership,
   bundle ID (`app.folkstead`), APNs authentication key (`.p8`), a macOS build
   host or CI runner with Xcode 26 and the iOS 26 SDK (required for App Store
   uploads since April 28, 2026), and EU trader status declaration if
   distributing in the European Union.

## Prerequisite slices and operational gates in other plans

| Prerequisite | App Store guideline | Why it blocks submission |
| --- | --- | --- |
| Production in ordinary mode ([Deployment](deployment.md#public-demo-mode), parity O4) | 2.1, 4.2 | `folkstead.app` runs `FOLKSTEAD_DEMO=1` today: `/api/dev/demo` exposes the Local Demo UI even in release native builds (`apps/web/src/hosted-demo.ts`), anyone can reset data, and notifications are disabled |
| [Native app Slice 4 · iOS](native-app-and-calendar.md#slice-4--ios) | 4.2 | Ships the iOS Capacitor project, iOS origin in `native-urls.ts` and the server allowlist, session handling, and native EventKit Meetup calendar sync |
| [Accounts Slice 1 · Terms, privacy, and deletion pages](accounts-and-owner-access.md#slice-1--terms-privacy-and-deletion-pages) | 1.2, 5.1.1 | Public Terms, Privacy Policy, and account deletion URLs required in App Store Connect and in-app |
| [Accounts Slice 2 · Accepting the terms](accounts-and-owner-access.md#slice-2--accepting-the-terms) | 1.2 | EULA/Terms gate with explicit no-tolerance language for abusive content |
| [Accounts Slice 3 · Delete my account](accounts-and-owner-access.md#slice-3--delete-my-account) | 5.1.1(v) | Mandatory in-app account deletion for any app supporting account creation |
| [Community Admin Slice 4 · Ownership transfer](community-admin.md#slice-4--ownership-transfer) and a community closure slice (not yet written) | 5.1.1(v) | Anyone can create a community, and Accounts Slice 3 blocks sole owners from deleting their account until they transfer or close it; closure's 30-day read-only period must not silently stall account deletion (either allow immediate deletion after closing or disclose the delay and confirm completion) |
| [Community email Slice 3 · Sign in with Google](community-email-policy.md#slice-3--sign-in-with-google) | 4.8 | Not required for launch, but exposing Google Sign-In on iOS triggers Guideline 4.8 (see Slice 5 below) |

Public listing URLs for the Folkstead release:

- [Terms of Service](https://folkstead.app/terms)
- [Privacy Policy](https://folkstead.app/privacy)
- [How to Delete Your Account](https://folkstead.app/account-deletion)

## Slices

Each slice is its own PR and requires explicit authorization before starting.

### Slice 1 · iOS push notifications (APNs)

- **Status:** proposed
- **Depends on:** native-app-and-calendar/4
- **Gates:** Apple Developer account, APNs key, and push privacy architecture decision (Decision 2)

Add APNs as a delivery transport on the existing notification queue in
[Notifications](notifications.md).

- Implement an HTTP/2 APNs sender separate from the `node:https` Web Push sender.
- Register and refresh the APNs device token per platform session alongside its
  APNs environment (`sandbox` vs. `production`, determined by the iOS build's
  signing—TestFlight uses `production`—not the server environment). Remove the
  registration on sign-out, session expiry, account deletion, or an APNs
  unregistered/invalid-token response.
- Reuse all existing per-device categories, quiet hours, pause, community mute,
  stricter-wins privacy levels, and double-checked eligibility rules.
- Implement Decision 2 (recommended Option B: `mutable-content: 1`, payload text
  always `"Folkstead · New activity"`, Swift `UNNotificationServiceExtension`
  fetching current wording within ~30 seconds with a narrow, revocable,
  device-bound lookup credential in a shared App Group Keychain item readable
  after first unlock; denied or failed lookups display the fallback text unless
  Apple's `usernotifications.filtering` entitlement is granted).
- Tapping a notification opens the target community page inside the iOS app and
  updates the app badge.
- Verify APNs host allowlist checks against the existing outbound HTTPS rule in
  `deploy/gce/egress.nft` (which already permits public TCP 443) and extend
  `test-egress.sh` if needed.
- Request notification permission only after an in-app explanation; confirm the
  app remains fully usable when notifications are declined (Guideline 4.5.4).

**Verify** API tests for APNs registration, environment storage, HTTP/2 delivery
stub, token cleanup on sign-out, privacy levels, and invalid-token removal; on a
physical iPhone (signed dev build and TestFlight), receive a direct message and
Meetup alert while backgrounded and closed, verify lock-screen wording at each
privacy level (and fallback wording when offline), and verify tap deep-linking.

### Slice 2 · iOS native polish and platform hygiene

- **Status:** proposed
- **Depends on:** native-app-and-calendar/4
- **Gates:** iPad target decision (Decision 7)

Make the iOS build feel genuinely native and remove platform mismatches without
duplicating behavior already hidden by `isNative` (`.ics` downloads, browser
install prompts, and web update banners).

- **Guideline 2.3.10 platform copy:** Update Android-specific wording and checks
  in `apps/web/src/routes/help-content.tsx`,
  `apps/web/src/notifications/device-notifications.tsx`, and
  `apps/web/src/notifications/browser-push.ts` so the iOS app never references
  Android.
- **Safe areas, keyboard, and iPad:** Verify notch, Dynamic Island, home
  indicator, Dynamic Type scaling, and Chat composer keyboard behavior across
  small and large iPhones, plus iPad rotation and multitasking if Universal (or
  compatibility mode if iPhone-only).
- **Offline and error states:** Show an in-app offline/retry view when the API
  is unreachable instead of a blank screen or raw `WKWebView` error.
- **Native system integrations:** Use the native iOS share sheet
  (`@capacitor/share`) for copied/shared links where helpful and
  `SFSafariViewController` (`@capacitor/browser`) for external links.
- **Usage descriptions:** Set `NSCalendarsFullAccessUsageDescription` and
  `NSCameraUsageDescription` (existing image inputs can invoke the camera).
  Verify whether `NSPhotoLibraryUsageDescription` is actually needed for the
  system picker before adding it, and check the first archive upload for any
  Reminders usage-string warning caused by `@ebarooni/capacitor-calendar`
  containing unused Reminders code.

**Verify** Web tests confirming no Android references render on iOS and offline
fallback renders on network failure; manual walkthrough on iPhone SE, a current
Dynamic Island iPhone, and iPad in light and dark modes, online and in Airplane
Mode.

### Slice 3 · Universal Links

- **Status:** proposed
- **Depends on:** native-app-and-calendar/4
- **Gates:** Apple Developer account and bundle ID / Team ID

Route shared Folkstead links directly into the installed iOS app without
weakening community isolation or account boundaries.

- Serve `/.well-known/apple-app-site-association` on `https://folkstead.app` and
  enable the Associated Domains entitlement on the iOS app target.
- Specify the exact path allowlist that opens the app (community Home, Chat,
  direct messages, Meetups, Discussions) vs. paths that stay in the browser.
- Define and test behavior for password-reset links, invitation links, signed-out
  state, and links opened while signed into a different account.

**Verify** AASA JSON validation, API/static route tests, and on-device tap tests
from Messages/Mail for community links, invitation links, reset links, and
wrong-account links.

### Slice 4 · UGC safety for App Review (Guideline 1.2)

- **Status:** proposed
- **Depends on:** accounts-and-owner-access/1, accounts-and-owner-access/2
- **Gates:** blocking scope decision (Decision 3)

Close the remaining Guideline 1.2 gaps across Folkstead's user-generated content
surfaces (or coordinate equivalent slices in the owning plans).

- **Content filtering:** Add a baseline objectionable-content filter (or
  approved filtering mechanism) for user-submitted text.
- **Complete reporting coverage:** Extend member reporting beyond Chat, direct
  messages, and Meetup photos to cover Discussions, member profiles, and Meetup
  text.
- **Content removal:** Support removing Discussion replies (clearing any marked
  Outcome in the same transaction, per [Discussions](discussions.md#slice-3--outcomes))
  and removing reported content across the added surfaces.
- **Blocking:** Align blocking behavior with Decision 3 and make sure in-app
  copy accurately states what blocking hides and prevents.
- **Contact and response SLA:** Expose an in-app contact/support route alongside
  the public Support URL, and document the moderation response target (for
  example, within 24 hours) for App Review Notes.

**Verify** API and web tests for filtering, reporting across every UGC surface,
Discussion reply removal with Outcome clearing, blocking behavior, and in-app
support contact access.

### Slice 5 · Sign in with Apple (conditional on Google Sign-In)

- **Status:** proposed
- **Depends on:** native-app-and-calendar/4, community-email-policy/3
- **Gates:** required if Google Sign-In is exposed on iOS, plus private-relay policy (Decision 5)

Satisfy Guideline 4.8 whenever third-party social login is offered on iOS.

- Add Sign in with Apple to Sign In, invitation join, and account connection
  flows with equal visual prominence alongside Google Sign-In.
- Revoke Sign in with Apple tokens during account deletion
  ([Accounts Slice 3](accounts-and-owner-access.md#slice-3--delete-my-account)).
- Register Folkstead's outbound mail domain with Apple for private-relay email
  delivery, and implement Decision 5 for private-relay addresses on
  recipient-bound invitations and verified-email communities.
- Never auto-link two Folkstead accounts by matching email address alone.
- Note: hiding Google Sign-In on iOS until this slice ships belongs in
  [Community email Slice 3](community-email-policy.md#slice-3--sign-in-with-google),
  along with ensuring Google-only members have another way into iOS and in-app
  deletion.

**Verify** On-device tests for Sign in with Apple sign-in, join, connect,
disconnect, private-relay mail delivery, email-collision refusal, and token
revocation on account deletion.

### Slice 6 · App Store submission, signing, and review package

- **Status:** proposed
- **Depends on:** Slice 1, Slice 2, Slice 4, accounts-and-owner-access/1, accounts-and-owner-access/2, accounts-and-owner-access/3, community-admin/4
- **Gates:** production in ordinary mode (parity O4), community closure flow, account-deletion retention decision (Decision 4), paid-community iOS decision (Decision 6), Apple Developer account and macOS Xcode 26 build host (Decision 8), Slice 5 if Google Sign-In is shown on iOS, legal wording review, and store submission authorization

Build, validate, and package the release archive for TestFlight and App Store
Connect.

- **Build toolchain and targets:** Build on macOS with Xcode 26 and the iOS 26
  SDK (minimum deployment target iOS 16, set by Capacitor 9.1 and
  `@ebarooni/capacitor-calendar` 9.0).
- **Privacy manifest:** Add an app-level `PrivacyInfo.xcprivacy` declaring
  collected data types and required-reason APIs (including App Group
  `UserDefaults` if used, since `@ebarooni/capacitor-calendar` ships no privacy
  manifest).
- **Entitlements:** Verify Push Notifications, App Groups (on both the main app
  and Notification Service Extension targets, if Option B), and Associated
  Domains (if Slice 3 ships).
- **Store metadata and compliance:** Production app icon (no alpha), launch
  screen, iPhone screenshots (and 13-inch iPad screenshots if Universal),
  Privacy Policy / Terms / Support URLs, App Privacy nutrition labels, updated
  age-rating questionnaire (reflecting UGC), `ITSAppUsesNonExemptEncryption`,
  and EU trader status if distributing in the EU.
- **Reviewer setup:** Provision three reviewer accounts on a populated,
  non-public review community—(1) regular member, (2) community owner, and (3)
  disposable member account specifically for testing account deletion—all using
  password sign-in that needs no emailed verification code. Include step-by-step
  App Review Notes covering native push testing (using the owner synthetic test
  notification), EventKit calendar sync, UGC report/block/moderation, and a
  short screen-recorded demo video.

**Verify** Clean TestFlight install on a physical iPhone (and iPad), zero Xcode
/ App Store Connect validation warnings (including checking for any spurious
Reminders usage-string warning), and every item in the
[Pre-submission checklist](#pre-submission-checklist) passing.

## Pre-submission checklist

Run this checklist against the release candidate on TestFlight before clicking
**Submit for Review**.

| Check | Guideline | How to verify and expected result |
| --- | --- | --- |
| Ordinary production mode | 2.1, 4.2 | `GET https://folkstead.app/api/dev/demo` returns `404`; no Local Demo / Debug entry appears signed in or signed out; backend stays up throughout review |
| Bundled local assets | 4.2 | Release `capacitor.config.ts` and archive have no `server.url`, `allowNavigation`, or cleartext; app opens straight to Sign In or Your Communities |
| Native EventKit calendar sync | 4.2 | Physical iPhone: tap **Add to phone calendar** on a confirmed Meetup; inline explanation precedes iOS prompt; event appears in Apple Calendar and updates/removes on reschedule/cancel |
| Native APNs push + optionality | 4.2, 4.5.4 | Physical iPhone: declining push leaves all other features usable; allowing push delivers a test alert while backgrounded/closed with expected privacy wording and opens the target page on tap |
| No Android references on iOS | 2.3.10 | Inspect Help, Notifications settings, and native status copy on iOS; zero mentions of "Android" |
| Offline resilience | 4.2 | Launch and navigate in Airplane Mode on iPhone; in-app offline/retry screen renders instead of a blank screen or raw `WKWebView` error |
| Layout, Dynamic Type, and iPad | 2.4.1, 4.2 | Verify safe areas, keyboard avoidance in Chat, and larger iOS text sizes on iPhone SE, Dynamic Island iPhone, and iPad (plus rotation/multitasking if Universal) |
| External links | 4.2 | Tap a Meetup external video link on iOS; opens in `SFSafariViewController` and returns to the same Meetup screen on Done |
| In-app account deletion (member & sole owner) | 5.1.1(v) | TestFlight on iPhone: delete disposable member account from account menu; confirm sole owner can transfer or close their community and complete deletion without hitting a dead end |
| Terms / EULA, Privacy Policy, Support | 1.2, 5.1.1 | Public Terms, Privacy Policy, and deletion URLs return `200` signed out; new account must accept Terms before seeing community content; in-app support/contact route works |
| UGC filter, report, block, removal | 1.2 | Verify filtering, reporting (Chat, DMs, Discussions, profiles, Meetup text/photos), Discussion reply removal, and blocking behavior (matching Decision 3) on TestFlight |
| Sign in with Apple | 4.8 | Confirm either Google Sign-In is absent on iOS or Sign in with Apple appears alongside it with working private-relay sign-in and token revocation on deletion |
| Paid communities / billing | 3.1.1, 3.1.3 | Confirm no Stripe Checkout or unapproved external upgrade flow appears in the iOS app, and paid-community behavior matches Decision 6 |
| Privacy manifest, usage strings, entitlements | 5.1.1, Build | Archive built with Xcode 26 / iOS 26 SDK (min iOS 16); `PrivacyInfo.xcprivacy` included; `NSCalendarsFullAccessUsageDescription` and `NSCameraUsageDescription` present; zero unused entitlements or App Store Connect upload warnings (including Reminders) |
| Export compliance, age rating, EU trader | Metadata | `ITSAppUsesNonExemptEncryption` set; updated age-rating questionnaire completed; App Privacy nutrition labels match collected data; EU trader status completed if distributing in EU |
| Reviewer credentials and notes | 2.1 | Member, owner, and disposable deletion accounts sign in with password only (no emailed code); Review Notes include push test steps, EventKit steps, UGC SLA, and short demo video |

## Reference

Inspected Virtue Crew at
[`59f08a4`](https://github.com/octadecimal/virtue-crew/tree/59f08a4f1139973cdc8a1db63acb170598594282)
(as recorded in [Native app and phone calendar](native-app-and-calendar.md#reference)):
Virtue Crew ships an Android Capacitor project only and has no iOS project,
APNs push transport, Sign in with Apple flow, or App Store submission checklist.
No equivalent exists in the reference repository.
