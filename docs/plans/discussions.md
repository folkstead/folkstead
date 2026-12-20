# Discussions

**Status:** complete

Product direction agreed. On Dec 11, 2026, the user waived the pilot evidence
gate for Slices 3–4 and authorized implementing them, each in its own PR.

[Planning index](../plans.md) · [Community Chat](community-chat.md) ·
[First community journey](first-community-journey.md) ·
[UI style guide](../ui-style-guide.md)

## Product direction

Chat supports quick exchanges. Discussions gives a community a place to put a
question, proposal, or decision under a title, reply over several days, and
return to the same topic later. A member might use Chat to ask who is free on
Saturday and start a discussion to decide what to do for next month's meetup.

Rename the existing Conversations feature to **Discussions**. Keep it in the
desktop community navigation and under **More** on phones. Let members share a
discussion in Community Chat so others can find the topic and reply in the
thread. Use the existing topic and reply records, permissions, and links as
the starting point.

Use the shared community shell, controls, spacing, and theme tokens. Give the
topic title visual priority and use quieter styling for author and time. Keep
reading widths comfortable and use panels where they help group content. Use
consistent names across the list, thread, and Chat share so members can follow
the same topic across views. Follow the [UI style guide](../ui-style-guide.md).

## Slice 1 — Give Discussions a clear home

- **Status:** merged in #32
- **Depends on:** [first community journey](first-community-journey.md) topic
  and reply flow

Update the desktop navigation, mobile More menu, Welcome link, and topic and
reply flow copy. Make **Discussions** the list page heading, with the community
name as supporting context. Use the topic title as the detail page heading.
When topics exist, **Recent Discussions** leads the page and a **Start a discussion**
action in the page header takes members to the form. A **Browse discussions** link
beside the form heading returns to the list. Both links move focus to their
destination and keep the form draft intact. Use **Start a Discussion** for the form heading and **Post discussion**
for its action. Keep existing
`/c/:slug/conversations` page and thread URLs and `/threads` API paths so
bookmarks, sign-in returns, and existing data continue to work.

The page-header action placement is superseded by the tray in
[Mobile Redesign Slice 14](mobile-redesign.md#slice-14-members-profiles-discussions-and-about).

**Verify** — On desktop and at phone width, open Discussions from navigation
and Welcome, open an existing topic, start a new one, and reply. Check that
More shows the current destination and the fixed bar clears the content and
keyboard focus. At a narrow phone width, use the browse and start links with
the keyboard and confirm a partial draft survives both jumps. Open a saved
topic link when signed in and through sign-in.
Run the existing journey and isolation coverage with the new labels.

## Slice 2 — Share a discussion in Community Chat

- **Status:** merged in #50
- **Depends on:** Slice 1, [Community Chat Slice
  2](community-chat.md#slice-2--meetup-links-and-reactions) (the Meetup sharing
  flow, merged in #25)

From an open topic, **Share in Community Chat** takes an active member to the
composer with that discussion attached. The member can review the title, add an
optional caption, remove the attachment, and explicitly send. The resulting
message shows the title and opens the original topic. The discussion body and
replies stay in the topic. A message can have one attachment. If a Meetup share
is already in the draft, let the member choose which attachment to keep and
preserve the caption. Start with the Community Chat feed.

Place **Share in Community Chat** with the opening post as a secondary action.
On arrival in Chat, focus the composer and announce the attachment. Show the
title and **Remove attachment** with the draft, and give **Send** primary
emphasis. In the feed, use a compact preview with a **Discussion** label and
the title as the link to the topic. Let long titles and controls wrap at phone
width. Show a quiet unavailable state when the topic cannot be opened.

Use the existing Meetup handoff and retry behavior as the implementation
reference. Add a typed, community-scoped thread reference and resolve its title on
authorized reads. The server validates active membership, posting permission,
and the target community. An unavailable target shows a generic unavailable
state without its title or content. A removed message hides the attachment.
Keep in-progress and failed shares scoped to the current membership and feed,
and preserve a newer draft when retrying an earlier send.

**Verify** — In two active member sessions, share an existing topic on desktop
or phone. The second member sees it arrive, opens it, and replies in the topic.
Cover attachment removal before sending, retry after a lost response with no
duplicate post, a later draft surviving retry, a foreign or missing thread ID,
removed Chat messages, and access after membership is lost. Attempt the foreign
share with a login that belongs to both communities. Confirm the link and
composer remain usable by keyboard and with a long title at phone width. Keep
the existing Meetup sharing, quote, reaction, and unread behavior under test.

**Implemented** — A Chat message carries at most one typed attachment. A discussion share is
stored as a community-scoped reference from the Community Chat message to the topic; the database
rejects a reference that crosses communities. The server checks active membership, posting
permission, and that the topic belongs to the target community, and answers a topic from another
community exactly as it answers a missing one. Reads resolve the title for active members. When a
topic cannot be resolved the message shows **Discussion** with "This discussion is unavailable."
and carries no title, link, or identifier. Removing the message removes the attachment. Chat
search matches message text, not topic titles.

When an attachment arrives and the draft already holds a different one, the composer asks which
to keep, leaves the caption untouched, and holds **Send** until the member chooses. This applies
to Meetup and discussion shares alike. Arrival focuses the message box and announces the
attachment; removing it announces the removal and returns focus to the message box. A failed send
keeps its own key and content, so retrying never duplicates the post and never disturbs a newer
draft. In-progress and failed shares are scoped to the current membership and feed and are cleared
on community change and sign-out.

Editing or removing topics is still out of scope. When it is added, the unavailable state above
is the behavior existing shares should fall back to.

## Pilot and follow-up slices

Confirmed on Dec 11, 2026: gather this evidence in the
[organizer pilot](monetization.md#pilot-and-decision), not in a separate one.
With each pilot community that has a way to handle inappropriate content, post a real question as a discussion, share
it once in Community Chat, invite replies over several days, and post the outcome
as a normal reply. Check whether members find the topic from Chat, return to
contribute, and can find the outcome later. Ask where they looked first when
returning. Slices 3–4 no longer wait on this evidence. Use the pilot to check
whether they work in practice.

### Slice 3 — Find active discussions again

- **Status:** merged in #77

Originally gated on the pilot showing that ongoing topics are hard to find from
the Discussions list. The user waived this gate and authorized the slice on Dec
11, 2026.

Propose showing recent reply activity and sorting by latest activity, so a new
reply can bring an older topic back into view. Keep the list compact and
title-first, group reply activity with its timestamp, and make the ordering
clear. Preserve drafts and keyboard focus when refreshing. Keep pagination
stable with a deterministic tie-breaker and the existing refresh/reset behavior
when the list changes. Verify that a fresh reply moves the topic up after
refresh, topics with no replies use their creation time, and paging across equal
timestamps or changed activity does not silently omit topics or show duplicates.

**Implemented** — The list orders topics by latest activity: the newest reply, or the topic's
creation time when it has none, with the topic ID as the tie-breaker. Each row keeps the title
first, then one meta line: the author, the reply count, and **Last reply** with its time, or
**No replies yet** and **Started** with the creation time. The time shown is always the sort key.
**Latest activity first.** sits under **Recent Discussions**, beside a quiet **Refresh**.

Pages are a snapshot. The first page pins the time of its newest activity, and later pages count
only topics and replies at or before it, so activity during paging never moves a topic across a
page boundary. A topic that gains a reply, and any new topic, appear in their new place after a
refresh. The list cursor is opaque. A cursor for a topic in another community, or one newer than
the snapshot, is rejected. Activity is computed from the existing reply index; a stored
last-activity column is deferred until the list needs it.

**Refresh** and returning to the window reload the first page without remounting it, so a **Start
a Discussion** draft survives. An unchanged result keeps loaded older pages. A changed one resets
them with the existing hint and announces "Discussions updated." A manual refresh with no change
announces "No new activity." **Refresh** and **Load more discussions** stay focusable while
pending, and a focused topic link follows its topic when the list reorders. A failed refresh
keeps the list and shows an inline error; lost access reloads the route. The refresh hook is
shared with the Meetups list, whose behavior is unchanged.

Reference: Virtue Crew has no discussion activity sort. Its Chat conversation list orders by
latest message with an ID tie-break and returns the latest message time, and its Activity Ideas
list refreshes when the window regains focus. Carried forward: latest-activity order with a
deterministic tie-break, the activity time beside each item, and refresh on focus. Intentional
differences: Folkstead paginates, so pages are pinned to a snapshot. Activity Ideas sorts by
creation and loads all ideas at once. Folkstead also keeps pending list actions focusable instead
of disabled, so keyboard focus stays put during a refresh. Verified by the conversations API
tests, the web journey tests, and the discussion activity browser journey.
[Chat conversations by latest activity](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L506-L554) ·
[Activity Ideas order](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/activity-ideas.ts#L53) ·
[Activity Ideas focus refresh](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/activity-ideas.tsx#L20-L33)

### Slice 4 — Make decisions easy to find in a topic

- **Status:** merged in #72

Originally gated on the pilot showing that members can find a topic but have
trouble finding the result among its replies. The user waived this gate and
authorized the slice on Dec 11, 2026. It does not depend on Slice 3.

Propose letting the topic author mark one reply as the outcome. Show it in a
labeled section near the top with the reply author's name and a way to reach the
original reply in context. Keep replies open. Verify that the author can set,
replace, and clear the outcome with labeled controls. Check that another member
cannot set it and that a reply from another topic or community cannot be
selected. Define behavior for unavailable authors or replies in the
implementation plan.

**Implementation decisions** — A topic has at most one outcome, stored as a
community-scoped reference from the topic to one of its own replies. The
database rejects a reference to a reply from another topic or community. Only
the topic author, while an active member, can set, replace, or clear it. The
server answers anyone else exactly as it answers a missing topic, and answers a
reply from another topic or community exactly as it answers a missing reply.
Each change states the whole new outcome, so a retry after a lost response is
safe, and the latest change wins.

The topic shows an **Outcome** section between the opening post and
**Replies** only when an outcome is set. It shows the reply's author, time, and
text, and **View in replies** loads older replies as needed, then moves focus
to the original reply and briefly highlights it. The outcome reply carries an
**Outcome** chip. The author sees **Mark as outcome** under each reply, or
**Make this the outcome** once one is set, and **Clear outcome** in the
section. Saves confirm with the shared toast and keep loaded replies; errors
stay inline beside the control.

Unavailable people and replies:

- If the topic author is no longer an active member, the outcome stays visible
  and nobody can change it.
- If the reply author is no longer an active member, the outcome shows their
  community name, as their replies already do.
- Replies cannot be removed yet, and the database blocks removing a reply that
  is the outcome. Adding reply removal must clear the outcome in the same
  transaction; the topic then shows no Outcome section.

Consider subscriptions, unread badges, search, and categories only when use
shows a need. Confirm discussion moderation, retention, and account lifecycle
requirements before broad rollout. Editing or removing topics would also need
to preserve create retry semantics and update existing Chat shares.
[Accounts and owner access](accounts-and-owner-access.md)

## Visual review

During implementation planning, preview the list and topic from Slice 1 and the
share composer and sent message from Slice 2 at phone and desktop widths.
Use the same realistic topic across screens to check hierarchy, wording, and
the handoff into Chat. Review the rendered slice in supported themes and with
enlarged text before delivery.

- Use a 120-character title, a long display name, multiline posts, and enough
  replies to scroll. Check title wrapping, reading width, and visible keyboard
  focus. At phone width, check that the keyboard and bottom navigation leave
  the composer and its actions reachable.
- Check applicable empty, loading, pending, failed, and unavailable states.
  Keep control labels and dimensions stable during pending actions, preserve
  drafts on failure, and use shared save confirmations and inline errors.

## Reference and delivery

The inspected Virtue Crew navigation and routes provide Chat and Activity Ideas
under Meetups. Activity Ideas is the closest titled flow. Its detail view gives
an idea a stable destination, and Chat Meetup shares open the source record.
Folkstead applies those patterns to existing community-wide titled topics so
members can discuss any community question and reply in one place. Topic access
and Chat shares follow Folkstead's active community membership rules. Virtue
Crew asks the sender to choose a destination. Folkstead opens the Community Chat
composer directly because this slice has one destination and uses the same
handoff as Folkstead's Meetup shares.
[Virtue Crew routes](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/main.tsx#L119) ·
[Activity Ideas](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/activity-ideas.tsx#L49) ·
[Share to Chat dialog](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/share-to-chat.tsx#L12) ·
[Chat Meetup shares](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L1765) ·
[Mobile navigation decision](reference-findings.md#mobile-community-navigation)

Slice 2 inspected Virtue Crew's sharing and chat attachment code at the same commit. There is no
discussion or titled-thread share in Virtue Crew; its shares cover Meetups, quick invites, and
Meetup photos, and Activity Ideas has no share action. Carried forward: sharing starts from the
source record; the card title links back to it; one attachment per message; an attachment-only
message has a text fallback when quoted or pinned; a removed message hides its attachment; a
retried send must match its original attachment; a quiet unavailable placeholder. Intentional
differences: the member reviews and sends from the composer instead of a dialog that sends
immediately, which allows removal before sending and the choice between two attachments; there is
one destination; the reference is community-scoped and a foreign topic is indistinguishable from a
missing one; the unavailable state shows no title; message rows and the Actions disclosure follow
Folkstead's visual foundation instead of bubbles and hover actions. Verified by the Chat share API
tests and the discussion share browser journey.
[Share dialog and retry key](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/share-to-chat.tsx#L12-L45) ·
[Share card and unavailable placeholder](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L1828-L1866) ·
[Quote fallbacks](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L802-L809) ·
[Composer focus on arrival](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L1152-L1175) ·
[Server attachment validation and replay](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/server/src/chat.ts#L760-L816) ·
[Activity Ideas list, detail, and form](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/activity-ideas.tsx#L49-L117)

Slice 4 checked Virtue Crew at the same commit for an accepted answer, outcome, or
chosen idea; none exists, and Activity Ideas has no way to mark a result. The closest
behavior is Chat's linked-message jump. Carried forward: load older pages until the
target is present, scroll to it, highlight it for about two seconds, and offer a
retry when loading fails. Intentional differences: the jump starts from a button on
the same page rather than a URL, focus moves to the reply for keyboard and screen
reader users, and there is no unavailable state because an outcome reply cannot be
removed. Verified by the conversations API tests and the discussion outcome browser
journey.
[Linked-message jump](https://github.com/octadecimal/virtue-crew/blob/59f08a4f1139973cdc8a1db63acb170598594282/client/src/chat.tsx#L1538-L1580)

Implement one approved slice per thread. Use the existing web journey,
conversations API, Chat, and browser isolation suites where affected. For
implementation PRs, run lint, type checks, tests, build, and browser CI. The
phone and desktop checks above belong on the feature-worktree preview checklist.
