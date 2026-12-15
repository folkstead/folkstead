<div align="center">

<img src="docs/assets/readme/logo.svg" alt="Folkstead" width="320">

### A home for independent communities, online and in person.

Each community has its own members, identity, Meetups, and conversations, all on one shared platform.

[![CI](https://github.com/folkstead/folkstead/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/folkstead/folkstead/actions/workflows/ci.yml)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)
![Nx](https://img.shields.io/badge/Nx-monorepo-143055?logo=nx&logoColor=white)
![Playwright](https://img.shields.io/badge/tested_with-Playwright-2EAD33?logo=playwright&logoColor=white)
![Status](https://img.shields.io/badge/status-pre--release-38563c)

[Features](#features) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [Architecture](#architecture) · [Roadmap](#roadmap) · [Development guide](docs/development.md) · [License](#license)

<br>

<img src="docs/assets/readme/meetup.png" alt="A confirmed hybrid Meetup with its date, location, meeting link, and attendance list" width="860">

</div>

## Why Folkstead?

Most community tools force a choice: a chat server for online groups or an events site for in-person ones. Folkstead treats both as equal. A supper club, a hiking group, or a study circle gets one place to plan Meetups, talk, and get to know each other.

Every community is **independent**. Members sign in with one platform account, but each community has its own display name, profile, role, and content. Nothing links your identity in one community to your identity in another.

## Features

| | |
| --- | --- |
| 🗓️ **Meetups** | Propose in-person, online, or hybrid Meetups, collect RSVPs, and confirm the time. Times show in each member's time zone, members can download a calendar file, and changes ask members to reply again. |
| 💬 **Chat** | Community Chat and Announcements, with replies, reactions, message search, pinned messages, Meetup and discussion sharing, and retries for messages that fail to send. |
| ✉️ **Discussions** | Titled topics with replies for questions, proposals, and decisions that need more than a chat message. |
| 🏡 **Community Home** | Each community opens on its next Meetup, changes to the Meetups you replied to, the proposals waiting on your reply, unread Announcements and Chat, and its purpose and guidelines. |
| 🧭 **Communities Dashboard** | See upcoming Meetups, replies you owe, and unread messages across all your communities at a glance. |
| 🪪 **Independent profiles** | A separate name and profile in each community. Optional Profile Dates, such as birthdays and anniversaries, are private by default and shared only with consent, with everyone in the community or only the members you choose. |
| 🛠️ **Community Admin** | Owners manage details, appearance, privacy and access, invitations, members, and profile fields. |
| 🔒 **Isolation by design** | Data, uploads, and background work are scoped to a community. Signing in alone grants no community access. |
| 📱 **Responsive** | A phone layout with bottom navigation, built on shared accessible controls and theme tokens. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/assets/readme/communities.png" alt="Your Communities, listing two communities with a different display name in each"></td>
    <td width="50%"><img src="docs/assets/readme/dashboard.png" alt="The Communities Dashboard showing an upcoming Meetup and unread activity"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Your Communities</b>: one account, a separate name in each community</sub></td>
    <td align="center"><sub><b>Communities Dashboard</b>: what needs you, everywhere</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/assets/readme/home.png" alt="Community Home showing the next Meetup, a proposal waiting on a reply, and the community's purpose and guidelines"></td>
    <td width="50%"><img src="docs/assets/readme/chat.png" alt="Community Chat with a conversation about an upcoming Meetup"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Community Home</b>: the next Meetup and what needs your reply</sub></td>
    <td align="center"><sub><b>Community Chat</b>: with Announcements, search, and pinned messages</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/readme/phone-meetup.png" alt="A Meetup on a phone with bottom navigation" width="260">
  &nbsp;&nbsp;
  <img src="docs/assets/readme/phone-chat.png" alt="Community Chat on a phone with bottom navigation" width="260">
</p>
<p align="center"><sub>Phone layouts keep the main community destinations in reach.</sub></p>

## Quick start

You need **Node.js 24.19.0**. pnpm runs through `npx`, so you don't need to install it.

```sh
npx --yes pnpm@12.26.0 install --frozen-lockfile
npx --yes pnpm@12.26.0 dev:demo
```

Open the **Demo preview** URL printed in the terminal and choose **Seed examples**. Then pick a person (Dylan H, Mary B, Kyle G, Jan G, John C, Debbie N, Val M, or Lisa M) and choose **Enter as** to explore nine lived-in communities, such as Rummikub, Mahjong, Samba, Poker Night, and three social groups, with Meetups, Chat, Discussions, and shared Profile Dates. Owners are listed in the [development guide](docs/development.md#local-demo). No sign-up is needed. Choose **Reset and reseed** to load the latest examples into an existing sandbox. Use a second browser profile to see both sides of an RSVP or a chat.

To run the ordinary development stack with sign-up, email verification, and a local test inbox, see the [development guide](docs/development.md). To build and test the Android app, see the [Android app guide](docs/android-app.md).

## Architecture

Folkstead is a **modular monolith** in an Nx monorepo. The React client and the NestJS API are both organized by feature and share validated Zod contracts, not database rows.

```mermaid
flowchart LR
  subgraph web["apps/web (React + Vite)"]
    R[Shell + TanStack Router]
  end
  subgraph api["apps/api (NestJS)"]
    M[Root module, auth, mail]
  end
  subgraph libs["libs/feature-name/{contracts,web,api}"]
    FW[Feature screens + routes]
    FA[Feature modules<br/>business rules + community scope]
    FC[Feature contracts]
  end
  P["libs/platform, libs/ui, libs/contracts<br/>(shared code, controls, Zod schemas)"]
  D[(SQLite via Drizzle)]
  R --> FW
  M --> FA
  FW -- "HTTP + JSON" --> FA
  FA --> D
  FC -.-> FW
  FC -.-> FA
  P -.-> FW
  P -.-> FA
```

| Layer | Technology |
| --- | --- |
| Client | React 18, TanStack Router, Hookstate, Tailwind CSS 4, Vite |
| Server | NestJS 12, Better Auth, Drizzle ORM, SQLite, Nodemailer |
| Contracts | Zod 4 schemas shared by client and server |
| Tooling | Nx, pnpm, TypeScript 6, ESLint with type-aware rules |
| Testing | Vitest, jsdom, Playwright |

```text
apps/
  api/        NestJS API: root module, auth, mail, staff, demo, migrations
  web/        React client: shell, root routes, sign-in
  web-e2e/    Playwright browser journeys, including community isolation
libs/
  <feature>/  One folder per feature (chat, meetups, members, …) with
              contracts/, web/, and api/ libraries
  platform/   Shared web and API code: API client, guards, database, test app
  contracts/  Zod API contracts shared across features
  ui/         Shared accessible controls
docs/         Engineering principles, UI style guide, and feature plans
```

## Engineering standards

- **Strict TypeScript everywhere.** `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes` are on. No `any`, no unchecked casts, and no suppression comments. Untrusted input is validated at every trust boundary.
- **Every change goes through CI.** Lint, type checking, unit tests, a production build, and Playwright browser journeys must all pass before a pull request can merge. `master` is protected with no bypass.
- **Isolation is tested.** The browser suite checks that members of one community can't see another community's data.
- **Built to handle failure.** Drafts are kept, duplicate submissions are prevented, retries are safe, and competing writes go through transactions and constraints.
- **Accessible by default.** Shared controls provide keyboard focus, accessible names, and status text that doesn't rely on color alone.

Read more in the [engineering principles](docs/engineering-principles.md) and [UI style guide](docs/ui-style-guide.md).

## Roadmap

Folkstead is in active pre-release development. Each feature is planned as a series of small slices that are reviewed and merged one at a time.

- [x] Create a community, invite members, and start Discussions
- [x] Meetups with RSVPs, confirmation, calendar download, and change notices
- [x] Community Chat with Announcements, search, and pinned messages
- [x] Communities Dashboard across every membership
- [x] Community Admin, profile fields, and Profile Dates
- [x] Members directory with shared profiles
- [x] Community Home with the next Meetup, Meetup updates, replies you owe, and unread Announcements and Chat
- [x] Sharing Discussions in Chat
- [ ] Message history access and direct messages
- [ ] Hosting and public launch

The [planning index](docs/plans.md) lists each plan and when to read it; each plan records its own status.

## Contributing

Contributor and delivery rules are in [AGENTS.md](AGENTS.md). In short: work on a feature branch, use [Conventional Commits](https://www.conventionalcommits.org/), open a pull request, and wait for CI to pass. The [development guide](docs/development.md) covers local setup, the demo sandbox, and the full set of checks.

## License

Folkstead's own code is available for noncommercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE.md), which also sets the terms for modification and redistribution.

Commercial use can be arranged under a separate license. For inquiries, use the public contact details on [Dylan Heyes's website](https://www.dylanheyes.com/).

Third-party material remains under its own terms. See the [third-party notices](THIRD-PARTY-NOTICES.md). Previously granted permissions remain in effect under their original terms.
