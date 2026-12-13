# Help and community pages

**Status:** proposed

Proposed on Dec 12, 2026. None of these slices is authorized for implementation.

[Planning index](../plans.md) · [Virtue Crew parity](virtue-crew-parity.md#content-help-and-legal) ·
[Community Admin](community-admin.md)

## Goal

Give members somewhere to find out how Folkstead works, and give an owner
somewhere to write what is particular to their community.

This plan closes parity rows J4, L1, and L3. Terms, privacy, and account
deletion pages are in [accounts](accounts-and-owner-access.md#terms-privacy-and-account-deletion).

## Confirmed decisions

From the [parity decisions](virtue-crew-parity.md#confirmed-decisions):

1. Owners write simple titled text pages. There is no page builder
   (decision 9).
2. Help is one shared page that owners add their own questions to
   (decision 9).
3. Owner-written pages are for members only (decision 23).
4. The planner drafts the Help wording from Virtue Crew's text for the user's
   review. Nothing is published before approval (decision 44).

## Reference

Virtue Crew at `129cfe1`, inspected and not run:
[`client/src/help-content.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/help-content.tsx),
[`client/src/crew-information.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/crew-information.tsx), and
[`client/src/expenses.tsx`](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/expenses.tsx).

| Behavior | Carried forward | Intentional difference and why |
| --- | --- | --- |
| Help in six topics: Getting Started, Meetups, Making Plans, Staying Connected, Privacy and Safety, Troubleshooting | Yes | Rewritten for Folkstead's features and names; answers that are about one crew move to that community's own questions |
| Each answer has its own address, and answers link to each other | Yes | None |
| Help is reached from the community menu and the account page | Yes | None |
| About pages: welcome, the crew's code, and a commitment | Yes | Owner-written pages, alongside the purpose, guidelines, and welcome that exist today |
| A page showing the crew's expenses | Yes | An ordinary owner-written page, not a special feature |

## Slices

Each slice is one PR with a user-visible outcome.

### Slice 1 · Help

- **Status:** proposed
- **Gates:** the user's review of the drafted wording
- **Parity:** L1

Closes most of L1.

- A Help page with topics and questions, the same for every community, with a
  link to each answer.
- Reached from the community menu and the account menu, signed in.
- Answers describe only what Folkstead can do at the time. A slice that adds
  a feature adds or changes its Help answer in the same PR.

The wording is drafted first, as its own review, and nothing ships before the
user approves it.

### Slice 2 · Questions from the owner

- **Status:** proposed
- **Depends on:** Slice 1
- **Parity:** L1

The slice covers:

- Under Admin, the owner writes questions and answers for their community.
  Admins can too, unless the owner has turned off editing community settings
  ([admin role](community-admin.md#slice-10--admin-role)).
- Members see them as the first topic on Help, named for the community. They
  appear only inside that community, to its members.
- Plain text at first, and formatted once Chat formatting exists
  ([Chat follow-ups](chat-follow-ups.md) Slice 4).
- Up to 30 questions. Answers up to 2,000 characters.

### Slice 3 · Community pages

- **Status:** proposed
- **Gates:** mockup review of the About section
- **Parity:** J4, L3

The slice covers:

- Under Admin, the owner adds titled text pages, such as a code of conduct or
  how the community's money is spent, and sets their order.
- Members find them in an About section of the community, beside its purpose
  and guidelines. Nobody outside the community can read them, and they are
  not shown on the invitation page.
- Up to 10 pages. A title up to 80 characters and a body up to 10,000.
- Editing shows when the page was last changed. There is no version history.

## Verification

- Isolation tests: a member of another community, a suspended member, and a
  signed-out visitor cannot read a community's questions or pages.
- Permission tests for the owner, an admin with and without the settings
  permission, and a member.
- Rendering tests that owner-written text cannot inject markup.
- Browser journeys for reading Help and for writing and reading a page, at
  phone and desktop widths.

## Open questions

- Whether Help needs search at the start, or only topics.
- The limits above are proposals.
