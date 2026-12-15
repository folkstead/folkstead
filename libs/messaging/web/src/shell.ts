// What the app loads at start from Messaging: the community-scoped drafts, which the frame clears on a community change
// and the shell clears on sign-out, and the staging that pages of other areas use to share into Chat. The message text,
// photos, and mention suggestions download with the pages that show them, through `#messaging/web`.
export { clearChatDrafts, stageChatMeetup } from "./draft-store";
export { ChatCommunityScope } from "./chat-community-scope";
