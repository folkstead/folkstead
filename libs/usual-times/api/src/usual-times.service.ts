import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { saveUsualTimesSchema, usualDays, usualParts, usualTimeSlotsSchema } from "#usual-times/contracts";
import type { SelfUsualTimes, UsualTimeSlot } from "#usual-times/contracts";
import { DATABASE, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { accountUsualTimes } from "./schema.js";

/** How long saved times stay unquestioned before a member is asked to confirm them. */
export const usualTimesReminderIntervalMs = 7 * 24 * 60 * 60 * 1000;

function canonical(slots: UsualTimeSlot[]) {
  const rank = ({ day, part }: UsualTimeSlot) => usualDays.indexOf(day) * usualParts.length + usualParts.indexOf(part);
  return [...slots].sort((a, b) => rank(a) - rank(b));
}

/** Usual times belong to the platform account and are visible only to it; every query is keyed by the caller's account. */
@Injectable()
export class UsualTimesService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  read(accountId: string): SelfUsualTimes {
    const row = this.db.select().from(accountUsualTimes).where(eq(accountUsualTimes.accountId, accountId)).get();
    if (!row) return { slots: [], reminder: "setup" };
    const slots = usualTimeSlotsSchema.parse(JSON.parse(row.slots));
    const stale = Date.now() - row.checkedAt.getTime() > usualTimesReminderIntervalMs;
    return { slots, reminder: slots.length > 0 && stale ? "confirm" : null };
  }

  save(accountId: string, body: unknown): SelfUsualTimes {
    const input = validation(saveUsualTimesSchema, body);
    const slots = canonical(input.slots);
    // A save without a zone keeps the stored one.
    const values = { slots: JSON.stringify(slots), checkedAt: new Date(), ...(input.timeZone === undefined ? {} : { timeZone: input.timeZone }) };
    this.db.insert(accountUsualTimes).values({ accountId, ...values })
      .onConflictDoUpdate({ target: accountUsualTimes.accountId, set: values }).run();
    return { slots, reminder: null };
  }

  confirm(accountId: string) {
    this.db.update(accountUsualTimes).set({ checkedAt: new Date() }).where(eq(accountUsualTimes.accountId, accountId)).run();
  }

  dismiss(accountId: string) {
    this.db.insert(accountUsualTimes).values({ accountId, slots: "[]", checkedAt: new Date() }).onConflictDoNothing().run();
  }
}
