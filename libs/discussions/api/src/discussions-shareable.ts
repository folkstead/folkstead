import { Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { ChatShareable, ChatShareViewer } from "#messaging/api";
import { featureEnabled, requireFeature } from "#platform/api";
import { thread } from "./schema.js";
import { topicMissing } from "./conversations.service.js";

type Reading = Parameters<ChatShareable<"thread">["shared"]>[0];

/** A Discussions topic shared into Chat. Both calls check the Discussions switch, and read only this community's topics. */
@Injectable()
export class DiscussionsShareable implements ChatShareable<"thread"> {
  readonly kind = "thread";

  requireShareable(tx: Reading, { community }: ChatShareViewer, threadId: string): void {
    requireFeature(community, "discussions");
    if (!this.row(tx, community.id, threadId)) throw topicMissing();
  }

  shared(db: Reading, { community }: ChatShareViewer, threadId: string) {
    return featureEnabled(community, "discussions") ? this.row(db, community.id, threadId) ?? null : null;
  }

  private row(db: Reading, communityId: string, threadId: string) {
    return db.select({ id: thread.id, title: thread.title }).from(thread)
      .where(and(eq(thread.communityId, communityId), eq(thread.id, threadId))).get();
  }
}
