import { Body, ConflictException, Controller, Get, Inject, Injectable, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { and, eq } from "drizzle-orm";
import { saveDailyTipsSchema } from "#contracts/daily-tips";
import type { DailyTipSettings, SaveDailyTips } from "#contracts/daily-tips";
import {
  DATABASE, MembershipGuard, platformAccount, requireFeature, ScheduledPosts, SessionGuard, validation,
} from "#platform/api";
import type { Database } from "#platform/api";
import { recordDailyTip } from "./chat-notices.js";
import { dayMs, localDayEnd, scheduledCommunityDays } from "./local-chat-day.js";
import { chatDailyTipSettings, chatMessage } from "./schema.js";

type ReadDatabase = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Approved in docs/plans/help-and-community-pages.md#daily-tips.
const defaultTips = [
  "Belong to more than one community? Choose the name at the top to switch. Check it before you post.",
  "You can use a different photo in each community. Open **Profile** in the one you want to update.",
  "A **Yes** helps the organizer plan. Look for **Confirmed** before you count on the time.",
  "Plans changed? While replies are open, choose **Change** on the meetup and pick a new answer.",
  "A rough idea of your week helps organizers. In **Usual Times**, mark the parts of the day that work for you across your communities.",
  "Want someone to notice a group message? Type **@** and choose their name. Everyone in the conversation can still read it.",
  "Before you share a photo, check who’s in it and who can see the conversation.",
  "Prefer a quiet device? In **Notifications**, set **Chat Sounds** to **Off**.",
];

function settings(db: ReadDatabase, communityId: string): DailyTipSettings {
  return db.select({ tips: chatDailyTipSettings.tips, revision: chatDailyTipSettings.revision }).from(chatDailyTipSettings)
    .where(eq(chatDailyTipSettings.communityId, communityId)).get() ?? { tips: [], revision: 0 };
}

function activeTips(db: ReadDatabase, communityId: string) {
  const { tips } = settings(db, communityId);
  return tips.length ? tips : defaultTips;
}

function* tipDays(db: ReadDatabase, now: Date) {
  for (const local of scheduledCommunityDays(db, "daily-tip", now)) {
    const posted = db.select({ id: chatMessage.id }).from(chatMessage).where(and(
      eq(chatMessage.communityId, local.communityId), eq(chatMessage.dailyTipDay, local.day),
    )).get() !== undefined;
    yield { ...local, posted };
  }
}

@Injectable()
export class DailyTips {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(ScheduledPosts) scheduled: ScheduledPosts,
  ) {
    scheduled.register({
      name: "daily-tip",
      nextDueAt: (db) => this.nextDueAt(db, new Date()),
      publishDue: (tx, now) => this.publishDue(tx, now),
    });
  }

  list(accountId: string, communityId: string) {
    requireFeature(this.memberships.require(accountId, communityId).community, "daily-tip");
    return { tips: activeTips(this.db, communityId) };
  }

  settings(accountId: string, communityId: string) {
    this.memberships.require(accountId, communityId, "owner");
    return settings(this.db, communityId);
  }

  save(accountId: string, communityId: string, { tips, expectedRevision }: SaveDailyTips) {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "owner");
      const current = settings(tx, communityId);
      if (tips.length === current.tips.length && tips.every((tip, index) => tip === current.tips[index])) return current;
      if (current.revision !== expectedRevision) throw new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });
      const next = { tips, revision: current.revision + 1 };
      tx.insert(chatDailyTipSettings).values({ communityId, ...next })
        .onConflictDoUpdate({ target: chatDailyTipSettings.communityId, set: next }).run();
      return next;
    }, { behavior: "immediate" });
  }

  private nextDueAt(db: ReadDatabase, now: Date) {
    let next: Date | undefined;
    for (const { day, formatter, posted } of tipDays(db, now)) {
      if (!posted) return now;
      const at = localDayEnd(formatter, day, now);
      if (!next || at < next) next = at;
    }
    return next;
  }

  private *publishDue(tx: Transaction, now: Date) {
    for (const { communityId, ownerId, day, posted } of tipDays(tx, now)) {
      if (posted) continue;
      const tips = activeTips(tx, communityId);
      const ordinal = Math.floor(Date.parse(day + "T00:00:00Z") / dayMs);
      const text = tips[((ordinal % tips.length) + tips.length) % tips.length];
      if (text === undefined) throw new Error("Expected text for the daily tip.");
      recordDailyTip(tx, communityId, ownerId, day, text, now);
      yield communityId;
    }
  }
}

@Controller("api/communities/:id/chat/daily-tips")
@UseGuards(SessionGuard)
export class DailyTipsController {
  constructor(@Inject(DailyTips) private readonly tips: DailyTips) {}

  @Get()
  list(@Req() request: Request, @Param("id") id: string) {
    return this.tips.list(platformAccount(request).id, id);
  }

  @Get("settings")
  settings(@Req() request: Request, @Param("id") id: string) {
    return this.tips.settings(platformAccount(request).id, id);
  }

  @Put("settings")
  save(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.tips.save(platformAccount(request).id, id, validation(saveDailyTipsSchema, body));
  }
}
