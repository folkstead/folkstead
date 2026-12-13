import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { memberDirectorySchema } from "#members/contracts";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

// The owner's switch itself is tested in libs/communities/api; this checks, with the whole app, what turning the directory off reaches.
let app: TestApp;
let owner = "";
let member = "";
let communityId = "";
let memberMembershipId = "";

beforeAll(async () => {
  app = await openTestApp();
  for (const email of ["ds-owner@example.test", "ds-member@example.test"]) await app.register(email);
  owner = await app.signIn("ds-owner@example.test");
  member = await app.signIn("ds-member@example.test");
  const created = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name: "Directory switch", purpose: "Make plans", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  communityId = communitySchema.parse(await created.json()).id;
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, "ds-member@example.test")).get();
  if (!account) throw new Error("Missing fixture account");
  memberMembershipId = randomUUID();
  app.db.insert(membership).values({ id: memberMembershipId, communityId, accountId: account.id, displayName: "Maya", role: "member", createdAt: new Date() }).run();
});

afterAll(async () => app?.close());

const get = (path: string, cookie: string) => app.request("/api/communities/" + communityId + path, { cookie });
const setDirectory = async (mode: "on" | "off", expectedMode: "on" | "off") => {
  const response = await app.request("/api/communities/" + communityId + "/features/members-directory", { method: "PATCH", cookie: owner, json: { mode, expectedMode } });
  expect(response.status).toBe(200);
};

it("hides only the list while the directory is off, and restores it when it is on again", async () => {
  expect((await get("/members", member)).status).toBe(200);
  await setDirectory("off", "on");
  for (const cookie of [member, owner]) {
    const hidden = await get("/members", cookie);
    expect(hidden.status).toBe(404);
    expect(await hidden.json()).toHaveProperty("code", "COMMUNITY_NOT_FOUND");
  }
  const choices = memberDirectorySchema.parse(await (await get("/members/choices", member)).json());
  expect(choices.members.map(({ displayName }) => displayName)).toEqual(["Maya", "Organizer"]);
  expect((await get("/members/" + memberMembershipId + "/profile", owner)).status).toBe(200);
  expect((await get("/members/access", owner)).status).toBe(200);
  await setDirectory("on", "off");
  const restored = memberDirectorySchema.parse(await (await get("/members", member)).json());
  expect(restored).toEqual(choices);
});

it("keeps the choices list private to the community's members", async () => {
  await app.register("ds-outsider@example.test");
  const outsider = await app.signIn("ds-outsider@example.test");
  expect((await get("/members/choices", outsider)).status).toBe(404);
  expect((await get("/members/choices", "")).status).toBe(401);
});
