# Development guide

[Back to README](../README.md)

This guide covers running Folkstead locally, the persona demo, and the checks CI runs. Contributor and delivery rules live in [AGENTS.md](../AGENTS.md).

## Run locally

Use Node.js 24.19.0 and pnpm 12.26.0. From the repository root:

```sh
npx --yes pnpm@12.26.0 install --frozen-lockfile
npx --yes pnpm@12.26.0 dev
```

Open [Folkstead](http://127.0.0.1:5173), create an account with a test address such as `owner@example.test`, and open the [local test inbox](http://127.0.0.1:5173/dev/inbox) to verify it. Use a second browser profile or private window to sign up as the invited member. Verification, invitation, and recovery messages go to this stack's loopback inbox in development. The inbox is held in memory for the lifetime of the API process and is available to anyone who can use that local stack. Use test data.

Open **Meetups** after joining a community. Propose a meetup with a future date and planning time zone. In the other browser profile, reply to the proposal. Back in the organizer profile, confirm it and check that the reply still counts. Changing the time or joining details asks members to reply again.

The browser port defaults to 5173 and the API port defaults to 3001. Set `FOLKSTEAD_WEB_PORT`, `FOLKSTEAD_API_PORT`, and `FOLKSTEAD_DATA_DIR` in the launch shell to use an isolated stack. The [environment example](../.env.example) lists the settings read from the process environment. Stop only this stack with Ctrl+C in the terminal where you started it.

`FOLKSTEAD_STAFF_EMAILS` is optional and holds a comma-separated list of platform staff emails. An account with a listed, verified email can review reports about a community's only owner at `/staff/reports` and has no other access to any community. Unset means there are no staff, and such reports cannot be submitted. Setting it on the hosted server is an operator decision.

`FOLKSTEAD_NATIVE_ORIGINS` is optional and holds a comma-separated list of exact WebView origins of the [Android app](android-app.md) that may make credentialed API requests. Production accepts only `https://android.folkstead.app`; development also accepts `http://localhost`. Any other value stops the API at startup, and unset leaves behavior unchanged. Enabling it on the hosted server is a deployment change that needs separate approval.

`FOLKSTEAD_CLIENT_ADDRESS=cloudflare-tunnel` makes Better Auth use only `CF-Connecting-IP` for sign-in rate limits. Use it when Cloudflare Tunnel is the API's only external ingress and explicitly set `FOLKSTEAD_API_HOST=127.0.0.1`. Unknown modes or a missing or different host in tunnel mode stop startup. Auth requests without a single valid client IP in the header get HTTP 400. Leave the setting unset behind Caddy to use its `X-Forwarded-For` header. [Cloudflare's visitor IP header guidance](https://developers.cloudflare.com/fundamentals/reference/http-headers/#trust-visitor-ip-headers).

The checkout-owned local demo and browser tests use synthetic Web Push delivery. Set `FOLKSTEAD_WEB_PUSH=1` to use the same synthetic transport on a regular development stack. In production, that setting enables the real Web Push transport for a regular site only. The hosted demo keeps device alerts unavailable.

SQLite and logo files persist under `.folkstead/` by default. The API applies committed migrations on startup. To generate a migration after updating the Drizzle schema, run `npx --yes pnpm@12.26.0 db:generate --name describe_change` and review the generated SQL and metadata. Treat the configured data directory as private operator data.

## Local demo

```sh
npx --yes pnpm@12.26.0 dev:demo
```

Open the **Demo preview** URL printed in the terminal, ending in `/dev/demo`.
To test browser passkeys in the local demo, open the same port at
`http://localhost:<port>/dev/demo`. Passkeys are tied to the relying-party
hostname. The tailnet relay can preview username and password sign-in.
The signed-out page offers **Seed examples** and **Reset and reseed**. Then choose a
person from the list (Dylan H, Mary B, Kyle G, Jan G, John C, Debbie N, Val M, or Lisa M)
and choose **Enter as**. No login details are needed. A fresh seed or reset creates nine
lived-in communities that share 25 people, each with the same name everywhere:

| Community | Owner | Active members |
| --- | --- | --- |
| Rummikub | Mary B | 12 |
| Mahjong 1 | Kyle G | 10 |
| Mahjong 2 | Jan G | 8 |
| Samba 1 | Kyle G | 18 (plus one suspended member to restore from **Admin**) |
| Samba 2 | Mary B | 14 |
| Poker Night | John C | 6 |
| Social Group 1 | Debbie N | 20 (includes both Debbie N and Debbie S) |
| Social Group 2 | Val M | 11 |
| Social Group 3 | Lisa M | 5 |

Mary B and Dylan H belong to all nine; Dylan H owns none. The other 17 people have no
login and fill the member lists and the Selected Members picker. Each community has
Discussions, Meetups (past, proposed, confirmed, cancelled, and rescheduled with change
notices; open time ballots in the larger groups), Chat and Announcements with unread
messages, reactions, quotes, pins, and shared items, plus Profile Dates shared with the
community, with selected members, or kept private. Every person has something to reply
to, unread messages, and a change notice. As an owner, choose **Admin → Profile Fields**
to explore the layout; Samba 1 has a nested section. Use another browser profile to compare people.

Plain **Seed examples** only fills in missing Profile Date settings in an existing sandbox.
To load these examples there, choose **Reset and reseed**.

Seeding is repeatable and keeps edits. Reset is immediate: it removes **every
user and community in this checkout's demo sandbox**, including newly created
ones, sessions, invitations, conversations, Meetups, uploaded logos, and inbox
messages, then creates fresh examples. Other worktrees, ordinary `.folkstead/`
data, and production data are separate. The demo uses verified `.test` accounts;
the ordinary signup and password rules still apply to accounts you create.

Demo SQLite, logos, and the process ownership lock live in this checkout's
ignored `.folkstead-demo/` directory. Each checkout uses a distinct auth cookie
name and preferred loopback port pair. A sandbox ownership marker prevents demo
mode from claiming populated ordinary storage, and ordinary mode refuses marked
demo storage. These ports are stable across restarts
when available; occupied ports fall back to free ports, so always check the
printed URL. Browser and API binds are strict. Leave `FOLKSTEAD_DATA_DIR` unset:
local demo mode rejects directory overrides and linked storage paths. Only one demo API can own a checkout's sandbox at a time; its operating
system lock is released even after an abrupt stop. API mutations require the
exact browser origin. Demo API endpoints are absent in ordinary development and
production, and production builds show the demo pages only when the API serves
them. The operator-enabled [hosted demo](plans/deployment.md#public-demo-mode) is
the only production use.

Keep the launch terminal running while using the preview. Ctrl+C stops this demo
stack. Restart the command to reload API changes; Vite updates browser changes.
Persistent demo data survives restarts. Entering a different persona reloads the
browser to clear the previous persona's client state. A reset invalidates every
old demo session; enter again from `/dev/demo` afterward.

## App version

The version starts at `0.0.0` on the repository's first commit, `ad6d0133ef63235e1efee10df3711623ef905676`. Each first-parent commit after it (a merge or squash commit) bumps the version once, using the strongest change among the non-merge commits it introduces. Merge commit subjects are ignored.

| Commit | Bump |
| --- | --- |
| An exclamation mark before the subject colon (`feat!:`), or a `BREAKING CHANGE` or `BREAKING-CHANGE` footer | major |
| `feat` | minor |
| `fix`, `docs`, `ci`, `chore`, `refactor`, `perf`, `style`, `test`, `build`, `revert` | patch |

Version 1.0.0 therefore needs a deliberate breaking change, such as `feat!:` or a `BREAKING CHANGE` footer.

Master uses squash merges through the merge queue, so each landing commit counts once. Its subject (the PR title for a multi-commit PR, or the single commit's subject) and any `BREAKING CHANGE` footer decide the bump. Bullet lines in the squash body do not count.

PR builds compute the version from GitHub's test merge. CI passes it to the web build as `FOLKSTEAD_APP_VERSION`, and passes the PR number as `FOLKSTEAD_PR_NUMBER` so the newest release links to the PR rather than to the test merge commit. Local builds show `0.0.0-dev`, from the root package version. Run `node tools/app-version.ts` to print the version for your checkout.

The web build also reads the changelog from git history: one release per version, newest first, with its date, its commit subjects, and a link to its PR (or its commit when it landed without one). The account menu shows the version; choosing it opens the changelog in a dialog. The commit subjects are public, because the repository is. Run `node tools/app-version.ts --changelog <file>` to write the same history as JSON locally; add `--pr <number>` (what `FOLKSTEAD_PR_NUMBER` does in the web build) to name the newest release's pull request.

A release build also publishes the history as `/changelog.json` (the dev server serves it fresh from git). A running release build checks it on load, every three minutes, and when the window regains focus or becomes visible. When a release newer than the one loaded exists, it offers "A new version is available" with what changed, and `OK, refresh` reloads the current URL. The prompt never interrupts a modal dialog or a form marked `data-release-editing` (unsaved input or a save in progress); mark any new form that holds a draft the same way. Escape dismisses it for that version only. `-dev` builds never prompt.

CI rejects commit subjects and PR titles that are not Conventional Commits. In the merge queue it also checks the subject of each commit that will land on master.

## Checks

```sh
npx --yes pnpm@12.26.0 lint
npx --yes pnpm@12.26.0 typecheck
npx --yes pnpm@12.26.0 test
npx --yes pnpm@12.26.0 build
npx --yes pnpm@12.26.0 exec playwright install chromium
npx --yes pnpm@12.26.0 e2e
```

Before pushing, run lint, type checks, unit tests, the build, and the browser journeys for the features your change touches; name their spec files, which Playwright matches by path, for example `npx --yes pnpm@12.26.0 e2e chat-mentions`. CI runs the full suite as the source of truth. Run every journey locally only to debug a CI failure or when CI is unavailable.

In CI, a pull request that changes only feature libraries skips the journeys that never reach those features; any change to an app, a shared library, or the browser suite runs all of them. The merge queue always runs every journey. See Slice 12 in [CI conflicts and monorepo structure](plans/ci-and-monorepo-structure.md).

The browser suite starts and stops a test API and Vite server, and deletes its temporary SQLite and logo data on exit. Locally it picks free web and API ports and prints them, so several runs can share a machine; set `FOLKSTEAD_E2E_WEB_PORT` and `FOLKSTEAD_E2E_API_PORT` to choose them. CI uses ports 5273 and 3273. Failed test traces in `test-results/` can contain test account or invitation data.

The build places browser assets in `dist/web` and the API entry point in `dist/api/apps/api/src/main.js`. Run that entry point from the repository root so it can find the committed migrations and browser build. Production mode requires an HTTPS origin, an explicit auth secret, and TLS SMTP settings supplied through the environment. The [deployment plan](plans/deployment.md) and [VM runbook](../deploy/gce/README.md) cover the hosted release.
