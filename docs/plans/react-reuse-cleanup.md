# React reuse cleanup

Status: Implemented; all eight slices merged by Dec 13, 2026. Proposed on
Dec 12, 2026, from an audit of `apps/web`, `libs/ui`, and
`libs/contracts` at `163e4fc`. The four open questions were decided the same
day (see [Decisions](#decisions)). On Dec 12, 2026, the user authorized all
eight slices, one PR per slice, run in order. After Slice 1 merged, the user
approved merging Slices 2–8 once local checks, a smoke check, and CI pass,
without a separate testing pause.

| Slice | Status |
| --- | --- |
| 1. Import aliases | Implemented |
| 2. Access checks and `useLoad` | Implemented |
| 3. `InlineError` | Merged in [#146](https://github.com/folkstead/folkstead/pull/146) |
| 4. Date formats | Merged in [#155](https://github.com/folkstead/folkstead/pull/155) |
| 5. Chat thread parts | Merged in [#163](https://github.com/folkstead/folkstead/pull/163) |
| 6. Chat thread hooks | Merged in [#167](https://github.com/folkstead/folkstead/pull/167) |
| 7. Profile Fields settings | Merged in [#158](https://github.com/folkstead/folkstead/pull/158) |
| 8. Discussions folder | Merged in [#166](https://github.com/folkstead/folkstead/pull/166) |

[Planning index](../plans.md) · [Engineering principles](../engineering-principles.md)

**Goal** Remove repeated code where one shared piece makes its callers shorter,
and split two components that hold several responsibilities. Members see no
change, so each slice's outcome is stated for contributors.

## Findings

Counts are at `163e4fc` in `apps/web/src`, excluding specs unless noted.

| Finding | Evidence |
| --- | --- |
| Inline error paragraphs | 74 `<p>` elements with `className="error"` and `role="alert"` in 34 files; `libs/ui` has no component for them |
| Access-denied check | `accessDenied` in `state.ts` is rewritten by hand at 6 sites; `meetupAccessDenied` is an alias of it with 4 call sites |
| Hand-rolled loading | 15 sites manage their own abort, stale-result guard, and status. Four fit one hook |
| Large components | `ChatThread` (`chat.tsx` 317–841: 16 `useState`, 21 `useRef`, 8 effects); `SettingsForm` (`profile-date-settings.tsx` 40–537); `router.tsx` (990 lines) |
| Date formatting | 20 `new Intl.DateTimeFormat` calls. Medium date with short time is repeated in 3 files, and the Meetup start format in 3 |
| Imports into `libs` | Web: 232 lines in 81 files, specs included, three to six levels deep. API: 165 lines in 65 files, all four levels. Browser tests: 17 files |
| Placement | Discussions live in `routes/conversations.tsx`, with their API path helpers |

## Slices

One PR per slice, each from fresh `master`. Slices do not depend on each other
unless noted; the order limits rework.

| Slice | Outcome for contributors | Order and conflict risk |
| --- | --- | --- |
| 1. Import aliases | Web code imports `@folkstead/ui/*` and `@folkstead/contracts/*` | First: every later slice adds imports. Touches 81 files, so run it when no web PR is open |
| 2. Access checks and `useLoad` | One access-denied check; one hook for simple client loads | Touches Chat and the switcher |
| 3. `InlineError` | One inline error component | Touches 34 files; scripted like Slice 1 |
| 4. Date formats | One posted-at format and one Meetup start format | Small |
| 5. Chat thread parts | `chat.tsx` holds the thread only; pins, rows, and the composer have their own files | Conflicts with any open Chat PR |
| 6. Chat thread hooks | Message sync and read position are hooks | After 5; same risk |
| 7. Profile Fields settings | `SettingsForm` composes an inspector, a structure list, and a save hook | Run before or after the additional widgets in [profile fields](profile-fields.md), not alongside |
| 8. Discussions folder | Discussions live in `features/discussions` | Wait until open Discussions PRs merge |

The audit proposed the loader hook first. Aliases go first here because they
are mechanical, and every other slice would otherwise add deep relative
imports that Slice 1 would then rewrite.

### Rules for every slice

- No change to markup roles, copy, focus, timing, or requests. A behavior
  change found on the way is reported and left for its own PR. The one
  planned exception is the two announcement fixes in Slice 3.
- Keep refresh on focus, abort on unmount and on a superseding request, route
  invalidation on denied access, retry controls, duplicate-submit guards,
  `role="alert"`, and the 200ms loading delay. The
  [first journey review fixes](first-journey-review-fixes.md) and
  [loading states](loading-states.md) define these.
- New APIs are typed under `strict`, `noUncheckedIndexedAccess`, and
  `exactOptionalPropertyTypes`. Optional props that callers may pass as
  `undefined` are declared `?: T | undefined`, as in `libs/ui`. No `any`,
  double assertions, or non-null assertions.
- Verify with `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and
  `pnpm e2e`. CI runs the same targets as
  `nx run-many -t lint typecheck test build`, then `nx run-many -t e2e`.
- No design review is needed. Start the local preview only to walk the slice's
  smoke checklist at 390px and 1280px.
- Rebase Slices 1 and 3 by rerunning their codemod on fresh `master`, not by
  resolving conflicts by hand.

## Slice 1: Import aliases

**Scope** Every import of `libs/ui/src/*` and `libs/contracts/src/*` under
`apps/web/src`, specs included. The two CSS imports in `styles.css` stay.

**Add**

- `paths` in `apps/web/tsconfig.json`, not `tsconfig.base.json`:
  `"@folkstead/ui/*": ["../../libs/ui/src/*"]` and
  `"@folkstead/contracts/*": ["../../libs/contracts/src/*"]`.
- The same two entries as `resolve.alias` in `apps/web/vite.config.ts`. That
  one config serves the dev server, `build`, `build-native`,
  `build-native-debug`, Vitest, and the browser tests, which spread it. If
  this Vite version's built-in tsconfig paths option covers all of those, use
  it so the mapping is stated once.
- A `no-restricted-imports` rule in `eslint.config.mjs`: `apps/web` may not
  reach into `libs/*/src` by relative path, and `libs` may not import from
  `apps`.

**Decisions**

- Subpath aliases, no `index.ts`. Imports map one to one to today's files. A
  barrel would merge 14 contract modules into one namespace for no gain.
- The API keeps relative imports. It compiles with `tsc` under `NodeNext`,
  which does not rewrite `paths`, so an alias would fail in the release
  unless the build gained a rewrite step or package exports. Its imports are
  uniform at four levels. Keeping `paths` out of the base config stops API
  code from type-checking an alias it cannot run. The browser tests also stay
  relative.
- No `project.json` for the libraries and no Nx module-boundary rule. That
  rule needs `@nx/eslint-plugin`, library projects, and tags. The lint rule
  above covers the two boundaries that matter today.
- The native app consumes the web build and needs nothing.

**As implemented** The audit counts held on `67bd88c`: 232 import lines in 81
files. Vite 8.4's built-in `resolve.tsconfigPaths` reads the mapping from
`apps/web/tsconfig.json`, so it is stated once. The codemod rewrites each
specifier in place and can be rerun on a rebase; rerun on `63f5245` it
rewrote 238 lines in 82 files. The spec that reads
`libs/ui/src` files as text, to check its styles, keeps its file path.

**Tests** No new tests. Type checking and the build fail on an unresolved
alias.

**Verify** Also run `pnpm exec nx run web:build-native`. No relative import
of `libs` remains under `apps/web/src`.

**Smoke** Sign in, open a community, open Chat, and open a Meetup in the dev
server and in the built app.

## Slice 2: Access checks and `useLoad`

**Access checks** Use `accessDenied` at `chat-search.tsx:72`, `chat.tsx:277`,
`direct-messages.tsx:205`, `unread-feeds.tsx:42`,
`profile-date-settings.tsx:32`, and `profile-date-editor.tsx:79`. Delete
`meetupAccessDenied` from `features/meetups/resource.ts` and update its four
call sites. Checks for 401 alone, in the Communities Dashboard, the switcher,
usual times, calendar sync, and the router, mean an expired session and stay
as they are.

**Add** to `apps/web/src/state.ts`:

```ts
type LoadState<T> =
  | { status: "idle" | "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; error: unknown };

function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, options: {
  /** What is loaded. A new key discards the previous result. */
  key: string;
  /** Reloads when it changes, keeping the current result on screen. */
  revision?: string | number | undefined;
  /** False skips loading, such as while a menu is closed. */
  enabled?: boolean | undefined;
  refreshOnFocus?: boolean | undefined;
  /** Runs for each failure that was not aborted or superseded. */
  onError?: ((error: unknown) => void | Promise<void>) | undefined;
}): { state: LoadState<T>; data: T | undefined; reloading: boolean; reload: () => void };
```

`data` is the last result for the key. `reloading` is true while a request
runs with a result or an error on screen; it drives pending retry buttons.

**Adopt** in four sites:

- `UnreadFeeds`: the error stays visible while the route revalidates.
- The community switcher's list and unread totals: two calls, enabled while
  the menu is open.
- `PinnedMessages`: `revision` carries the page cursor and the refresh count.
  The denied latch that stops reloads until **Retry pinned messages** becomes
  `enabled`.
- The report preview in `chat-reports.tsx`.

The last two test the API. If either needs an option beyond the sketch, leave
it bespoke. If fewer than three sites get shorter, drop the hook and ship the
access checks alone.

**Stays bespoke**

| Site | Why |
| --- | --- |
| `ReleaseUpdate` in `changelog.tsx` | Polls a static file on an interval; failures are silent |
| `chat-search.tsx` | Stream wakeups queue one reload behind the request in flight. Abort and restart could starve results in a busy feed |
| `communities-dashboard.tsx` | Three coordinated sections, a session check before each refresh, and data hidden while the tab is hidden |
| `community-home.tsx` | Rechecks route access before showing private content and hides it on blur |
| `useBallotList` | A snapshot keyed to route data, reloaded by the Meetups list; failure is `null` by design |
| `account-menu.tsx`, `suggested-times.tsx`, `usual-times-reminder.tsx` | A few lines each with no visible state. The last two sit in active Meetup work |
| `chat-nav-unread.ts`, `direct-inbox.ts`, `useMemberDirectory`, `ChatThread` | A module store, an event-driven count, an imperative load that returns data, and live sync |

**Rejected**

- TanStack Query. A cache becomes a second owner of server data beside route
  loaders, needs invalidation and community-scoping rules, and adds a
  dependency for four sites.
- Extending `useRefreshedResource`. It starts from route data and denies by
  revalidating the route. These sites have no route data.
- Route loaders for these panels. They are menus and page sections, not
  routes.
- A generic data layer.

**As implemented** The references held on `086c684`, except the
Profile Fields settings check, which is a local helper at line 33 and now
calls `accessDenied`. `useLoad` was adopted in three sites: `UnreadFeeds`,
`PinnedMessages`, and the switcher. It was built on PR #124's preload, which
loads once on mount and refreshes on each open, with `enabled` true before the
first open. The report preview stays bespoke. It maps 409, 404, and 400 to
their own states, refreshes the thread on a newer message version, and
overwrites its result after a submit, so it would need options beyond the
sketch. Two small differences: `UnreadFeeds` returns to its loading state when
the community changes, instead of briefly keeping the previous community's
counts, and neither site reloads when the router object changes.

**Tests** Add hook tests: abort on unmount; a superseded result is ignored;
the result is kept across `revision` and `reload`; `enabled: false` sends
nothing; focus reloads only when asked; `onError` runs once per failure. Rely
on `journey.spec.tsx` (unread activity), `community-switcher.spec.tsx`,
`chat.spec.tsx` (pins), and the browser specs for Chat, Chat reports, the
switcher, and Home.

**Smoke** With the API stopped, Home shows the unread error and **Try again**
recovers. The switcher preloads its list and refreshes it on each open. Pins page with
**Earlier pins** and refresh on focus. The report panel shows what will be
shared.

## Slice 3: `InlineError`

Status: implemented in [#146](https://github.com/folkstead/folkstead/pull/146).

**Add** to `libs/ui/src/controls.tsx`:

```tsx
/** An inline error announced when it appears. Renders nothing without a message. */
export function InlineError({ className = "", children, ...props }: Omit<ComponentProps<"p">, "role">) {
  if (children === undefined || children === null || children === false || children === "") return null;
  return <p className={`error ${className}`.trim()} role="alert" {...props}>{children}</p>;
}
```

The name is `InlineError`, not `FormError`, because about a third of the
sites report a failed load.

**Scope** All 74 sites, plus the two fixes below. Five pass props through: `id` in `unread-feeds.tsx`,
`id` and `tabIndex` on the conflict message in `profile-date-settings.tsx`,
and `meetup-page-error` in `ballot-details.tsx`, `meetup-details.tsx`, and
`meetup-form.tsx`. Add a `no-restricted-syntax` selector beside the
loading-text rule so a new `<p className="error">` fails lint.

**Announcement fixes** Three `.error` elements had no `role="alert"`. This was
not intended; each was decided on Dec 12, 2026:

- "Failed to send" in `chat.tsx` becomes `InlineError`. It reports the
  member's own action, so it is announced at once.
- The consent error in `join.tsx` becomes `InlineError` and keeps its `id`, so
  the checkbox's `aria-describedby` still names it. Today it is announced only
  if the member returns to the checkbox.
- The catch-up error in `chat.tsx` stays polite. It reports a background
  refresh and sits in the chat status slot, which is already `aria-live="polite"`;
  an alert there would interrupt and announce twice. Change its `span` to the
  shared `.error` paragraph only if that keeps the slot's layout.

Add tests that the send failure and the consent error are announced as alerts.

**Stays as is** `Field`'s error `span`.

**As implemented** On `93ee0fe` there were 81 alert paragraphs in 39 files,
up from 74 at the audit. A codemod converted them, keeping `id`, `tabIndex`,
and the `meetup-page-error` class, and it can be rerun on a rebase. Where the
condition was the message itself, as in `{error && …}`, the condition was
dropped, because `InlineError` renders nothing without a message. The send
failure and the consent error were converted by hand. The catch-up error stays
a polite `span` in the status slot; it keeps the `error` class, and the lint
rule rejects only a `p` with that class.

**Tests** Add to `controls.spec.tsx`: role, class, pass-through props, and
nothing rendered for an empty message. Add the two announcement tests above. The existing `[role="alert"]`
assertions cover the call sites.

**Smoke** Submit sign-in with a wrong password, save a Meetup with an empty
title, load Home with the API stopped, join without accepting the guidelines,
and send a Chat message while offline. Each error appears in place.

**Docs** In the [UI style guide](../ui-style-guide.md) Feedback and States
section, name `InlineError` for inline errors: announced as an alert, except a
background refresh error, which stays polite in a live region.

## Slice 4: Date formats

Status: implemented in #155.

**As implemented** `chat-photo.tsx` held a fourth copy of the posted-at
format and now uses `formatPostedAt` too. The Communities Dashboard no longer
has a Meetup start copy: since PR #141 its agenda shows only the hour and
minute in a named zone under day headings, so it keeps its own format.

**Add**

- `formatPostedAt(value: string): string` in a new `apps/web/src/posted-at.ts`:
  medium date with short time. Replace `formatTime` in `chat.tsx:155`, the
  inline formatter in `chat-search.tsx:155`, and `postedAt` in
  `conversations.tsx:29`.
- `formatMeetupStart(startAt: string): string` in
  `features/meetups/meetup-time.tsx`, sharing its options with `timeRange`.
  Replace the copies in `meetup-change-notice.tsx:18`,
  `communities-dashboard.tsx:36`, and `community-home.tsx:19`.

**Stays distinct**

- `timeRange`, `wallTime`, `time-choice.tsx`, and `suggested-times.tsx`.
  These compute in a named zone. `timeRange` labels zones only across a clock
  change, the rule PR #86 set.
- UTC date-only formatters in `changelog.tsx` and `member-profile-layout.tsx`.
- Single-use formats: `formatClock`, the day divider, the report date, and
  the ballot's short time.

**Keep** No zone label on any posted-at or Meetup start time.

**Tests** Unit tests that both functions match the current output for a fixed
instant and carry no zone name.

**Smoke** Compare times on pins, search results, a discussion, Home, the
Communities Dashboard, and a reschedule notice before and after.

**Docs** In the [UI style guide](../ui-style-guide.md), name `formatPostedAt`
and `formatMeetupStart`, with no zone label on either; times computed in a
named zone keep their own rule.

## Slice 5: Chat thread parts

Status: implemented in #163.

**As implemented** `chat.tsx` had grown to 1005 lines, and the move took it
to 579. `newerMessage` and `attachmentQuote` moved to `thread-messages.ts`
with the merge they serve. The photo refusal messages and the touch-keyboard
check moved to `chat-composer.tsx`, and `useComposerDraft` also owns the
photo error. `PinnedMessages` takes the feed's API path as a `feedBase` prop
instead of calling `chatPath`, so no new file imports a value from `chat.tsx`;
they import only the `ThreadSource` type. `ChatThread` computes the reply
preview from its message cache and passes it to `ChatComposer`.

**Scope** Move code out of `features/chat/chat.tsx` (886 lines) without
changing it:

- `PinnedMessages` to `chat-pins.tsx`.
- The Meetup, discussion, and attachment cards, `ChatNotice`, and
  `ChatMessageRow` to `chat-message-row.tsx`.
- `mergeMessages`, `groupsWithPrevious`, `dayDivider`, and `useToday` to
  `thread-messages.ts`; `chat.spec.tsx` imports them from there.
- The composer form to `chat-composer.tsx`: a `ChatComposer` component and a
  `useComposerDraft(key, …)` hook that owns the draft, reply, attachment, the
  one-attachment choice, the share menu, and their announcements.

`ChatThread` keeps sending and the outbound message, because a sent message
merges into the timeline. `ThreadSource` and `chatPath` stay in `chat.tsx`.

**Keep** Drafts, replies, and attachments persist per community, member, and
thread through `draft-store`. A retry reuses the idempotency key. Enter sends
only without a touch keyboard. Focus returns to the composer after an
attachment decision. `data-release-editing` still marks an unsent draft.

**Tests** No new tests. `chat.spec.tsx`, `direct-messages.spec.tsx`, and the
browser specs for Chat, Chat history, direct messages, and sharing a
discussion exercise the thread through its page components and must pass
with only the import change.

**Smoke** In Community Chat and a direct conversation: send, reply, share a
Meetup, choose between two attachments, fail a send offline and retry, then
leave and return to find the draft.

## Slice 6: Chat thread hooks

Status: implemented in #167.

Depends on Slice 5.

**As implemented** `chat.tsx` went from 579 to 313 lines. `ChatThread` keeps
the outbound message, sending, and the composer. `useThreadSync` takes a
`links` ref that `ChatThread` fills after `useChatScroll` and
`useReadPosition`, which both need the sync's messages; the sync reads it only
from effects and callbacks. Its `updateMessages` captures the scroll anchor and
then merges, so sending and message changes in `ChatThread` use it too.
`useReadPosition` owns raising the read sequence from a new initial page.

**Add**

- `useThreadSync` in `use-thread-sync.ts`: the messages, the newest-version
  map, the change cursor, older and newer pages, catch-up, window reload, and
  the live connection with its focus, online, and visibility handlers.
- `useReadPosition` in `use-read-position.ts`: the read sequence, the
  visibility observer, and advancing the read position.

`ChatThread` passes the scroll anchor and the read callbacks between
`useChatScroll` and the two hooks through refs, as it does now.

**Keep** One catch-up at a time, with one queued behind it. A reset reloads
the window around the linked or first visible message. Going online aborts
reads and reconnects. The read position does not advance in a linked-message
view, while hidden or unfocused, or while an inline form is open. The scroll
anchor is captured before every merge.

**Tests** No new tests; the Slice 5 list applies. Do not add tests that
mirror the hook boundaries.

**Smoke** With two members: a live message arrives, **Jump to bottom** counts
new messages, earlier messages load, unread counts clear on reading, and the
thread catches up after going offline and back.

**Docs** In [engineering principles](../engineering-principles.md) Structure
and ownership, add when to split: a component holding several independent
state machines (`ChatThread` held 16 `useState`, 21 refs, and 8 effects) moves
each into its own hook or part, rather than meeting a line limit.

## Slice 7: Profile Fields settings

Status: implemented in #158.

**As implemented** `useSettingsDraft` takes `save(event, { blocked, onInvalid,
focus })` and `reload(onLoaded)`: the form passes whether a new field is
pending and its own selection and focus callbacks. `groupName` moved to
`profile-date-structure.tsx`. The required-member counts stay in the form.

**Scope** `SettingsForm` in `features/profile-dates/profile-date-settings.tsx`.

**Add**

- `FieldInspector` and `GroupInspector` in `profile-date-inspector.tsx`, from
  the inner functions at lines 341–464.
- `FieldList` and `GroupHeader` in `profile-date-structure.tsx`, from lines
  279–333.
- `useSettingsDraft(communityId, initial)` in `use-profile-date-settings.ts`:
  the draft, the last saved settings, conflict and unavailable state, save,
  and reload. It reports the first invalid field or group; the form selects
  and focuses it.

`SettingsForm` keeps selection, the pending new field, focus, and layout
edits.

**Keep** A 409 keeps the draft, focuses the conflict message, and disables
**Save changes** until **Discard draft and reload**. Settings are read again
after a save. The form is disabled while saving. Announcements and focus
targets keep their ids. The form remounts per community.

**Tests** No new tests. Rely on `profile-date-settings.spec.tsx`,
`profile-choice.spec.tsx`, and the browser specs for profile dates, selected
members, and Volunteer interests.

**Smoke** Add a date and a choice field, drag a field between sections,
rename a section, save, then save from a second tab to see the conflict
message.

## Slice 8: Discussions folder

Status: implemented in #166.

Move `routes/conversations.tsx` to `features/discussions/discussions.tsx`
and `threadsPath` and `threadPath` to `features/discussions/resource.ts`,
as Meetups has. `router.tsx` is the only importer. The folder and file names
match what members see. The contract (`conversation`), API paths, routes, and
exported component names stay as they are; renaming those is out of scope.

**Tests** None. **Smoke** Open Discussions, post, and reply.

**Docs** In [engineering principles](../engineering-principles.md) Structure
and ownership, state that feature code lives in `features/<name>`, named for
what members see, with its API path helpers; `routes/` holds route wrappers
and the shell.

## Not proposed

- **Splitting `router.tsx`.** The file is the route table plus the shell. The
  root route renders `Shell`, and `Shell` reads the `secure` and `community`
  routes, so moving either creates an import cycle. Each route is a thin
  loader and wrapper, which is what a route file is for. Slice 1 shortens its
  imports. Revisit if a route gains logic that belongs to a feature.
- **Aliases for the API and browser tests.** See Slice 1.
- **A caching or query library.** See Slice 2.

## Decisions

Confirmed by the user on Dec 12, 2026:

- **API aliases: no.** The API keeps its uniform four-level relative imports.
  An alias would need a rewrite step or package exports in the release build,
  a new way for a release to fail with no behavior gained. Revisit if the
  libraries become packages.
- **Unannounced errors were not intended.** Two become alerts and the
  background catch-up error stays polite; see Slice 3.
- **Component name: `InlineError`.**
- **Folder name: `features/discussions`**, matching what members see.

## Before each slice

Check open PRs (`gh pr list`) when a slice is authorized. Start Slices 1 and 3
when no web PR is open, Slices 5 and 6 when no Chat PR is open, and Slice 7
when no Profile Fields PR is open.
