import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq, isNull } from "drizzle-orm";
import { saveAvailableToCallSchema, usualTimeSlotsSchema } from "#usual-times/contracts";
import type { AvailableToCallSetting } from "#usual-times/contracts";
import { DATABASE, MembershipGuard, requireFeature, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { accountUsualTimes, availableToCall } from "./schema.js";

type Reader = Pick<Database, "select">;

/** Whether the account has saved at least one slot. A dismissed reminder keeps an empty grid, which does not count. */
export function hasUsualTimes(db: Reader, accountId: string) {
  const row = db.select({ slots: accountUsualTimes.slots }).from(accountUsualTimes).where(eq(accountUsualTimes.accountId, accountId)).get();
  return row !== undefined && usualTimeSlotsSchema.parse(JSON.parse(row.slots)).length > 0;
}

/** A member's own Available to call switch for one community. Responses carry neither the zone nor the usual times. */
@Injectable()
export class AvailableToCallService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  read(accountId: string, communityId: string): AvailableToCallSetting {
    return this.db.transaction((tx) => {
      const { community, membership } = this.memberships.require(accountId, communityId);
      requireFeature(community, "available-to-call");
      return this.setting(tx, accountId, communityId, membership.id);
    });
  }

  save(accountId: string, communityId: string, body: unknown): AvailableToCallSetting {
    const input = validation(saveAvailableToCallSchema, body);
    return this.db.transaction((tx) => {
      const { community, membership } = this.memberships.require(accountId, communityId);
      requireFeature(community, "available-to-call");
      if (!input.on) {
        tx.delete(availableToCall).where(and(eq(availableToCall.communityId, communityId), eq(availableToCall.membershipId, membership.id))).run();
      } else {
        if (!hasUsualTimes(tx, accountId)) throw new ConflictException({ code: "USUAL_TIMES_REQUIRED", message: "Set your usual times first." });
        if (input.timeZone !== undefined) {
          tx.update(accountUsualTimes).set({ timeZone: input.timeZone }).where(and(eq(accountUsualTimes.accountId, accountId), isNull(accountUsualTimes.timeZone))).run();
        }
        tx.insert(availableToCall).values({ communityId, membershipId: membership.id, createdAt: new Date() }).onConflictDoNothing().run();
      }
      return this.setting(tx, accountId, communityId, membership.id);
    }, { behavior: "immediate" });
  }

  private setting(db: Reader, accountId: string, communityId: string, membershipId: string): AvailableToCallSetting {
    const on = db.select({ id: availableToCall.membershipId }).from(availableToCall)
      .where(and(eq(availableToCall.communityId, communityId), eq(availableToCall.membershipId, membershipId))).get() !== undefined;
    return { on, hasUsualTimes: hasUsualTimes(db, accountId) };
  }
}
