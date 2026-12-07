import { randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { Community, CreateCommunity } from "../../../../libs/contracts/src/community.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { community, membership } from "../db/schema.js";
import { MembershipGuard } from "./membership.guard.js";

function project(row: { community: typeof community.$inferSelect; membership: typeof membership.$inferSelect; logo?: { communityId: string } | null }): Community {
  const { id, slug, name, purpose, guidelines, theme } = row.community;
  return { id, slug, name, purpose, guidelines, theme, hasLogo: Boolean(row.logo), membership: { displayName: row.membership.displayName, role: row.membership.role } };
}

@Injectable()
export class CommunitiesService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  create(accountId: string, operationKey: string, input: CreateCommunity): Community {
    const id = randomUUID();
    const base = input.name.normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "community";
    const createdAt = new Date();
    const values = {
      id,
      slug: base,
      name: input.name,
      purpose: input.purpose,
      guidelines: input.guidelines,
      theme: input.theme,
      createdAt,
    };

    return this.db.transaction((tx) => {
      const original = tx.select({ communityId: membership.communityId }).from(membership).where(and(
        eq(membership.accountId, accountId), eq(membership.createOperationKey, operationKey),
      )).get();
      if (original) {
        const result = project(this.memberships.require(accountId, original.communityId, "owner"));
        if (result.name !== input.name || result.purpose !== input.purpose || result.guidelines !== input.guidelines
          || result.theme !== input.theme || result.membership.displayName !== input.displayName) {
          throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
        }
        return result;
      }
      const created = tx.insert(community).values(values)
        .onConflictDoNothing({ target: community.slug }).returning().get()
        ?? tx.insert(community).values({ ...values, slug: base + "-" + id }).returning().get();
      const owner = tx.insert(membership).values({
        id: randomUUID(),
        communityId: created.id,
        accountId,
        createOperationKey: operationKey,
        displayName: input.displayName,
        role: "owner",
        createdAt,
      }).returning().get();
      return project({ community: created, membership: owner });
    }, { behavior: "immediate" });
  }

  list(accountId: string): Community[] {
    return this.memberships.list(accountId).map(project);
  }

  summary(accountId: string, slug: string): Community {
    return project(this.memberships.requireBySlug(accountId, slug));
  }
}
