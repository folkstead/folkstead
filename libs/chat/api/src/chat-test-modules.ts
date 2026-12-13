import { tmpdir } from "node:os";
import type { DynamicModule } from "@nestjs/common";
import { areaSourcesFrom, CommunitiesModule } from "#communities/api";
import { ConversationsModule, DiscussionsShareable } from "#discussions/api";
import { DirectMessagesModule } from "#direct-messages/api";
import { MeetupsModule, MeetupsShareable } from "#meetups/api";
import { chatShareablesFrom } from "#messaging/api";
import { memberExtensions, ScheduledPostsModule } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { ChatAreaSource } from "./chat-area-source.js";
import { ChatModule } from "./chat.module.js";
import { ChatPostsModule } from "./chat-posts.js";
import { MessagePhotosModule } from "./message-photos.js";

/**
 * Chat with the features its messages and shares reach, composed as the app composes them: Meetups with Chat's side of
 * `MEETUP_CHAT` and `AUTOMATIC_POSTS`, Discussions and Direct Messages with Chat's `MESSAGE_PHOTOS`, Discussions and Meetups as the `CHAT_SHAREABLES` implementers
 * (a spec may pass another list), and Communities with Chat as its only area source (the unread totals and Home are core's routes). For specs only; they serve it with `openFeatureTestApp`. Photo files
 * need a real database path, so the specs that upload photos stay in apps/api.
 */
export function chatTestModules(db: Database, auth: SessionAuth, shareables?: DynamicModule): DynamicModule[] {
  const posts = ChatPostsModule.register();
  const meetups = MeetupsModule.register(db, auth, posts, memberExtensions(), ScheduledPostsModule.register(db, posts));
  const photos = MessagePhotosModule.register(db, { databasePath: ":memory:" });
  const conversations = ConversationsModule.register(db, auth, photos);
  const directMessages = DirectMessagesModule.register(db, auth, photos);
  const sharing = shareables ?? chatShareablesFrom([conversations, meetups], [DiscussionsShareable, MeetupsShareable]);
  const chat = ChatModule.register(db, auth, { databasePath: ":memory:", staffEmails: [] }, conversations, directMessages, sharing);
  const communities = CommunitiesModule.register(db, auth, tmpdir(), areaSourcesFrom([chat], [ChatAreaSource]));
  return [meetups, conversations, directMessages, chat, communities];
}
