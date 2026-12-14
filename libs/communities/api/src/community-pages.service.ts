import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { communityPagesSaveSchema, storedCommunityPagesSchema } from "#contracts/community-pages";
import type { CommunityPagesSettings } from "#contracts/community-pages";
import { DATABASE, MembershipGuard, missingCommunity, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { communityPages } from "./schema.js";

@Injectable()
export class CommunityPagesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  list(accountId: string, communityId: string) {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId);
      return { pages: this.load(tx, communityId).pages.map(({ id, title }) => ({ id, title })) };
    });
  }

  read(accountId: string, communityId: string, pageId: string) {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId);
      const page = this.load(tx, communityId).pages.find(({ id }) => id === pageId);
      if (!page) throw missingCommunity();
      return { id: page.id, title: page.title, body: page.body };
    });
  }

  settings(accountId: string, communityId: string) {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "settings");
      return this.load(tx, communityId);
    });
  }

  save(accountId: string, communityId: string, body: unknown): CommunityPagesSettings {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "settings");
      const { pages, revision } = validation(communityPagesSaveSchema, body);
      const current = this.load(tx, communityId);
      const byId = new Map(current.pages.map((page) => [page.id, page]));
      const now = new Date().toISOString();
      const next = pages.map((page) => {
        const previous = byId.get(page.id);
        return previous?.title === page.title && previous.body === page.body ? previous : { ...page, updatedAt: now };
      });

      // Retrying a published list is safe even after a lost response. Reordering leaves content timestamps alone.
      const unchanged = next.length === current.pages.length && next.every((page, index) => page === current.pages[index]);
      if (unchanged) return current;
      if (current.revision !== revision) throw new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });

      const values = { pages: JSON.stringify(next), revision: revision + 1 };
      const saved = revision === 0
        ? tx.insert(communityPages).values({ communityId, ...values }).onConflictDoNothing().returning().get()
        : tx.update(communityPages).set(values)
          .where(and(eq(communityPages.communityId, communityId), eq(communityPages.revision, revision))).returning().get();
      if (!saved) throw new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });
      return { pages: next, revision: saved.revision };
    }, { behavior: "immediate" });
  }

  private load(db: Pick<Database, "select">, communityId: string): CommunityPagesSettings {
    const saved = db.select().from(communityPages).where(eq(communityPages.communityId, communityId)).get();
    if (!saved) return { pages: [], revision: 0 };
    return { pages: storedCommunityPagesSchema.parse(JSON.parse(saved.pages)), revision: saved.revision };
  }
}
