import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { memberDirectorySchema } from "#members/contracts";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import { directBlock, directConversation } from "#direct-messages/api";
import { accountUsualTimes, availableToCall } from "#usual-times/api";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import { eq } from "drizzle-orm";
import { communitySchema } from "../../../../libs/contracts/src/community.js";

// Blocks live in Direct Messages, so Members and Profile Dates cannot set one up; this runs on the whole app.
let app: TestApp;
afterEach(() => vi.useRealTimers());
beforeAll(async () => { app = await openTestApp(); });
afterAll(async () => app?.close());

it("hides the badge from both members of a block in the directory and on profiles, not from a third member", async () => {
  const names = ["owner", "ann", "ben", "cat"];
  for (const name of names) await app.register("atcb-" + name + "@example.test");
  const cookies = new Map<string, string>();
  for (const name of names) cookies.set(name, await app.signIn("atcb-" + name + "@example.test"));
  const created = await app.request("/api/communities", {
    cookie: cookies.get("owner") ?? "", headers: { "idempotency-key": randomUUID() },
    json: { name: "Badge blocks", purpose: "Make plans", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  const communityId = communitySchema.parse(await created.json()).id;
  const ids = new Map<string, string>();
  for (const name of ["ann", "ben", "cat"]) {
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, "atcb-" + name + "@example.test")).get();
    const membershipId = randomUUID();
    app.db.insert(membership).values({ id: membershipId, communityId, accountId: account?.id ?? "", displayName: name, role: "member", createdAt: new Date() }).run();
    ids.set(name, membershipId);
    app.db.insert(accountUsualTimes).values({ accountId: account?.id ?? "", slots: JSON.stringify([{ day: "mon", part: "afternoon" }]), timeZone: "UTC", checkedAt: new Date() }).run();
    app.db.insert(availableToCall).values({ communityId, membershipId, createdAt: new Date() }).run();
  }
  const id = (name: string) => ids.get(name) ?? "";
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-14T13:00:00Z") });

  const listed = async (viewer: string, subject: string) => {
    const response = await app.request("/api/communities/" + communityId + "/members", { cookie: cookies.get(viewer) ?? "" });
    return memberDirectorySchema.parse(await response.json()).members.find(({ membershipId }) => membershipId === id(subject))?.availableToCall;
  };
  const onProfile = async (viewer: string, subject: string) => {
    const response = await app.request("/api/communities/" + communityId + "/members/" + id(subject) + "/profile", { cookie: cookies.get(viewer) ?? "" });
    return sharedMemberProfileSchema.parse(await response.json()).availableToCall;
  };
  expect([await listed("ann", "ben"), await onProfile("ann", "ben")]).toEqual([true, true]);

  const [low, high] = id("ann") < id("ben") ? [id("ann"), id("ben")] : [id("ben"), id("ann")];
  const conversationId = randomUUID();
  app.db.insert(directConversation).values({
    id: conversationId, communityId, lowMemberId: low, highMemberId: high, createdById: low, createOperationKey: conversationId, createFingerprint: conversationId,
    createdAt: new Date(), lastActivityAt: new Date(),
  }).run();
  app.db.insert(directBlock).values({ communityId, conversationId, blockerId: id("ben"), createdAt: new Date() }).run();

  expect([await listed("ann", "ben"), await onProfile("ann", "ben")]).toEqual([false, false]);
  expect([await listed("ben", "ann"), await onProfile("ben", "ann")]).toEqual([false, false]);
  expect([await listed("ann", "ann"), await onProfile("ben", "ben")]).toEqual([true, true]);
  expect([await listed("cat", "ann"), await onProfile("cat", "ben")]).toEqual([true, true]);
});
