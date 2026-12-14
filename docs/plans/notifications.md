# Notifications

**Status:** proposed

Seven product decisions confirmed on Dec 11, 2026; slices and technical design
await review. Not authorized for implementation.

[Planning index](../plans.md) · [Virtue Crew parity](virtue-crew-parity.md#notifications)

## Goal

Let a member hear about activity in their communities when Folkstead is not
open: a direct message, a Meetup invitation, a time change. Notifications are
opt-in on each device, respect community isolation, and never fire for a
member who has lost access.

This plan closes parity rows N1 to N7 and C14, and gives later features (mentions,
quick invites, personal reminders) a delivery path to join.

## Confirmed decisions

Confirmed by the user on Dec 11, 2026.

1. **Detail is the member's choice, and full by default.** A notification shows
   the community, who acted, and a preview of the content unless the owner or
   the member chooses less. See [Privacy levels](#privacy-levels).
2. **Categories and timing belong to a device; a community can be silenced
   everywhere.** A member turns categories on per device, as in Virtue Crew,
   and can mute one community on all their devices.
3. **Web Push first; Android push later.** Android needs a Firebase project and
   gets its own slice and authorization.
4. **Daily check-ins are carried as an owner setting.** The owner turns them on
   and writes the wording; members opt in and pick their times. A later slice.

## Privacy levels

| Level | Example | Shows |
| --- | --- | --- |
| Full | **Virtue Crew** · Sam: "Running ten minutes late" | Community, sender, and a preview |
| Names | **Virtue Crew** · New message from Sam | Community and sender; no content |
| Private | **Folkstead** · New activity | Nothing about the community or sender |

- The owner sets the most detail their community allows. The default is Full.
- A member can choose the same level or a more private one, for each community,
  and it applies on all their devices.
- The stricter of the two applies when a notification is built.

The user confirmed stricter-wins on Dec 11, 2026. It lets a community such as a
recovery group promise that names never reach a lock screen.

Direct messages follow the same levels. A report, a block, or a removed message
never produces a notification.

## Design

### Scope and ownership

- A **device registration** belongs to a platform account and one sign-in
  session. It holds the push subscription, the categories turned on, quiet
  hours, any pause, and the device's time zone. Signing out, session expiry, or
  account suspension removes it.
- A **delivery job** belongs to one community membership. It records the
  community, the recipient membership, the acting membership, the category, and
  what it refers to.
- **Community mute** and the member's **privacy level** are stored on the
  membership. They are community-local and are not visible to other communities.
- Nothing lets one community learn that a member has notifications on, or
  belongs anywhere else. The owner's view of notification status (Slice 5)
  shows only whether a member can be reached in that community.

### Eligibility, checked twice

A job is created only for devices that have the category on. It is checked again
immediately before sending, under the same serialization as the send, and
dropped when any of these is no longer true:

- The session and account are active, and the membership is active.
- The community is not muted, and the conversation or feed is not muted.
- Neither member has blocked the other, for direct messages and reactions.
- The device is outside quiet hours and not paused.
- The thing it refers to still exists and still concerns the member: the
  message is not removed, the Meetup is not cancelled unless the job is the
  cancellation, the invitation still stands.

Suppressed jobs are discarded, not delayed. A member who wakes up does not get
the night's alerts in a burst.

### Delivery

- A queue table in the application database, drained by a poller inside the API
  process. Each job has a lease, a version, and at most four attempts with
  backoff, and expires an hour after it is due. A provider answer of "gone"
  removes the device registration.
- Busy categories group: Community Chat activity and replies to a Meetup
  organizer wait ten seconds and collapse into one alert per device.
- A device viewing the conversation gets no alert for it.
- Web Push carries references and a notification tag. The worker retrieves
  wording from current data at the applicable privacy level after confirming
  the session, so a muted or edited item cannot leak stale content.
- The server keeps one Web Push identity (VAPID key pair) in the database so it
  survives restarts and restores.
- Push endpoints are restricted to the known browser push services.

### In the browser

- A small service worker that only receives pushes, shows them, and opens the
  right page on a tap. It does not cache the app, so the existing
  new-version prompt keeps working.
- The worker checks that the signed-in account is the one the push was meant
  for and stays silent otherwise.
- A tap opens the community page the notification refers to. Links stay scoped
  to that community, and the worker opens only paths that match a known
  Folkstead page.
- When the worker cannot confirm the session, such as offline, it shows the
  Private wording and opens the app's start page.
- On iPhone and iPad, Web Push works only from the installed Home Screen app.
  The settings page says so in place of a switch that cannot work.
- The Android app's web view cannot receive Web Push. Until Slice 6, its
  settings page says notifications are not available in the app yet.

### Operations

- The service's outbound firewall allows only mail today
  (`deploy/gce/egress.nft`). Push needs HTTPS to the push services. Change the
  policy in the same slice and extend `test-egress.sh`; the
  [deployment plan](deployment.md) already lists push egress as open.
- Notifications are off in the hosted demo.
- Jobs and registrations hold no message text. Backups therefore carry no
  notification content, and a restore cannot replay old alerts because
  expired jobs are pruned.

## Categories

| Category | Fires when | Grouped | Slice |
| --- | --- | --- | --- |
| Direct messages | Someone sends you a direct message | No | 1 |
| Community Chat | New activity in Community Chat | Yes | 2 |
| Announcements | The owner posts an announcement | No | 2 |
| Reactions | Someone reacts to your message | No | 2 |
| Meetup invitations | A Meetup or time ballot is proposed | No | 3 |
| Meetup changes | A Meetup you replied to is confirmed, changed, or cancelled | No | 3 |
| Replies to your Meetup | Members reply to a Meetup you organize | Yes | 3 |
| Meetup reminders | A confirmed Meetup you said Yes to is about to start | No | 3 |
| Discussions | Someone replies in a discussion you started or replied in | No | 2 |
| Mentions | Someone mentions you | No | With Chat mentions, implemented in [Chat follow-ups](chat-follow-ups.md#slice-5--mentions) Slice 5. The category starts once notifications exist |
| Quick invites | A new invite, a change in interest on your invite, or an update or cancellation of an invite you’re interested in | No | [Meetup follow-ups](meetup-follow-ups.md#11-quick-invites) Slice 11 |
| Daily check-in | At the times you chose, when the owner has turned it on | No | 7 |

Personal reminders add their own category with the feature. The user confirmed
a Discussions category for a topic's author and repliers on Dec 11, 2026.

## Slices

Each slice is one PR with a user-visible outcome.

### Slice 1 · Notifications on this device, for direct messages

- **Status:** merged in #304
- **Parity:** N1, N5
- **Merge:** on green

Members can turn on direct-message Web Push from **Notifications** for their
current sign-in. The same page holds community mute and privacy preferences.
The owner sets the maximum detail under **Admin → Privacy & Access**.
See the [approved Notifications mockup](mockups/community-admin/10.html).

Rules:

- Register one endpoint per account session. A new endpoint replaces the old
  registration and its queued jobs. The browser retires the old subscription
  when the sign-in changes. The hosted demo disables device alerts.
- Send and enqueue references only, check eligibility again when claiming a job, and
  discard suppressed jobs. Commit the claim before sending. Direct messages
  are ungrouped and stay quiet on a device with the conversation in focus.
- Full detail previews up to 160 characters of plain text. Names shows the
  community and sender, and Private shows only Folkstead and “New activity”.
- The worker confirms the device's session and access before showing details
  or opening the conversation. If it cannot reach the server, it uses Private
  wording and opens the start page.

### Slice 2 · Chat, Announcements, and reactions

- **Status:** merged in #341
- **Depends on:** Slice 1
- **Parity:** C14, N3
- **Merge:** on green

Members can independently turn on Community Chat, Announcements, and Reactions
under **Notifications → This Device**. Under **Your Communities**, they can mute
Community Chat or Announcements on every device for that community.

Rules:

- Community Chat keeps the latest eligible post per community and device in a
  ten-second window. Announcements and reactions are delivered individually.
- Reactions alert the author for a newly added reaction in either feed or a
  direct conversation. Self-reactions, withdrawn reactions, and reactions to
  automatic posts, protected Meetup photo cards, or synthetic imports do not
  alert. Sharing a protected Meetup photo stays inside the app.
- A focused feed or conversation stays quiet on that device. Mutes, history
  floors, blocks for reactions, and current device and membership eligibility
  apply before delivery and when resolving references.
- Push jobs carry device-bound references. Resolve content from current
  authorized data and clear a membership's queued jobs and alert references
  when it is permanently removed.
- Online details use the stricter privacy choice. Poll questions and votes
  stay off lock screens. When the lookup server cannot be reached, the
  worker can show “Folkstead · New activity” with only the start page as its
  destination. An explicit denial stays silent.

### Slice 3 · Meetups

- **Status:** merged in #344
- **Depends on:** Slice 1
- **Parity:** N3
- **Merge:** on green

Members can turn on four Meetup alert categories on each device. A confirmed
Meetup they said Yes to can remind them 15, 30, or 60 minutes before it starts,
with 60 minutes as the default.

Rules:

- New Meetups and open time ballots can alert active members. Changes go to
  members who replied, and replies group into one alert per Meetup and
  organizer device within ten seconds.
- A reminder belongs to the current proposal revision. A new time or
  cancellation invalidates its earlier reminder, and only a current Yes
  qualifies. Changing the lead time moves a reminder that is still scheduled.
- Queue references only. Enforce community scope, membership, device consent
  and timing during delivery and authenticated lookup. Use the stricter privacy
  choice and keep grouped replies anonymous.
- Replaying synthetic imports or already saved series dates creates no
  notification jobs.

### Slice 4 · Quiet hours and pause

- **Status:** merged in #331
- **Depends on:** Slice 1
- **Parity:** N4
- **Merge:** on green

Members can set quiet hours or pause alerts on the signed-in device under
**Notifications → This Device**. Timing changes save as they are made and show
the shared save confirmation.

Rules:

- Quiet hours start off and use the device's local time, including overnight
  ranges and daylight saving changes. Folkstead updates the saved time zone
  when the browser returns to the app and reports the new zone.
- Pause for one hour or 24 hours, or resume early. Pauses expire automatically.
- Check timing when queuing and claiming a job and when the worker confirms an
  alert. Discard suppressed jobs. Timing changes invalidate earlier push
  references, and the worker displays an alert only after confirmation.

### Slice 5 · Prompts and owner tools

- **Status:** in progress
- **Depends on:** Slice 1
- **Parity:** N6, N7, X2
- **Merge:** on green

Picked for a build by the user on Dec 13, 2026.

Community admins get the same tools as the owner.

- A prompt to turn notifications on, at most once a week for each member, shown
  on one device only and never during onboarding.
- A prompt to install the web app, where the browser supports it.
- The owner sees which members can be reached, and can send a test
  notification to a member who has notifications on.

The weekly claim belongs to a community membership and is shared across signed-in
devices. Home offers the prompt after enrollment. Browser installation uses the
browser's own install action when available and Home Screen guidance on iPhone
and iPad. Admins see reachability for the current community. A test uses one
eligible device and the existing queue in synthetic environments. The same member
can receive one test per hour. The queue and worker check current access, opt-in,
mute, timing, and privacy before delivery and display.

Folkstead carries over [Virtue Crew’s weekly claim and admin test](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/server/src/notifications.ts#L479-L510)
and [Home Screen guidance](https://github.com/octadecimal/virtue-crew/blob/129cfe19776d396367aba4bea42b42416d7152ee/client/src/install-reminder.tsx#L76-L80).
The owner tools use one eligible device to limit repeat alerts and report only
reachability in the current community. Verify by signing in twice as the same
member, dismissing the Home prompt, and queuing a test from Members & Invitations.

### Slice 6 · Android push

- **Status:** proposed
- **Depends on:** Slice 1
- **Gates:** separate authorization for a Firebase project, its credentials, and
  the egress it needs
- **Parity:** N2, X3

The slice covers:

- Firebase Cloud Messaging as a second transport on the same queue.
- A tap opens the right page in the app.
- Android messages carry only a reference. The app fetches the details after
  it wakes, because these messages are not end-to-end encrypted the way Web
  Push payloads are.

Read with the [native app plan](native-app-and-calendar.md).

### Slice 7 · Daily check-ins

- **Status:** merged in #339
- **Depends on:** Slice 1, Slice 4
- **Parity:** N3
- **Merge:** on green

Owners turn on check-ins and write their title and message in
**Admin → Privacy & Access**. Members opt in independently of other categories
and choose two local times under **Notifications → This Device**. A confirmed
tap opens the community's Home.

Rules:

- Record each slot once per sign-in, community, and local date. A repeated hour
  keeps the same slot key. A time skipped during a forward clock change becomes
  due at the first valid minute.
- Forecast wall-clock minutes by zone for one hour at a time. Delivery expires
  after ten minutes. Mute, quiet hours, and pause consume a suppressed slot.
- Recheck current consent, timing, membership, and session when queuing,
  claiming, and resolving the alert. The worker claims display once through
  the authenticated lookup.
- Push carries an opaque reference. Full detail uses current owner wording.
  Names shows the community and “Daily check-in”. Private shows “Folkstead” and
  “New activity”.

## Not in this plan

- Email notifications. Virtue Crew has none.
- A notification inbox or history inside the app. Home and unread counts
  already cover catching up.
- Sounds. Parity row C16 stays open.
- Sending announcements by push to members who have not opted in.

## Reference record

Virtue Crew at
[`129cfe1`](https://github.com/octadecimal/virtue-crew/tree/129cfe19776d396367aba4bea42b42416d7152ee).
Source inspected, not run.

| Behavior | Source | Carried forward | Intentional difference and why |
| --- | --- | --- | --- |
| Opt-in categories per device, removed on sign-out | `server/src/notifications.ts` (`preferences`, `deviceJoins`) | Yes | Adds community mute, because a member can belong to several communities |
| Queue with lease, version, four attempts, one-hour expiry | `server/src/notifications.ts` (`claim`, `deliver`) | Yes | Jobs carry a community and membership |
| Ten-second grouping for crew chat and RSVPs | `server/src/notifications.ts` (`groupWindow`) | Yes | None |
| Eligibility rechecked at send for mute, block, and timing | `server/src/notifications.ts` (`chatEligible`, `timingSuppressed`) | Yes | Also rechecks membership and community access |
| Suppressed alerts are discarded | `server/src/notifications.ts` (`discardSuppressed`) | Yes | None |
| Generic text; no message content | `server/src/notifications.ts` (`queueGlobalChatNotification`) | As the Private level | Full detail by default, by the user's decision; owner and member can reduce it |
| Quiet hours and one-hour or 24-hour pause | `server/src/notifications.ts` (`updateTiming`) | Yes | None |
| Weekly prompt, one device per member | `server/src/notifications.ts` (`claimPrompt`) | Yes | None |
| Admin test notification | `server/src/notifications.ts` (`queueTest`) | Yes | Owner, scoped to their community |
| Push endpoint allowlist | `server/src/notifications.ts` (`endpoint`) | Yes | None |
| Worker ignores a push for another account | `client/worker/notification-worker.ts` | Yes | None |
| Android data-only messages with generic text | `server/src/fcm.ts`, `client/src/native-notifications.ts` | Yes | None |
| Two daily check-in times per device | `server/src/notifications.ts` (`queueCheckin`) | Yes | Off unless the owner turns it on, with owner wording |
| Personal connection reminders, quick invite alerts | `server/src/connection-reminders.ts`, `server/src/spontaneous.ts` | Later | Planned with those features |

## Verification

Each slice starts with failing checks for its acceptance cases. Across slices:

- API tests for opt-in, session binding, sign-out cleanup, grouping, retries
  without replaying a sent alert, and every eligibility rule above.
- Isolation tests: a job never reaches a device of another account, a
  suspended membership, or a member of another community, and one community's
  mute and privacy level do not affect another.
- Privacy tests: the payload at each level contains only what the level allows.
- A worker test for the account check and the tap destination.
- A browser journey for turning notifications on and off, using a stubbed push
  service.
- `test-egress.sh` for the new firewall rule.
- Phone-width preview steps in each PR that touches the settings page.

## Open questions

- How long a preview may be, and whether photos or polls ever preview.
- The reminder lead times offered, and the default.
