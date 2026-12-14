import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { invitation } from "#invitations/api";
import { invitationsSchema } from "#invitations/contracts";
import { placeholderEmail } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: Person;
let admin: Person;
let recruit: Person;
let communityId: string;

beforeEach(async () => {
  app = await openTestApp();
  owner = await createPerson(app, "owner@example.test");
  admin = await createPerson(app, "admin@example.test");
  recruit = await createPerson(app, "recruit@example.test");
  communityId = await createCommunity(app, owner, "First Garden");
  app.communities().updateEmailPolicy(owner.accountId, communityId, "no-email-required", "verified-email-required");
});

afterEach(async () => app?.close());

const invitationsPath = (id: string) => `/api/communities/${id}/invitations`;

function recipientPath(url: string | undefined) {
  if (!url) throw new Error("Expected a URL from the initial creation");
  return "/api" + new URL(url).pathname;
}

it("keeps the retry record community-private and requires an intentional replacement after a lost link", async () => {
  const secondId = await createCommunity(app, owner, "Second Garden");
  app.communities().updateEmailPolicy(owner.accountId, secondId, "no-email-required", "verified-email-required");
  const adminMembership = addMember(app, communityId, admin, "Garden Admin");
  addMember(app, secondId, admin, "Second Garden Member");
  const list = (person: Person, id = communityId) => app.request(invitationsPath(id), { cookie: person.cookie });
  const revoke = (person: Person, id: string, invitationId: string) => app.request(invitationsPath(id) + "/" + invitationId, {
    cookie: person.cookie, method: "DELETE",
  });
  const label = "Neighborhood contact";
  const input = { operationId: randomUUID(), recipientLabel: " " + label + " " };
  const generateAsAdmin = () => app.invitations().generateUnbound(admin.accountId, communityId, input);
  const before = app.inbox.messages.length;

  expect(generateAsAdmin).toThrow(expect.objectContaining({ status: 404 }));
  const appointment = await app.request(`/api/communities/${communityId}/members/${adminMembership}/role`, {
    method: "PATCH", cookie: owner.cookie, json: { role: "admin", expectedAccessVersion: 0 },
  });
  expect(appointment.status).toBe(200);
  const created = generateAsAdmin();
  const path = recipientPath(created.url);
  const stored = app.db.select().from(invitation).where(eq(invitation.id, created.invitation.id)).get();
  const token = path.slice("/api/invitations/".length);
  expect(stored).toMatchObject({
    tokenHash: createHash("sha256").update(token).digest("hex"), email: null, operationId: input.operationId,
  });
  expect(JSON.stringify(stored)).not.toContain(token);
  expect(app.inbox.messages).toHaveLength(before);

  await app.restart();
  expect(generateAsAdmin()).toEqual({ invitation: created.invitation });
  expect(invitationsSchema.parse(await (await list(owner)).json())).toEqual([created.invitation]);
  const adminList = await list(admin);
  expect(adminList.status).toBe(200);
  expect(await adminList.json()).toEqual([expect.objectContaining({ recipientLabel: label, email: null })]);
  expect(() => app.invitations().generateUnbound(admin.accountId, communityId, { ...input, recipientLabel: "Different label" }))
    .toThrow(expect.objectContaining({ response: { code: "CREATE_OPERATION_CONFLICT" } }));
  expect((await list(recruit)).status).toBe(404);
  expect((await list(admin, secondId)).status).toBe(404);
  expect((await app.request(invitationsPath(communityId) + "/generate", { cookie: owner.cookie, json: input })).status).toBe(400);

  const second = app.invitations().generateUnbound(owner.accountId, secondId, { operationId: input.operationId });
  expect(second.invitation).toMatchObject({ email: null, recipientLabel: null });
  expect(second.invitation.id).not.toBe(created.invitation.id);
  expect(invitationsSchema.parse(await (await list(owner, secondId)).json())).toEqual([second.invitation]);
  expect((await revoke(owner, secondId, created.invitation.id)).status).toBe(404);
  expect((await revoke(admin, communityId, created.invitation.id)).status).toBe(204);
  expect((await app.request(path, { cookie: recruit.cookie })).status).toBe(404);
  expect(generateAsAdmin()).toEqual({ invitation: { ...created.invitation, status: "revoked" } });

  const replacement = app.invitations().generateUnbound(admin.accountId, communityId, { ...input, operationId: randomUUID() });
  expect(replacement.url).not.toBe(created.url);
  const replacementPath = recipientPath(replacement.url);
  const shown = await app.request(replacementPath, { cookie: recruit.cookie });
  expect(shown.status).toBe(200);
  expect(await shown.text()).not.toContain(label);
  const joined = await app.request(replacementPath + "/accept", {
    cookie: recruit.cookie, json: { displayName: "New Gardener", guidelines: "Be kind", guidelinesAccepted: true },
  });
  expect(joined.status).toBe(201);
  expect(await joined.text()).not.toContain(label);
  expect((await list(recruit)).status).toBe(404);

  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, adminMembership)).run();
  expect(generateAsAdmin).toThrow(expect.objectContaining({ status: 404 }));
  expect((await list(admin)).status).toBe(404);
});

it("expires unbound links and allows only one eligible account to accept a replacement", async () => {
  const create = () => app.invitations().generateUnbound(owner.accountId, communityId, { operationId: randomUUID() });
  const expired = create();
  const stored = app.db.select().from(invitation).where(eq(invitation.id, expired.invitation.id)).get();
  expect(stored && stored.expiresAt.getTime() - stored.createdAt.getTime()).toBe(7 * 24 * 60 * 60 * 1_000);
  app.db.update(invitation).set({ expiresAt: new Date(0) }).where(eq(invitation.id, expired.invitation.id)).run();
  const preview = (path: string, person: Person) => app.request(path, { cookie: person.cookie });
  const accept = (path: string, person: Person, displayName: string) => app.request(path + "/accept", {
    cookie: person.cookie, json: { displayName, guidelines: "Be kind", guidelinesAccepted: true },
  });
  expect((await preview(recipientPath(expired.url), recruit)).status).toBe(404);
  expect((await accept(recipientPath(expired.url), recruit, "Expired Join")).status).toBe(404);

  const replacement = create();
  const path = recipientPath(replacement.url);
  app.db.update(user).set({ email: placeholderEmail(recruit.accountId), emailVerified: false, emailFree: true })
    .where(eq(user.id, recruit.accountId)).run();
  for (const person of [admin, recruit]) expect((await preview(path, person)).status).toBe(200);
  const results = await Promise.all([accept(path, admin, "Verified Gardener"), accept(path, recruit, "Email-free Gardener")]);
  expect(results.map(({ status }) => status).sort()).toEqual([201, 404]);
  const members = app.db.select().from(membership).where(eq(membership.communityId, communityId)).all();
  expect(members).toHaveLength(2);
  expect(members.map(({ accountId }) => accountId)).toContain(results[0]?.ok ? admin.accountId : recruit.accountId);
  expect((await preview(path, admin)).status).toBe(404);
});
