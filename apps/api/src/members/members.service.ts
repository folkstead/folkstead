import { Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { MemberDirectory } from "../../../../libs/contracts/src/members.js";
import { activeCommunityMember, MembershipGuard } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { membership, user } from "../db/schema.js";

@Injectable()
export class MembersService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  list(accountId: string, communityId: string): MemberDirectory {
    const viewer = this.memberships.require(accountId, communityId);
    const rows = this.db.select({ membershipId: membership.id, displayName: membership.displayName })
      .from(membership)
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(eq(membership.communityId, communityId), activeCommunityMember())).all();
    const collator = new Intl.Collator(undefined, { sensitivity: "base" });
    return {
      viewerMembershipId: viewer.membership.id,
      members: rows.sort((left, right) => collator.compare(left.displayName, right.displayName) || left.membershipId.localeCompare(right.membershipId)),
    };
  }
}
