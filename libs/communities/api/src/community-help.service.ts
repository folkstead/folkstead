import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { communityHelpQuestionsSchema, communityHelpSettingsSchema } from "#contracts/community-help";
import type { CommunityHelpSettings } from "#contracts/community-help";
import { DATABASE, MembershipGuard, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { communityHelp } from "./schema.js";

@Injectable()
export class CommunityHelpService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  read(accountId: string, communityId: string) {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId);
      return { questions: this.load(tx, communityId).questions };
    });
  }

  settings(accountId: string, communityId: string) {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "settings");
      return this.load(tx, communityId);
    });
  }

  save(accountId: string, communityId: string, body: unknown): CommunityHelpSettings {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "settings");
      const { questions, revision } = validation(communityHelpSettingsSchema, body);
      const current = this.load(tx, communityId);
      const text = JSON.stringify(questions);
      // A retry after a lost response succeeds if this exact list is already published.
      if (text === JSON.stringify(current.questions)) return current;
      if (current.revision !== revision) throw new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });

      const saved = revision === 0
        ? tx.insert(communityHelp).values({ communityId, revision: 1, questions: text }).onConflictDoNothing().returning().get()
        : tx.update(communityHelp).set({ revision: revision + 1, questions: text })
          .where(and(eq(communityHelp.communityId, communityId), eq(communityHelp.revision, revision))).returning().get();
      if (!saved) throw new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });
      return { questions, revision: saved.revision };
    }, { behavior: "immediate" });
  }

  private load(db: Pick<Database, "select">, communityId: string): CommunityHelpSettings {
    const saved = db.select().from(communityHelp).where(eq(communityHelp.communityId, communityId)).get();
    if (!saved) return { questions: [], revision: 0 };
    return { questions: communityHelpQuestionsSchema.parse(JSON.parse(saved.questions)), revision: saved.revision };
  }
}
