# Folkstead

A platform for independent online and in-person communities. The first working slice covers creating a community, inviting a member, and starting a conversation. See the [planning index](docs/plans.md) for scope and [contributor instructions](AGENTS.md) for delivery requirements.

Community members can also propose one-off Meetups, RSVP, and confirm the time when they are the organizer. Meetups support in-person, online, and hybrid participation.

## Run locally

Use Node.js 24.19.0 and pnpm 12.26.0. From the repository root:

```sh
npx --yes pnpm@12.26.0 install --frozen-lockfile
npx --yes pnpm@12.26.0 dev
```

Open [Folkstead](http://127.0.0.1:5173), create an account with a test address such as `owner@example.test`, and open the [local test inbox](http://127.0.0.1:5173/dev/inbox) to verify it. Use a second browser profile or private window to sign up as the invited member. Verification, invitation, and recovery messages go to this stack's loopback inbox in development. The inbox is held in memory for the lifetime of the API process and is available to anyone who can use that local stack. Use test data.

Open **Meetups** after joining a community. Propose a meetup with a future date and planning time zone. In the other browser profile, reply to the proposal. Back in the organizer profile, confirm it and check that the reply still counts. Changing the time or joining details asks members to reply again.

The browser port defaults to 5173 and the API port defaults to 3001. Set `FOLKSTEAD_WEB_PORT`, `FOLKSTEAD_API_PORT`, and `FOLKSTEAD_DATA_DIR` in the launch shell to use an isolated stack. The [environment example](.env.example) lists the settings read from the process environment. Stop only this stack with Ctrl+C in the terminal where you started it.

SQLite and logo files persist under `.folkstead/` by default. The API applies committed migrations on startup. To generate a migration after updating the Drizzle schema, run `npx --yes pnpm@12.26.0 db:generate --name describe_change` and review the generated SQL and metadata. Treat the configured data directory as private operator data.

## Local demo

```sh
npx --yes pnpm@12.26.0 dev:demo
```

Open the **Demo preview** URL printed in the terminal, ending in `/dev/demo`.
The signed-out page offers **Seed examples**, **Reset and reseed**, and
**Enter as Alex**, **Enter as Blair**, or **Enter as Casey**. No login details
are needed. Alex owns The Sunday Table and belongs to Trail Companions under a
different display name, A. Rivers. Blair owns Trail Companions; Casey belongs
only to The Sunday Table. Use another browser profile to compare members.

Both example communities include configured Profile Dates. As Alex or Blair,
open the community you own and choose **Admin → Profile fields** to explore the
sample layout. Members can enter their own dates from **Profile**.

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
demo mode rejects directory overrides, linked storage paths, and production
mode. Only one demo API can own a checkout's sandbox at a time; its operating
system lock is released even after an abrupt stop. API mutations require the
exact browser origin. The demo page is excluded from production builds and demo
API endpoints are absent in ordinary development and production.

Keep the launch terminal running while using the preview. Ctrl+C stops this demo
stack. Restart the command to reload API changes; Vite updates browser changes.
Persistent demo data survives restarts. Entering a different persona reloads the
browser to clear the previous persona's client state. A reset invalidates every
old demo session; enter again from `/dev/demo` afterward.
## Checks

```sh
npx --yes pnpm@12.26.0 lint
npx --yes pnpm@12.26.0 typecheck
npx --yes pnpm@12.26.0 test
npx --yes pnpm@12.26.0 build
npx --yes pnpm@12.26.0 exec playwright install chromium
npx --yes pnpm@12.26.0 e2e
```

The browser suite starts and stops a test API and Vite server, and deletes its temporary SQLite and logo data on exit. It uses ports 5273 and 3273, configurable with `FOLKSTEAD_E2E_WEB_PORT` and `FOLKSTEAD_E2E_API_PORT`. Failed test traces in `test-results/` can contain test account or invitation data.

The build places browser assets in `dist/web` and the API entry point in `dist/api/apps/api/src/main.js`. Run that entry point from the repository root so it can find the committed migrations and browser build. Production mode requires an HTTPS origin, an explicit auth secret, and TLS SMTP settings supplied through the environment. External launch remains a separate stage.
