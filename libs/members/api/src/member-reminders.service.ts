import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { DATABASE, findActivePlatformAccount, MembershipGuard, missingCommunity } from "#platform/api";
import type { Database } from "#platform/api";
import { memberPhoto, memberReminder, membership } from "#platform/api/schema";
import type { RequestMemberReminder } from "#contracts/member-reminders";

@Injectable()
export class MemberRemindersService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  request(accountId: string, communityId: string, membershipId: string, id: string, input: RequestMemberReminder) {
    this.db.transaction((tx) => {
      const actor = this.memberships.require(accountId, communityId, "memberReminders").membership;
      const target = tx.select().from(membership).where(and(eq(membership.communityId, communityId), eq(membership.id, membershipId))).get();
      if (!target || target.accountId === null || target.id === actor.id || target.status !== "active" || (target.role !== "member" && actor.role !== "owner")) {
        throw missingCommunity();
      }
      if (target.accessVersion !== input.expectedAccessVersion) throw new ConflictException({ code: "MEMBER_ACCESS_STALE" });

      const { kind } = input;
      const pending = tx.select({ id: memberReminder.id }).from(memberReminder).where(and(
        eq(memberReminder.communityId, communityId), eq(memberReminder.membershipId, membershipId), eq(memberReminder.kind, kind), eq(memberReminder.pending, true),
      )).get();
      const completed = kind === "profile-photo" && tx.select({ id: memberPhoto.membershipId }).from(memberPhoto).where(and(
        eq(memberPhoto.communityId, communityId), eq(memberPhoto.membershipId, membershipId),
      )).get();
      // The acknowledgement is identical for duplicate, ineligible, and completed tasks. Only the recipient sees the pending state.
      const opens = !pending && !completed && !!findActivePlatformAccount(tx, target.accountId);
      const recorded = tx.insert(memberReminder).values({ id, communityId, membershipId, kind, pending: opens })
        .onConflictDoNothing({ target: [memberReminder.membershipId, memberReminder.communityId, memberReminder.id] }).run();
      // The pending request is what reopens setup, so suspending the member withdraws it without reopening anything. Steps they skipped are offered again.
      if (kind === "setup" && opens && recorded.changes) {
        tx.update(membership).set({ setupSkippedSteps: null }).where(and(eq(membership.communityId, communityId), eq(membership.id, membershipId))).run();
      }
    }, { behavior: "immediate" });
  }

  dismiss(accountId: string, communityId: string, id: string) {
    this.db.transaction((tx) => {
      const member = this.memberships.require(accountId, communityId).membership;
      tx.update(memberReminder).set({ pending: false }).where(and(
        eq(memberReminder.communityId, communityId), eq(memberReminder.membershipId, member.id), eq(memberReminder.id, id), eq(memberReminder.pending, true),
      )).run();
    }, { behavior: "immediate" });
  }
}
