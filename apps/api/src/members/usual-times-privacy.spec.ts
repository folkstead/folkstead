import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import { availableToCall } from "#usual-times/api";
import { setSwitches } from "../testing/community-world.js";
import type { TestApp } from "../testing/test-app.js";

// Usual Times is tested in libs/usual-times/api; this checks, with the whole app, that Members never shows them.
let app: TestApp;

beforeAll(async () => { app = await openTestApp(); });
afterEach(() => vi.useRealTimers());
afterAll(async () => app?.close());

it("does not expose usual times through profile or directory responses", async () => {
  for (const email of ["utp-owner@example.test", "utp-alice@example.test"]) await app.register(email);
  const owner = await app.signIn("utp-owner@example.test");
  const alice = await app.signIn("utp-alice@example.test");
  const created = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name: "Usual times privacy", purpose: "Make plans", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(created.status).toBe(201);
  const communityId = communitySchema.parse(await created.json()).id;
  setSwitches(app, communityId, { "available-to-call": "on" });
  const aliceAccount = app.db.select({ id: user.id }).from(user).where(eq(user.email, "utp-alice@example.test")).get();
  if (!aliceAccount) throw new Error("Missing fixture account");
  const aliceMembershipId = randomUUID();
  app.db.insert(membership).values({ id: aliceMembershipId, communityId, accountId: aliceAccount.id, displayName: "Alice", role: "member", createdAt: new Date() }).run();

  // Alice shows the Available to Call badge, and it is showing: Monday afternoon in her zone.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-14T13:00:00Z") });
  const slots = [{ day: "mon", part: "morning" }, { day: "mon", part: "afternoon" }, { day: "sun", part: "evening" }];
  expect((await app.request("/api/account/usual-times", { method: "PUT", json: { slots, timeZone: "Europe/London" }, cookie: alice })).status).toBe(200);
  app.db.insert(availableToCall).values({ communityId, membershipId: aliceMembershipId, createdAt: new Date() }).run();
  const profile = await app.request("/api/communities/" + communityId + "/members/" + aliceMembershipId + "/profile", { cookie: owner });
  expect(profile.status).toBe(200);
  const directory = await app.request("/api/communities/" + communityId + "/members", { cookie: owner });
  expect(directory.status).toBe(200);
  for (const response of [profile, directory]) {
    const body = JSON.stringify(await response.json());
    // The badge is only its feature id and label, which name none of these.
    expect(body).toContain('"badges":[{"feature":"available-to-call","label":"Available to call"}]');
    expect(body).not.toMatch(/usual|slots|morning|afternoon|evening|zone|london|reminder/i);
  }
});
