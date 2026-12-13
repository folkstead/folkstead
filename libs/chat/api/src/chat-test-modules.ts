import { tmpdir } from "node:os";
import type { DynamicModule } from "@nestjs/common";
import { areaSourcesFrom, CommunitiesModule } from "#communities/api";
import { quietChatShareables } from "#messaging/api";
import type { Database, SessionAuth } from "#platform/api";
import { ChatAreaSource } from "./chat-area-source.js";
import { ChatModule } from "./chat.module.js";

/**
 * Chat alone, with core: nothing can be shared into a message (`quietChatShareables`), and Communities has Chat as its only
 * area source, since the unread totals and Home are core's routes. For specs only; they serve it with `openFeatureTestApp`.
 * Chat with Meetups, Discussions, and Direct Messages beside it is tested in apps/api/src/chat, as are photo uploads,
 * whose files need a real database path.
 */
export function chatTestModules(db: Database, auth: SessionAuth): DynamicModule[] {
  const chat = ChatModule.register(db, auth, { databasePath: ":memory:", staffEmails: [] }, quietChatShareables());
  const communities = CommunitiesModule.register(db, auth, tmpdir(), areaSourcesFrom([chat], [ChatAreaSource]));
  return [chat, communities];
}
