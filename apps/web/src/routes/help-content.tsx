import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

type HelpTopic = {
  id: string;
  title: string;
  questions: readonly { id: string; question: string; answer: ReactNode }[];
};

// Keep these IDs stable when editing a question. They are used in shared URLs.
export const helpTopics: readonly HelpTopic[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    questions: [
      {
        id: "how-do-i-join-a-community",
        question: "How do I join a community?",
        answer: <>
          <p>Open your invitation. Sign in with the email address the invitation is for, or create an account with that address and verify it. Open the verification link in the browser you signed up in and you come straight back to the invitation, signed in; on another device or browser, sign in first. Choose your display name, read the guidelines and, if you agree, check the box and select <strong>Join community</strong>. If the link doesn’t open, <Link to="." activeOptions={{ includeHash: true }} hash="why-is-my-invitation-unavailable">check your invitation</Link>.</p>
        </>,
      },
      {
        id: "how-do-i-switch-communities",
        question: "How do I switch communities?",
        answer: <>
          <p>Open the community name at the top of the page, or <strong>Communities</strong> if you’re outside a community. Choose the community you want. <strong>Your Week</strong> brings your plans and updates together.</p>
        </>,
      },
      {
        id: "how-do-i-change-my-profile",
        question: "How do I change my profile?",
        answer: <>
          <p>Open <strong>Profile</strong> in the community you want to update. Choose <strong>Add photo</strong> to add a picture or <strong>Change photo</strong> if you already have one. Edit a field and save it with the button beside that answer. Check <Link to="." activeOptions={{ includeHash: true }} hash="who-can-see-my-profile-answers">who can see your answers</Link> before you share.</p>
        </>,
      },
    ],
  },
  {
    id: "meetups",
    title: "Meetups",
    questions: [
      {
        id: "how-do-i-reply-to-a-meetup",
        question: "How do I reply to a meetup?",
        answer: <>
          <p>Open <strong>Meetups</strong> and choose the meetup. When replies are open, select <strong>Yes</strong>, <strong>Maybe</strong> or <strong>No</strong>. Your reply saves right away. If the meetup is both in person and online, choose how you’ll join and select <strong>Save</strong>. While replies are open, choose <strong>Change</strong> to pick another answer or <strong>Remove my reply</strong>.</p>
          <p><strong>No</strong> saves without your name. Where the community shows attendee names, you can then choose <strong>Show my name to the organizer</strong> for that one reply. Only the organizer sees it, and <strong>Hide my name</strong> takes it back without changing your answer. The organizer also sees how many chose each reason, so in a small group your reason can be guessed. For an older No, remove your reply and answer No again to get the choice.</p>
        </>,
      },
      {
        id: "is-a-proposed-meetup-going-ahead",
        question: "Is a proposed meetup going ahead?",
        answer: <>
          <p><strong>Proposed</strong> means the organizer is collecting replies. Your <strong>Yes</strong> tells them you can come. Look for <strong>Confirmed</strong> before you count on that time. For a confirmed online or hybrid meetup, open the meetup and choose <strong>Join online</strong> when available.</p>
        </>,
      },
      {
        id: "how-do-i-add-a-meetup-to-my-calendar",
        question: "How do I add a meetup to my calendar?",
        answer: <>
          <p>On the web, open an upcoming confirmed meetup and choose <strong>Download calendar file</strong>. Open the file in your calendar. Check who shares that calendar first. If plans change, update the copy you imported.</p>
          <p>In the Android app, open an upcoming confirmed meetup and choose <strong>Add to phone calendar</strong>. Review the access request. The app can update the event when you return to Folkstead.</p>
        </>,
      },
      {
        id: "can-i-tell-the-organizer-how-it-went",
        question: "Can I tell the organizer how it went?",
        answer: <>
          <p>If you replied and the confirmed meetup has started, look for <strong>Private feedback</strong> on the meetup. Write your note and choose <strong>Send feedback</strong>. The organizer sees your name with it. You can edit or delete it there.</p>
        </>,
      },
    ],
  },
  {
    id: "making-plans",
    title: "Making Plans",
    questions: [
      {
        id: "how-do-i-suggest-a-meetup",
        question: "How do I suggest a meetup?",
        answer: <>
          <p>In <strong>Meetups</strong>, choose <strong>Propose a meetup</strong>. Give it a title, choose how you’ll meet and add the place or online link it needs. Set a time and duration, then choose <strong>Propose meetup</strong>. Review replies and choose <strong>Confirm meetup</strong> when the plan is settled.</p>
        </>,
      },
      {
        id: "can-i-suggest-another-time",
        question: "Can I suggest another time for a meetup?",
        answer: <>
          <p>Open the upcoming meetup and choose <strong>Suggest another time</strong>, with or without a reply. Enter a date and start, then choose <strong>Send suggestion</strong>. The organizer sees your name, the date and the start. It doesn’t change your reply or the meetup. In a small group, the organizer may be able to guess your answer from the reply and reason totals. You can edit or withdraw your suggestion on the meetup. It ends if the meetup is cancelled, or if its time, time zone, length, attendance mode, location or meeting link changes.</p>
        </>,
      },
      {
        id: "how-do-i-tell-organizers-when-i-am-free",
        question: "How do I tell organizers when I am free?",
        answer: <>
          <p>Open the account menu and choose <strong>Usual Times</strong>. Mark the mornings, afternoons and evenings that usually work for you. Choose <strong>Save times</strong>. The same week applies across your communities. Organizers see how many people a time suits. If a meetup moves to another time on the same day and your usual times cover it, your Yes stays. <Link to="." activeOptions={{ includeHash: true }} hash="how-do-i-reply-to-a-meetup">Reply to each meetup</Link> to say whether you can go.</p>
        </>,
      },
      {
        id: "can-i-show-when-i-am-available-for-a-call",
        question: "Can I show when I am available for a call?",
        answer: <>
          <p>Save your <Link to="." activeOptions={{ includeHash: true }} hash="how-do-i-tell-organizers-when-i-am-free">usual times</Link> first. In a community that offers it, open <strong>Profile</strong> and turn on <strong>Show when I’m available to call</strong>. A badge appears during those times. You decide separately whether to share a phone number.</p>
        </>,
      },
    ],
  },
  {
    id: "staying-connected",
    title: "Staying Connected",
    questions: [
      {
        id: "how-do-i-send-a-direct-message",
        question: "How do I send a direct message?",
        answer: <>
          <p>Open <strong>Chat</strong>. On a phone, choose <strong>Messages</strong>. Choose <strong>New message</strong> and pick a member of this community. Check the name above the conversation before sending. For a message to the group, use <strong>Community Chat</strong>.</p>
        </>,
      },
      {
        id: "how-do-i-mention-someone",
        question: "How do I mention someone?",
        answer: <>
          <p>In Community Chat or a discussion, type <strong>@</strong> and part of the person’s display name. Choose their name from the suggestions. Everyone who can read the post can still read the mention. For a one-to-one conversation, <Link to="." activeOptions={{ includeHash: true }} hash="how-do-i-send-a-direct-message">send a direct message</Link>.</p>
        </>,
      },
      {
        id: "how-do-i-add-a-photo-to-a-message",
        question: "How do I add a photo to a message?",
        answer: <>
          <p>When photos are available, open <strong>Chat actions</strong> and choose <strong>Add a photo</strong>. Check the picture and the conversation. Add a caption if you like, then choose <strong>Send</strong>. Ask the people in the photo before you share it.</p>
        </>,
      },
    ],
  },
  {
    id: "privacy-and-safety",
    title: "Privacy and Safety",
    questions: [
      {
        id: "who-can-see-my-profile-answers",
        question: "Who can see my profile answers?",
        answer: <>
          <p>Open <strong>Profile</strong> and check the audience beside each field. For a date or contact detail, keep <strong>Only Me</strong> or choose an available sharing option. For <strong>Selected Members</strong>, open <strong>Choose members</strong>, select people and choose <strong>Done</strong>. Save the field to apply the change. A required answer can still be private.</p>
        </>,
      },
      {
        id: "can-i-keep-a-milestone-private",
        question: "Can I keep a milestone private?",
        answer: <>
          <p>Keep the date set to <strong>Only Me</strong>. If you see <strong>Celebrate my milestones in Community Chat</strong>, leave it off too. A celebration can give away the date. Turning celebrations off leaves earlier posts in place.</p>
        </>,
      },
      {
        id: "how-do-i-hide-my-name-on-the-attendee-list",
        question: "How do I hide my name on the attendee list?",
        answer: <>
          <p>Open <strong>Profile</strong> and find <strong>Privacy</strong>. Clear <strong>Show my name on Meetups I’m attending</strong>. This changes name sharing for your <strong>Yes</strong> and <strong>Maybe</strong> replies and Chat attendance notices in that community. Your RSVP still counts.</p>
          <p>A <strong>No</strong> is separate. It has your name only if you choose <strong>Show my name to the organizer</strong> on that reply.</p>
        </>,
      },
      {
        id: "how-do-i-block-someone",
        question: "How do I block someone?",
        answer: <>
          <p>In your direct conversation, open <strong>More actions</strong>, choose <strong>Block</strong> and confirm. Neither of you can send new messages there. Earlier messages and shared posts stay visible. You can <Link to="." activeOptions={{ includeHash: true }} hash="how-do-i-report-a-message">report a message</Link> separately.</p>
        </>,
      },
      {
        id: "how-do-i-report-a-message",
        question: "How do I report a message?",
        answer: <>
          <p>Open <strong>Message actions</strong> on the message and choose <strong>Report</strong>. Check who will receive it. Reviewers see your display name in this community, the selected message, any included photo and any reason you add. Reporting a direct message shares just that message. Choose <strong>Send report</strong>. The report itself doesn’t remove the message.</p>
        </>,
      },
    ],
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    questions: [
      {
        id: "why-is-my-invitation-unavailable",
        question: "Why is my invitation unavailable?",
        answer: <>
          <p>Check that you’re signed in with the verified email address the invitation is for. If you already joined, <Link to="." activeOptions={{ includeHash: true }} hash="how-do-i-switch-communities">switch to the community</Link>. The link may have expired or been used. Ask the sender for a fresh link if you still need one.</p>
        </>,
      },
      {
        id: "how-do-i-reset-my-password",
        question: "How do I reset my password?",
        answer: <>
          <p>Choose <strong>Forgot your password?</strong> on the sign-in page. Enter your account email address and check your inbox for a reset link. This changes the password you use across Folkstead.</p>
        </>,
      },
      {
        id: "why-is-chat-quiet",
        question: "Why is Chat quiet?",
        answer: <>
          <p>In the account menu, open <strong>Notifications</strong>. Under <strong>Chat Sounds</strong>, choose <strong>On</strong> and try <strong>Play sound</strong>. Keep Folkstead open and tap or click the page. One tab plays the tone. If a direct conversation is muted, open <strong>More actions</strong> and choose <strong>Unmute</strong>.</p>
        </>,
      },
    ],
  },
];
