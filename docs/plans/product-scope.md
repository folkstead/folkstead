# Product scope

**Status:** active

Confirmed direction and initial scope; unresolved details are called out below.

[Planning index](../plans.md)

## Confirmed direction

Folkstead is the working name for a shared platform on which independent
communities can eventually be created and operated by anyone. Each has its own
purpose, identity, membership, rules, branding, profiles, conversations, events,
guidelines, and administration. Online and in-person participation are equally
important and can coexist in one community; communities are not permanently
classified by participation mode.

Use one shared codebase, an Nx monorepo, and TypeScript for client and server.
Do not fork the application per community. Add libraries only for real boundaries.
The first community journey now provides the Nx application, database, and local
runtime; it was merged in PR #2. Broader product scope below remains staged work.

## Initial product scope

Virtue Crew defines the reference community experience, particularly **Meetups
and Chat**. Follow its relevant flows when developing these capabilities, adapted
to Folkstead's multiple independent communities. See [reference findings](reference-findings.md)
for the confirmed direction and inspection requirements. The first implemented
conversation slice does not complete this broader scope.

- Welcome page with purpose and guidelines.
- Member profiles and directory; profile location is optional.
- Community conversations.
- Events with in-person, online, and hybrid participation.
- Optional configurable date-based milestones.
- Owner invitation and moderation controls.
- Basic branding and a small curated theme selection over a shared accessible layout.

Community membership is **invite only** initially. Later, each community's
administrator will be able to choose open registration or invite-only joining.
This is a per-community policy, not a platform-wide switch; open registration is
not part of the initial release. Approval applications remain a separate future
possibility. There is no initial public community directory; owners share their
links and invitations.

Community creation is open to anyone with a platform account at launch; no creator
invitation or manual creator approval is required. Creating a community establishes
its owner membership and does not grant access to other communities. Public
creation does not make a community's membership or content public. Prove isolation
and establish operational and abuse controls before external launch. This decision
supersedes the proposed invite-only creator rollout.

Owners can name the community, describe its purpose, upload a logo, select a theme,
and set guidelines. Themes should change personality without separate application
implementations. Exact themes, visual style, and layouts need design review.
Custom CSS, arbitrary layouts, a page builder, and a plugin system are excluded.

## Events

In-person events have a physical location; online events have a meeting URL;
hybrid events have both. Show times appropriately for each member's time zone.
Initially the organizer supplies an external meeting URL. Do not implement
provider OAuth, meeting creation integrations, or built-in video now.

Later integrations may let organizers connect a supported service and create or
attach a meeting, but generic external URLs must remain available. Keep the core
meeting information provider-neutral without speculative integration machinery.
On Dec 11, 2026 the user confirmed optional built-in video rooms per community,
owner-written pages, and Virtue Crew data migration as
[parity](virtue-crew-parity.md#confirmed-decisions) goals. None is authorized
for implementation.

## Milestones and privacy

A community can define named date-based milestones such as “Sobriety Date,”
“Started Learning,” or “Joined the Club,” with a date-entry label or prompt.
Members supply their own dates. Values are private by default; members control
sharing. Anniversary reminders or celebrations are optional and require opt-in.
Elapsed time and anniversaries can be derived from the date.

Treat dates as potentially sensitive. A duration or anniversary announcement can
reveal a date even if the raw date is hidden. Date sharing and announcement consent
must be distinct. Exact UI, reminder delivery, time-zone/leap-day behavior, and
handling of past announcements after consent withdrawal remain to be specified.
Do not add automated achievements, custom-field builders, or a rules engine.

## Name and explicit exclusions

Folkstead is the product's name, and `folkstead.app` is owned and serves the
hosted demo. Both were confirmed on Dec 11, 2026.
Known existing uses include a handmade clothing/textile brand at folkstead.com,
a FolkStead homesteading Telegram community, and “Moshi Folkstead” trading sites.
Prior research was preliminary, not trademark clearance. Do not restart naming
without a material new conflict.

No duplicate repository, reference-app renaming or modification, reference-data
migration, license selection, merge, or deployment is authorized
by this planning record. Repository governance work does not authorize the app.
