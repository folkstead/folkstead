import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import * as schema from "../db/schema.js";
import type { DemoCommunity } from "./demo-communities.js";
import { demoTimeZone } from "./demo-content.js";
import type { Transaction } from "./demo-content.js";

/**
 * Seeds one example community and its memberships: the first member owns it, and a suspended member is added last.
 * Returns the community's id and display name to membership for the members who can take part.
 */
export function seedCommunity(tx: Transaction, example: DemoCommunity, accounts: ReadonlyMap<string, string>, joinedAt: Date) {
  const id = randomUUID();
  const preferred = example.community.slug;
  const slug = tx.select().from(schema.community).where(eq(schema.community.slug, preferred)).get() ? preferred + "-" + id : preferred;
  tx.insert(schema.community).values({ ...example.community, id, slug, timeZone: demoTimeZone, createdAt: joinedAt }).run();
  // Display name to membership, for the members who can take part. A suspended member is added after them.
  const members = new Map<string, string>();
  function join(name: string, role: "owner" | "member", access: Pick<typeof schema.membership.$inferInsert, "status" | "accessVersion"> = {}) {
    const accountId = accounts.get(name);
    if (!accountId) throw new Error("Unknown demo person " + name);
    const membershipId = randomUUID();
    tx.insert(schema.membership).values({ id: membershipId, communityId: id, accountId, displayName: name, role, createdAt: joinedAt, ...access }).run();
    if (!access.status) members.set(name, membershipId);
  }
  example.members.forEach((name, index) => join(name, index === 0 ? "owner" : "member"));
  if (example.suspended) join(example.suspended, "member", { status: "suspended", accessVersion: 1 });
  return { id, members };
}
