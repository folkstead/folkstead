import type { DynamicModule } from "@nestjs/common";
import { ConversationsModule } from "#discussions/api";
import { DirectMessagesModule } from "#direct-messages/api";
import { MeetupsModule } from "#meetups/api";
import type { Database, SessionAuth } from "#platform/api";
import { ChatModule } from "./chat.module.js";
import { MeetupChatModule } from "./meetup-chat.js";

/**
 * Chat with the features its messages and shares reach, composed as the app composes them: Meetups with Chat's side of
 * `MEETUP_CHAT`, Discussions, and Direct Messages. For specs only; they serve it with `openFeatureTestApp`. Photo files
 * need a real database path, so the specs that upload photos stay in apps/api.
 */
export function chatTestModules(db: Database, auth: SessionAuth): DynamicModule[] {
  const meetups = MeetupsModule.register(db, auth, MeetupChatModule.register(db));
  const conversations = ConversationsModule.register(db, auth);
  const directMessages = DirectMessagesModule.register(db, auth);
  return [meetups, conversations, directMessages, ChatModule.register(db, auth, { databasePath: ":memory:", staffEmails: [] }, meetups, conversations, directMessages)];
}
