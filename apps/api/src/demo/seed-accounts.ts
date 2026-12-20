import { currentTermsVersion } from "#contracts/legal";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { demoPersonas } from "../../../../libs/contracts/src/demo.js";
import * as schema from "../db/schema.js";
import { demoUsualTimes, people } from "./demo-communities.js";
import { demoTimeZone } from "./demo-content.js";
import * as platformSchema from "#platform/api/schema";
import type { Transaction } from "./demo-content.js";

/**
 * Seeds a platform user for every demo person, with their usual times, and a credential and sign-in marker for each
 * persona. Returns display name to platform user. Every person keeps the same name in each community they join.
 */
export function seedAccounts(tx: Transaction, now: Date, passwordHash: string) {
  const accounts = new Map<string, string>();
  for (const [index, name] of people.entries()) {
    const id = randomUUID();
    accounts.set(name, id);
    const persona = demoPersonas.find((candidate) => candidate.name === name);
    const preferredEmail = persona ? persona.key + "@demo.example.test" : undefined;
    // Only personas can sign in. The rest are verified, credential-free directory members.
    const email = preferredEmail && !tx.select().from(platformSchema.user).where(eq(platformSchema.user.email, preferredEmail)).get()
      ? preferredEmail : (persona ? persona.key : "neighbor") + "+" + id + "@demo.example.test";
    tx.insert(platformSchema.user).values({ id, name, email, termsVersion: currentTermsVersion, termsAcceptedAt: now, emailVerified: true, accountSetupCompletedAt: now, createdAt: now, updatedAt: now }).run();
    const usualTimes = demoUsualTimes(index);
    if (usualTimes) tx.insert(schema.accountUsualTimes).values({ accountId: id, slots: JSON.stringify(usualTimes), timeZone: demoTimeZone, checkedAt: now }).run();
    if (!persona) continue;
    tx.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: passwordHash, createdAt: now, updatedAt: now }).run();
    tx.insert(schema.verification).values({ id: randomUUID(), identifier: "demo:" + persona.key, value: id, expiresAt: new Date("2099-01-01"), createdAt: now, updatedAt: now }).run();
  }
  return accounts;
}
