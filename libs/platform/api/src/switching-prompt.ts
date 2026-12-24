import { and, eq } from "drizzle-orm";
import type { Database } from "./database.js";
import { membership, switchingPrompt } from "./schema.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Call after activating a membership, inside the same write transaction. */
export function recordSwitchingPrompt(tx: Transaction, accountId: string, membershipId: string) {
  const active = tx.select({ id: membership.id }).from(membership).where(and(
    eq(membership.accountId, accountId), eq(membership.status, "active"),
  )).limit(3).all();
  if (active.length !== 2) return;
  tx.insert(switchingPrompt).values({ accountId, membershipId }).onConflictDoNothing().run();
}

export function clearSwitchingPrompt(tx: Transaction, accountId: string, membershipId: string) {
  return tx.update(switchingPrompt).set({ membershipId: null }).where(and(
    eq(switchingPrompt.accountId, accountId), eq(switchingPrompt.membershipId, membershipId),
  )).run().changes === 1;
}

export function hasSwitchingPrompt(db: Database, accountId: string, membershipId: string) {
  return db.select({ accountId: switchingPrompt.accountId }).from(switchingPrompt).where(and(
    eq(switchingPrompt.accountId, accountId), eq(switchingPrompt.membershipId, membershipId),
  )).get() !== undefined;
}
