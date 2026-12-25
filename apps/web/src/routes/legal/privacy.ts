import { legalDetails } from "@folkstead/contracts/legal";

const { operatorLegalName } = legalDetails;

export default `${operatorLegalName === null ? "" : `${operatorLegalName} operates Folkstead. `}We use the information below to run
the service, deliver the features you choose, protect accounts, and review
reports.

## Your Account and Sign-In

- **Account information.** We store your platform account name and ID, your
  username if you set one, and your email address if you provide one. We also
  record your account status, whether we’ve verified your email, and the version
  and time of your acceptance of the Terms and this policy.
- **Your Details.** If you choose to use Your Details, we store the preferred
  display name, About Me, interests, town or region, birthday (month and day),
  website, photo, and preferences you save there for future community profiles.
  Only you can view these details and this photo in Folkstead. We re-encode the
  photo and remove embedded metadata such as GPS coordinates. You can edit,
  replace, or remove them at any time. When you join or create a
  community, we may offer to copy these details into your new profile there.
  Nothing is copied until you confirm it. Each copy becomes a separate community
  profile entry or photo; members of that community always see a display name or
  photo you copy, while other entries follow the sharing choices you make there
  (a copied birthday starts as Only me). Changing or removing Your Details later
  leaves existing community profiles unchanged. Using the same details in more
  than one community can let people recognize you in both.
- **Passwords and passkeys.** If you use a password, we store a password hash.
  For a passkey, we store its public key, credential ID, and information needed
  to recognize it. Your device or passkey provider keeps the private key.
- **Google sign-in.** Where Google sign-in is available and you choose it,
  Google provides an account identifier for sign-in. A Google-verified email
  can meet a community’s verified-email requirement. Google handles its part of
  the sign-in under the [Google Privacy Policy](https://policies.google.com/privacy).
- **Sessions and IP addresses.** A session cookie keeps you signed in. Creating an
  account from an invitation also sets a one-hour cookie, so that verifying your
  email in the same browser can sign you in. We use the client IP address
  Cloudflare passes to us to limit repeated sign-in attempts.
  Sign-in session records can also include an IP address and browser information.

## Information in Each Community

- **Profiles.** Each community has its own record of your membership, role,
  display name, profile photo, bio, and any optional information you add.
  Profile and contact details are visible according to the sharing choices
  available in that community. A community’s members and administrators see
  your identity there. Folkstead does not show them your identities or
  memberships elsewhere.
- **Posts, chat, and photos.** We store what you post in Discussions, Community
  Chat, and other shared areas, including photos, along with who posted it and
  when. Members with access to that area can see the content. We re-encode
  uploaded photos and remove embedded metadata such as GPS coordinates. The
  image itself can still show people or places.
- **Direct messages.** We store your messages, including attached photos, for
  the people in the conversation. Owners and admins have no general access to
  direct messages. If someone reports a message, an authorized reviewer can
  see the submitted evidence from that message.
- **Meetups and availability.** We store meetup details and replies. Members
  can see your name on Meetups you plan to attend, depending on the community’s
  settings and your sharing choices. If you save Usual Times, we use the same schedule
  across your communities to help plan meetups. Organizers can see counts of
  people a time suits. If you opt in to call availability in a community,
  members there can see a badge during the times you’re available.
- **No replies.** A No is unnamed unless you choose otherwise. Where a community
  shows attendee names, after answering No you can choose to show your
  community display name on that reply to the Meetup’s organizer alone. Being
  an owner or admin gives no access to it. You can hide it while replies are
  open. Changing or removing your answer ends the choice. So does a change to
  the Meetup’s time, time zone, length, attendance mode, location or meeting
  link, or you or the organizer leaving the community. A block between you and
  the organizer hides your name, and it stops showing when replies close or the
  Meetup is cancelled. Turning attendee names off also hides it. It can show
  again if they are turned back on, unless you hid it while replies were open.
  We store your choice with your reply. Totals of decline reasons are shown
  separately, but in a small group the organizer may be able to guess your
  reason.
- **Time suggestions.** If you suggest another time for a Meetup, we store the
  date and start time you suggest. Besides you, only the Meetup's organizer
  can see it, with your community display name. Being an owner or admin gives
  no access to it. It is separate from your reply, and sending another
  replaces it. You can edit or withdraw it before the Meetup starts, unless
  the Meetup is cancelled. It is deleted if the Meetup is cancelled, if its
  time, time zone, length, attendance mode, location or meeting link changes,
  or if you or the organizer are suspended, leave, are removed or delete your
  account. A block between you and the organizer hides it and stops you
  sending or editing one, though you can still withdraw it. It can show again
  if the block is lifted before the Meetup starts. Once the Meetup starts it
  is no longer shown, but stays stored. In a small group, the organizer may be
  able to compare it with replies and reason totals to guess your answer.
- **Profile Dates.** Saving a milestone date is optional, and it is private by
  default. You choose whether to share it and, separately, whether to allow
  milestone celebrations. A celebration can let other members work out the
  date even if the date is hidden on your profile.
- **Member since.** Active members of your community can see the month and
  year you joined by default, when the date is known. Hide it from everyone on
  that bio under **Edit Profile** → **Privacy**. This setting is separate for
  each community.
- **Last active.** We record the local calendar date when you last used that
  community while it was open and in use. The owner and authorized admins can
  see that date in **Member Access**. You can’t turn off the recording or their
  access to it. Where the optional bio setting is available, you can choose to
  show others in that community a range such as “Active in the past week,”
  “Active in the past month,” or “Active 30 or more days ago.” That setting is
  off by default and controls only your bio.

## What Owners, Admins, and Staff Can See

Owners and authorized admins can see membership and invitation records for
their own community, including community display names, roles, and membership
status. Member Access shows the last active date, whether community setup is
complete, whether usual times are set, and whether the community can send the
member push notifications. These indicators omit the underlying schedule and
device settings. Administrative access does not reveal private milestone dates
or which other communities you’ve joined.

The community’s **Activity Log** records events such as joins, changes to
display names and profile photos, role and access changes, and moderation
actions. It can include the names used at the time, the action, its time, and
the reason given for the action. Owners and admins with Activity Log permission
can search current and former names. Entries expire after 90 days.

A report can include the reported message or photo, the people involved, the
time, and any reason you give. Reviewers receive the reported item and its
context. The rest of a private conversation stays with its participants.
Folkstead staff review a community report only if it concerns the community’s
sole owner. They see the report and community name, and each staff access is
logged. Staff cannot use this access to browse the community.

Report evidence expires 30 days after submission, even if the original is
removed sooner. A record of the report and its outcome can remain after the
evidence is removed.

## Notifications

If you enable Web Push, we store the browser’s push address and subscription
keys for your device and session, along with your notification choices and any
timing settings you provide. We use your browser’s push service to send
encrypted alerts. Alerts can be visible on your lock screen or on a shared
device. You can change what you receive in **Notifications** or turn off
delivery in your browser or device settings.

## Hosting, Email, and Tracking

Folkstead runs on an OVHcloud virtual private server. Cloudflare provides DNS
and routes requests through Cloudflare Tunnel. Cloudflare Email Sending
processes the recipient address and message to deliver service emails such as
verification and password reset links.

We do not sell personal information. The Folkstead web app does not display ads
or use third-party analytics or advertising trackers.

## Retention and Deletion

We keep account and community information to operate the service and handle
membership, safety, and recovery. If you leave a community, your profile and
profile links there are removed. Existing posts keep the display name you used
there. If you delete your Folkstead account, we remove your profiles, photos,
settings, and sign-in details from active storage. Shared posts and direct
messages can remain under “Deleted member.” The text can still identify you if
it contains details you shared. Account deletion cannot retrieve copies other
people have saved.

The 30-day report evidence and 90-day Activity Log periods still apply to
existing records after deletion. If the last owner closes a community, we
notify members. The community is read-only for 30 days and can be reopened by
an owner during that time. We remove its data from active storage after that
period if it stays closed.

We use Litestream to keep 30 days of database backups in a private Cloudflare
R2 bucket. We also back up uploaded files to R2 and schedule removed or replaced
backup files to expire after 30 days. Deleted profiles, removed content, and
expired report evidence can remain in earlier backups until those copies
expire. After a restore we reapply deletions and expirations before the service
resumes.

## Your Choices and Rights

Use your account settings and **Edit Profile** in each community to view or
correct information you provided and change what you share. To request access
to personal information we hold about you, ask us to correct it, or request
deletion, contact privacy@folkstead.app. We may need to verify your identity before
acting on a request. Your rights depend on the law that applies to you.
See [How to Delete Your Account](#how-to-delete-your-account).

## Children’s Privacy

Folkstead is not for anyone under 18. If we learn that an account belongs to
someone under 18, we delete it. Contact privacy@folkstead.app if you believe
someone under 18 has created an account.

## Changes and Contact

We publish updates to this policy here with a new effective date. When the
version changes, we show you a summary and ask you to accept the updated policy
along with the Terms before continuing. For privacy questions or requests,
contact ${operatorLegalName ?? "us"} at privacy@folkstead.app.`;
