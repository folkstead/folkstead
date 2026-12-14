import { tmpdir } from "node:os";
import type { DynamicModule } from "@nestjs/common";
import { ChatAreaSource, ChatModule, ChatPostsModule, MessagePhotosModule } from "#chat/api";
import { areaSourcesFrom, CommunitiesModule } from "#communities/api";
import { ConversationsModule, DiscussionsShareable } from "#discussions/api";
import { DirectMessagesModule } from "#direct-messages/api";
import { MeetupsModule, MeetupsShareable } from "#meetups/api";
import { chatShareablesFrom } from "#messaging/api";
import { memberExtensions, ScheduledPostsModule } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";

/**
 * Chat with the features its messages and shares reach, composed as the app composes them but without sign-in: Meetups with
 * Chat's side of `MEETUP_CHAT` and `AUTOMATIC_POSTS`, Discussions and Direct Messages with Chat's `MESSAGE_PHOTOS`, and
 * Discussions and Meetups as the `CHAT_SHAREABLES` implementers (a spec may pass another list). A feature library's own
 * specs cannot assemble these, so the specs that need them live in the app and serve this with `openFeatureTestApp`.
 */
export function chatWithSharers(db: Database, auth: SessionAuth, shareables?: DynamicModule, databasePath = ":memory:"): DynamicModule[] {
  const posts = ChatPostsModule.register();
  const meetups = MeetupsModule.register(db, auth, posts, memberExtensions(), ScheduledPostsModule.register(db, posts));
  const photos = MessagePhotosModule.register(db, { databasePath });
  const conversations = ConversationsModule.register(db, auth, photos);
  const directMessages = DirectMessagesModule.register(db, auth, photos);
  const sharing = shareables ?? chatShareablesFrom([conversations, meetups], [DiscussionsShareable, MeetupsShareable]);
  const chat = ChatModule.register(db, auth, { databasePath, staffEmails: [] }, sharing);
  const communities = CommunitiesModule.register(db, auth, tmpdir(), areaSourcesFrom([chat], [ChatAreaSource]));
  return [meetups, conversations, directMessages, chat, communities];
}
