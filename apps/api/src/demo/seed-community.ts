import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { DemoCommunity } from "./demo-communities.js";
import { demoTimeZone } from "./demo-content.js";
import * as schema from "../db/schema.js";
import * as platformSchema from "#platform/api/schema";
import type { Transaction } from "./demo-content.js";

/**
 * Seeds one example community and its memberships: the first member owns it, and a suspended member is added last.
 * Returns the community's id and display name to membership for the members who can take part.
 */
export function seedCommunity(tx: Transaction, example: DemoCommunity, accounts: ReadonlyMap<string, string>, now: Date) {
  const joinedAt = new Date("2018-01-01T00:00:00.000Z");
  const id = randomUUID();
  const preferred = example.community.slug;
  const slug = tx.select().from(platformSchema.community).where(eq(platformSchema.community.slug, preferred)).get() ? preferred + "-" + id : preferred;
  // A community that shows the Available to call badge or celebrates a member has that feature on; a new community starts with both off.
  const featureSwitches = JSON.stringify({
    ...(example.availableToCall?.length ? { "available-to-call": "on" } : {}),
    ...(example.celebration ? { celebrations: "on" } : {}),
  });
  tx.insert(platformSchema.community).values({ ...example.community, id, slug, timeZone: demoTimeZone, featureSwitches, createdAt: joinedAt }).run();
  // Display name to membership, for the members who can take part. A suspended member is added after them.
  const members = new Map<string, string>();
  function join(name: string, role: "owner" | "member", access: Pick<typeof platformSchema.membership.$inferInsert, "status" | "accessVersion"> = {}) {
    const accountId = accounts.get(name);
    if (!accountId) throw new Error("Unknown demo person " + name);
    const membershipId = randomUUID();
    const index = example.members.indexOf(name);
    const createdAt = name === "Kamila P" && example.community.slug === "rummikub"
      ? new Date(now.getTime() - 840 * 3_600_000)
      : new Date(joinedAt.getTime() + (index <= 0 ? 0 : (index % 10) * 90) * 24 * 3_600_000);
    tx.insert(platformSchema.membership).values({
      id: membershipId, communityId: id, accountId, displayName: name, role, setupCompletedAt: now, createdAt, ...access,
      showMemberSince: !example.hideMemberSince?.includes(name),
    }).run();
    if (!access.status) members.set(name, membershipId);
  }
  example.members.forEach((name, index) => join(name, index === 0 ? "owner" : "member"));
  if (example.suspended) join(example.suspended, "member", { status: "suspended", accessVersion: 1 });
  for (const name of example.availableToCall ?? []) {
    const membershipId = members.get(name);
    if (!membershipId) throw new Error("Unknown demo member " + name);
    tx.insert(schema.availableToCall).values({ communityId: id, membershipId, createdAt: now }).run();
  }
  return { id, members };
}
