import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { AccountSetup, AccountSetupStep, CommunitySetup, CommunitySetupStep, SetupStepStatus } from "#contracts/setup";
import { DATABASE, findActivePlatformAccount, hasPasskey, MembershipGuard } from "#platform/api";
import type { Database } from "#platform/api";
import { memberPhoto, memberReminder, membership, user } from "#platform/api/schema";
import { profileFieldsSetUp } from "#profile-dates/api";
import { hasUsualTimes } from "#usual-times/api";
import { NotificationTools } from "../notifications/notification-tools.js";
import { PushDevices } from "../notifications/push-devices.js";
import type { DeviceAccount } from "../notifications/push-devices.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
const storedSteps = z.array(z.string());

function skippedSteps(stored: string | null) {
  return new Set(stored === null ? [] : storedSteps.parse(JSON.parse(stored)));
}

const settled = (steps: readonly { status: SetupStepStatus }[]) => steps.every(({ status }) => status !== "open");

/** Guided setup for an account and for one membership. It reads what each feature has saved, and stores only skips and completion. */
@Injectable()
export class SetupService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(PushDevices) private readonly devices: PushDevices,
    @Inject(NotificationTools) private readonly notifications: NotificationTools,
  ) {}

  account(account: DeviceAccount): AccountSetup {
    return this.db.transaction((tx) => this.readAccount(tx, account));
  }

  skipAccount(account: DeviceAccount, step: AccountSetupStep): AccountSetup {
    return this.db.transaction((tx) => {
      const skipped = skippedSteps(this.accountRow(tx, account.id).skipped).add(step);
      tx.update(user).set({ accountSetupSkippedSteps: JSON.stringify([...skipped]) }).where(eq(user.id, account.id)).run();
      return this.readAccount(tx, account);
    }, { behavior: "immediate" });
  }

  completeAccount(account: DeviceAccount): AccountSetup {
    return this.db.transaction((tx) => {
      this.finishAccount(tx, account.id);
      return this.readAccount(tx, account);
    }, { behavior: "immediate" });
  }

  community(accountId: string, communityId: string): CommunitySetup {
    return this.db.transaction((tx) => this.readCommunity(tx, accountId, communityId));
  }

  skipCommunity(accountId: string, communityId: string, step: CommunitySetupStep, sequence?: CommunitySetup["sequence"]): CommunitySetup {
    return this.db.transaction((tx) => {
      const { membership: member } = this.memberships.require(accountId, communityId);
      this.checkSequence(tx, communityId, member.id, sequence);
      const skipped = skippedSteps(member.setupSkippedSteps).add(step);
      tx.update(membership).set({ setupSkippedSteps: JSON.stringify([...skipped]) })
        .where(and(eq(membership.communityId, communityId), eq(membership.id, member.id))).run();
      const setup = this.readCommunity(tx, accountId, communityId);
      if (sequence || setup.complete || !settled(setup.steps)) return setup;
      // Skipping the last open step also finishes a setup an admin asked the member to repeat.
      this.finishCommunity(tx, communityId, member.id);
      return this.readCommunity(tx, accountId, communityId);
    }, { behavior: "immediate" });
  }

  completeCommunity(accountId: string, communityId: string, sequence?: CommunitySetup["sequence"]): CommunitySetup {
    return this.db.transaction((tx) => {
      const { membership: member } = this.memberships.require(accountId, communityId);
      this.checkSequence(tx, communityId, member.id, sequence, true);
      this.finishCommunity(tx, communityId, member.id);
      return this.readCommunity(tx, accountId, communityId);
    }, { behavior: "immediate" });
  }

  private accountRow(tx: Transaction, accountId: string) {
    const row = tx.select({ completedAt: user.accountSetupCompletedAt, skipped: user.accountSetupSkippedSteps }).from(user).where(eq(user.id, accountId)).get();
    return row ?? { completedAt: null, skipped: null };
  }

  private readAccount(tx: Transaction, account: DeviceAccount): AccountSetup {
    const row = this.accountRow(tx, account.id);
    const skipped = skippedSteps(row.skipped);
    const steps: AccountSetup["steps"] = [];
    const add = (id: AccountSetupStep, done: boolean) => steps.push({ id, status: done ? "done" : skipped.has(id) ? "skipped" : "open" });
    add("usual-times", hasUsualTimes(tx, account.id));
    if (this.devices.availability() === "available") add("notifications", this.devices.sessionReachable(tx, account));
    add("recovery", (findActivePlatformAccount(tx, account.id)?.email ?? null) !== null || hasPasskey(tx, account.id));
    const complete = row.completedAt !== null || settled(steps);
    // Completion is kept once reached, so a step that later becomes undone does not reopen setup.
    if (complete && row.completedAt === null) this.finishAccount(tx, account.id);
    return { complete, steps };
  }

  private readCommunity(tx: Transaction, accountId: string, communityId: string): CommunitySetup {
    const { membership: member, community: current } = this.memberships.require(accountId, communityId);
    const skipped = skippedSteps(member.setupSkippedSteps);
    const steps: CommunitySetup["steps"] = [];
    const add = (id: CommunitySetupStep, done: boolean) => steps.push({ id, status: done ? "done" : skipped.has(id) ? "skipped" : "open" });
    // Joining already asks for a display name, so the photo is what is left of the basics.
    add("profile-basics", tx.select({ id: memberPhoto.membershipId }).from(memberPhoto).where(and(
      eq(memberPhoto.communityId, communityId), eq(memberPhoto.membershipId, member.id),
    )).get() !== undefined);
    const fields = profileFieldsSetUp(tx, communityId, member.id);
    if (fields !== null) add("profile-fields", fields);
    if (!hasUsualTimes(tx, accountId)) add("usual-times", false);
    add("notifications", this.notifications.configured(tx, current, member.id));
    const repeatId = this.repeatId(tx, communityId, member.id);
    const repeat = repeatId !== null;
    // A request to repeat setup stays open until the member finishes or dismisses it, whatever they had already done.
    const complete = !repeat && (member.setupCompletedAt !== null || settled(steps));
    // Completion is kept once reached, so a field that becomes required later does not reopen setup.
    if (complete && member.setupCompletedAt === null) this.finishCommunity(tx, communityId, member.id);
    return { complete, repeat, steps, sequence: { membershipId: member.id, repeatId } };
  }

  private repeatId(tx: Transaction, communityId: string, membershipId: string) {
    return tx.select({ id: memberReminder.id }).from(memberReminder).where(this.pendingRepeat(communityId, membershipId)).get()?.id ?? null;
  }

  private checkSequence(tx: Transaction, communityId: string, membershipId: string, sequence: CommunitySetup["sequence"], finishing = false) {
    if (!sequence) return;
    const repeatId = this.repeatId(tx, communityId, membershipId);
    if (sequence.membershipId !== membershipId || (sequence.repeatId !== repeatId && !(finishing && repeatId === null))) {
      throw new ConflictException("Setup has changed. Open setup again to continue.");
    }
  }

  private finishAccount(tx: Transaction, accountId: string) {
    tx.update(user).set({ accountSetupCompletedAt: new Date() }).where(and(eq(user.id, accountId), isNull(user.accountSetupCompletedAt))).run();
  }

  private finishCommunity(tx: Transaction, communityId: string, membershipId: string) {
    tx.update(membership).set({ setupCompletedAt: new Date() }).where(and(
      eq(membership.communityId, communityId), eq(membership.id, membershipId), isNull(membership.setupCompletedAt),
    )).run();
    tx.update(memberReminder).set({ pending: false }).where(this.pendingRepeat(communityId, membershipId)).run();
  }

  private pendingRepeat(communityId: string, membershipId: string) {
    return and(
      eq(memberReminder.communityId, communityId), eq(memberReminder.membershipId, membershipId),
      eq(memberReminder.kind, "setup"), eq(memberReminder.pending, true),
    );
  }
}
