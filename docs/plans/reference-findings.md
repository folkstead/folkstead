# Reference findings

Status: Read-only observations; reference architecture is not a Folkstead decision.

[Planning index](../plans.md)

## Reference findings

Virtue Crew is one example community, not the application to modify or migrate.
Selective source inspection at reference revision `ab93078` found:

- `client/src/ui.tsx`: shared transient save confirmations with accessible status
  output and dismissal, including a timer paused on hover/focus.
- `client/src/profile.tsx`: separate date-visibility and celebration choices,
  with a preview explaining disclosures and persistence of past posts.
- `server/src/auth.ts`: single-community accounts and sessions, including
  purpose-specific profile fields and root-administration assumptions.
- `server/src/database.ts`: a shared SQLite connection with serialized work and
  application timers; this is not proof of a multi-community architecture.

Preserve the interaction principles: inline errors/retries/instructions, pending
indicators in stable controls, preserved labels/dimensions/content, and disabled
actions when fresh data is required. Do not copy the whole app, its data, secrets,
credentials, provider integrations, or purpose-specific assumptions.

## Approved first-journey visual direction

The user approved the Folkstead R1 mockup after reference inspection at Virtue Crew
revision `16c8215`. That inspection covered `client/src/styles.css`, `ui.tsx`,
`setup.tsx`, `home.tsx`, and the navigation in `main.tsx`. Carry forward the compact
system-font layout, labeled shared fields, restrained panels, and guided onboarding.
R1 adds community creation and a separate per-community display-name step; it is
not a reproduction of Virtue Crew's identity model. See the
[first journey plan](first-community-journey.md) for the approved flow and scope.
