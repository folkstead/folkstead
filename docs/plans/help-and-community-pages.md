# Help and community pages

**Status:** complete

Proposed on Dec 12, 2026. Shared Help, community questions, and community
pages were delivered in the three slices below.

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
| About pages: welcome, the crew's code, and a commitment | Yes | Community-authored pages alongside the existing purpose and guidelines |
| A page showing the crew's expenses | Yes | An ordinary owner-written page, not a special feature |

## Slices

Each slice is one PR with a user-visible outcome.

### Slice 1 · Help

- **Status:** merged in #301
- **Parity:** L1
- **Merge:** on green

Added the shared signed-in FAQ with six topics, expandable answers, and
permanent links. Members can open Help from the account menu or stay in a
community by opening it from the desktop navigation or **More** on phones.

Rules:

- The account and community routes share the same Folkstead answers. Help
  inside a community requires active membership.
- Keep existing answer IDs stable when editing or moving questions. Update
  Help in the feature PR when member steps or availability change.

### Slice 2 · Questions from the owner

- **Status:** merged in #311
- **Depends on:** Slice 1
- **Parity:** L1
- **Merge:** on green

Added **Help Questions** in Admin. Owners and admins with Settings permission
can publish and order up to 30 plain-text questions. Each question can hold 200
characters and each answer can hold 2,000. The community’s questions form the
first Help topic, named for the community.

Rules:

- Show community questions only to active members inside that community.
- Keep the answer link when a community question is edited or moved.
- Require the current Settings permission to read or save the editor. A
  conflicting save keeps the draft available to select and copy.
- If the community question request fails after membership is verified, keep the
  shared FAQ and offer a retry. An access denial makes the page unavailable.

### Slice 3 · Community pages

- **Status:** merged in #332
- **Parity:** J4, L3
- **Merge:** on green

Members open **About** from **Home** to find the community’s purpose,
guidelines, and published pages. Owners and admins with Settings permission
can add, edit, order, and delete up to ten pages in **Admin → Community
Pages**. Each page accepts a title up to 80 characters and plain text up to
10,000 characters. The editor shows when the content last changed. Page
links stay the same across edits and reordering.

Rules:

- Only active members of the community can read its pages. Invitations show
  the existing purpose and guidelines.
- Require current Settings permission for every editor read and write.
- Protect the ordered list with one revision and keep a stale edit
  available to select and copy. Only content changes update a page’s
  last-changed timestamp.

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

## Help

*Shared, signed-in copy for the account and community menus. Use a permanent link for each question. The links below connect related answers in this draft. When an owner adds local questions in slice 2, show them first only inside that community.*

Each community chooses which features to use. On a phone, look under **More** for pages that aren’t in the bottom bar.

### Getting Started

#### How do I join a community?

Open your invitation. Sign in with the email address it was sent to, or create an account with that address and verify it. Choose your display name, read the guidelines and, if you agree, check the box and select **Join community**. If the link doesn’t open, [check your invitation](#why-is-my-invitation-unavailable).

#### How do I switch communities?

Open the community name at the top of the page, or **Communities** if you’re outside a community. Choose the community you want. **Communities Dashboard** brings your plans and updates together.

#### How do I change my profile?

Open **Profile** in the community you want to update. Choose **Add photo** to add a picture, or edit a field and save it with the button beside that answer. Check [who can see your answers](#who-can-see-my-profile-answers) before you share.

### Meetups

#### How do I reply to a meetup?

Open **Meetups** and choose the meetup. When replies are open, select **Yes**, **Maybe** or **No**. Your reply saves right away. If the meetup is both in person and online, choose how you’ll join and select **Save**. While replies are open, choose **Change** to pick another answer or **Clear my reply**.

#### Is a proposed meetup going ahead?

**Proposed** means the organizer is collecting replies. Your **Yes** tells them you can come. Look for **Confirmed** before you count on that time. For a confirmed online or hybrid meetup, open the meetup and choose **Join online** when available.

#### How do I add a meetup to my calendar?

On the web, open a confirmed meetup and choose **Download calendar file**. Open the file in your calendar. Check who shares that calendar first. If plans change, update the copy you imported.

In the Android app, open an upcoming confirmed meetup and choose **Add to phone calendar**. Review the access request. The app can update the event when you return to Folkstead.

#### Can I tell the organizer how it went?

If you replied and the confirmed meetup has started, look for **Private feedback** on the meetup. Write your note and choose **Send feedback**. The organizer sees your name with it. You can edit or delete it there.

### Making Plans

#### How do I suggest a meetup?

In **Meetups**, choose **Propose a meetup**. Give it a title, choose how you’ll meet and add the place or online link it needs. Set a time and duration, then choose **Propose meetup**. Review replies and choose **Confirm meetup** when the plan is settled.

#### How do I tell organizers when I am free?

Open the account menu and choose **Usual Times**. Mark the mornings, afternoons and evenings that usually work for you. Choose **Save times**. The same week applies across your communities. Organizers see how many people a time suits. [Reply to each meetup](#how-do-i-reply-to-a-meetup) to say whether you can go.

#### Can I show when I am available for a call?

Save your [usual times](#how-do-i-tell-organizers-when-i-am-free) first. In a community that offers it, open **Profile** and turn on **Show when I’m available to call**. A badge appears during those times. You decide separately whether to share a phone number.

### Staying Connected

#### How do I send a direct message?

Open **Chat**. On a phone, choose **Messages**. Choose **New message** and pick a member of this community. Check the name above the conversation before sending. For a message to the group, use **Community Chat**.

#### How do I mention someone?

In Community Chat or a discussion, type **@** and part of the person’s display name. Choose their name from the suggestions. Everyone who can read the post can still read the mention. For a one-to-one conversation, [send a direct message](#how-do-i-send-a-direct-message).

#### How do I add a photo to a message?

When photos are available, open **Chat actions** and choose **Add a photo**. Check the picture and the conversation. Add a caption if you like, then choose **Send**. Ask the people in the photo before you share it.

### Privacy and Safety

#### Who can see my profile answers?

Open **Profile** and check the audience beside each field. For a date or contact detail, keep **Only Me** or choose an available sharing option. For **Selected Members**, open **Choose members**, select people and choose **Done**. Save the field to apply the change. A required answer can still be private.

#### Can I keep a milestone private?

Keep the date set to **Only Me**. If you see **Celebrate my milestones in Community Chat**, leave it off too. A celebration can give away the date. Turning celebrations off leaves earlier posts in place.

#### How do I hide my name on the attendee list?

Open **Profile** and find **Privacy**. Clear **Show my name on Meetups I’m attending**. This changes name sharing for your **Yes** and **Maybe** replies and Chat attendance notices in that community. Your RSVP still counts.

#### How do I block someone?

In your direct conversation, open **More actions**, choose **Block** and confirm. Neither of you can send new messages there. Earlier messages and shared posts stay visible. You can [report a message](#how-do-i-report-a-message) separately.

#### How do I report a message?

Open **Message actions** on the message and choose **Report**. Check who will receive it. Reviewers see your display name in this community, the selected message, any included photo and any reason you add. Reporting a direct message shares just that message. Choose **Send report**. The report itself doesn’t remove the message.

### Troubleshooting

#### Why is my invitation unavailable?

Check that you’re signed in with the verified email address the invitation went to. If you already joined, [switch to the community](#how-do-i-switch-communities). The link may have expired or been used. Ask the sender for a fresh link if you still need one.

#### How do I reset my password?

Choose **Forgot your password?** on the sign-in page. Enter your account email address and check your inbox for a reset link. This changes the password you use across Folkstead.

#### Why is Chat quiet?

In the account menu, open **Notifications**. Under **Chat Sounds**, choose **On** and try **Play sound**. Keep Folkstead open and tap or click the page. One tab plays the tone. If a direct conversation is muted, open **More actions** and choose **Unmute**.

---

## Daily Tips

*Original sample library for review. Each linked question above is the source for the card text. The link column is for reviewers. The card label is **Daily Tip** and its action is **Show all**, leading to the active list. The owner can turn on one card a day in Community Chat. It starts off. If the owner supplies tips, use those instead of this library for that community.*

| Sample card text | Help source |
| --- | --- |
| Belong to more than one community? Choose the name at the top to switch. Check it before you post. | [Switching](#how-do-i-switch-communities) |
| You can use a different photo in each community. Open **Profile** in the one you want to update. | [Profile](#how-do-i-change-my-profile) |
| A **Yes** helps the organizer plan. Look for **Confirmed** before you count on the time. | [Proposals](#is-a-proposed-meetup-going-ahead) |
| Plans changed? While replies are open, choose **Change** on the meetup and pick a new answer. | [Replies](#how-do-i-reply-to-a-meetup) |
| A rough idea of your week helps organizers. In **Usual Times**, mark the parts of the day that work for you across your communities. | [Usual Times](#how-do-i-tell-organizers-when-i-am-free) |
| Want someone to notice a group message? Type **@** and choose their name. Everyone in the conversation can still read it. | [Mentions](#how-do-i-mention-someone) |
| Before you share a photo, check who’s in it and who can see the conversation. | [Photos](#how-do-i-add-a-photo-to-a-message) |
| Prefer a quiet device? In **Notifications**, set **Chat Sounds** to **Off**. | [Chat Sounds](#why-is-chat-quiet) |
