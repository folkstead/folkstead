import { currentTermsVersion } from "#contracts/legal";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { invitation } from "#invitations/api";
import { directMemberLinkSchema, invitationPreviewSchema, invitationsSchema } from "#invitations/contracts";
import { placeholderEmail } from "#platform/api";
import { community, membership, passkey, user } from "#platform/api/schema";
import { addMember, createCommunity, createPerson, setStatus } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: Person;
let admin: Person;
let visitor: Person;
let communityId: string;

beforeEach(async () => {
  app = await openTestApp();
  [owner, admin, visitor] = [
    await createPerson(app, "owner@example.test"), await createPerson(app, "admin@example.test"), await createPerson(app, "visitor@example.test"),
  ];
  communityId = await createCommunity(app, owner, "First Garden");
  const adminId = addMember(app, communityId, admin, "Garden Admin");
  app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, adminId)).run();
  allowEmailFree(true);
});

afterEach(async () => app?.close());

const optional = "no-email-required";
const required = "verified-email-required";

function allowEmailFree(allowed: boolean) {
  app.communities().updateEmailPolicy(owner.accountId, communityId, allowed ? optional : required, allowed ? required : optional);
}

function add(person: Person, displayName: string, operationId: string = randomUUID(), id = communityId) {
  return app.request(`/api/communities/${id}/invitations/direct-member`, { cookie: person.cookie, json: { operationId, displayName } });
}

async function created(displayName: string, person = admin) {
  const response = await add(person, displayName);
  expect(response.status).toBe(201);
  const link = directMemberLinkSchema.parse(await response.json());
  if (!link.url) throw new Error("Expected a URL from the initial creation");
  return { ...link, path: "/api" + new URL(link.url).pathname };
}

const acceptance = (displayName: string) => ({ displayName, guidelines: "Be kind", guidelinesAccepted: true });
const accept = (path: string, person: Person, displayName: string) => app.request(path + "/accept", { cookie: person.cookie, json: acceptance(displayName) });
const registration = (username: string, displayName: string) => ({
  username, password: "long-test-password", enrollmentKey: randomBytes(32).toString("base64url"), ageConfirmed: true, termsVersion: currentTermsVersion, acceptance: acceptance(displayName),
});
const enroll = (path: string, input: ReturnType<typeof registration>) => app.request(path + "/enrollment", { json: input });
const invitations = async (person: Person) => invitationsSchema.parse(
  await (await app.request(`/api/communities/${communityId}/invitations`, { cookie: person.cookie })).json(),
);

it("lets only the owner and admins with the permission add someone directly", async () => {
  const permission = (allowed: boolean) => app.request(`/api/communities/${communityId}/settings/admin-permissions`, {
    method: "PATCH", cookie: owner.cookie, json: { permission: "addMembers", allowed, expectedAllowed: !allowed },
  });
  expect((await add(visitor, "Willow")).status).toBe(404);
  addMember(app, communityId, visitor, "Regular Member");
  expect((await add(visitor, "Willow")).status).toBe(404);
  expect((await add(admin, "Willow")).status).toBe(201);

  expect((await permission(false)).status).toBe(200);
  expect((await add(admin, "Bramble")).status).toBe(404);
  expect((await add(owner, "Bramble")).status).toBe(201);
  // The rest of invitation administration does not depend on this permission.
  const [latest] = await invitations(admin);
  if (!latest) throw new Error("Expected the owner's link");
  expect((await app.request(`/api/communities/${communityId}/invitations/${latest.id}`, { method: "DELETE", cookie: admin.cookie })).status).toBe(204);
  expect((await permission(true)).status).toBe(200);
  expect((await add(admin, "Clover")).status).toBe(201);

  for (const adminPermissions of ["not json", '{"addMembers":"yes"}']) {
    app.db.update(community).set({ adminPermissions }).where(eq(community.id, communityId)).run();
    expect((await add(admin, "Fern")).status).toBe(404);
  }
  app.db.update(community).set({ adminPermissions: '{"settings":false}' }).where(eq(community.id, communityId)).run();
  expect((await add(admin, "Fern")).status).toBe(201);

  const otherId = await createCommunity(app, owner, "Second Garden");
  expect((await add(admin, "Fern", randomUUID(), otherId)).status).toBe(404);
});

it("stores a labelled 7-day link once and only hints at a name that is taken", async () => {
  for (const name of [" ", "a".repeat(61)]) expect((await add(admin, name)).status).toBe(400);
  const operationId = randomUUID();
  const first = directMemberLinkSchema.parse(await (await add(admin, "  Willow ", operationId)).json());
  expect(first).toMatchObject({ nameTaken: false, invitation: { email: null, recipientLabel: "Willow", status: "pending" } });
  const token = new URL(first.url ?? "").pathname.split("/").at(-1) ?? "";
  const stored = app.db.select().from(invitation).where(eq(invitation.id, first.invitation.id)).get();
  expect(stored).toMatchObject({ proposedDisplayName: "Willow", tokenHash: createHash("sha256").update(token).digest("hex") });
  expect(JSON.stringify(stored)).not.toContain(token);
  expect(stored && stored.expiresAt.getTime() - stored.createdAt.getTime()).toBe(7 * 24 * 60 * 60 * 1_000);

  // A retry finds the same invitation but cannot show its link again.
  expect(await (await add(admin, "Willow", operationId)).json()).toEqual({ invitation: first.invitation, nameTaken: false });
  expect((await add(admin, "Bramble", operationId)).status).toBe(409);
  const unbound = (key: string) => app.request(`/api/communities/${communityId}/invitations/generate-unbound`, {
    cookie: admin.cookie, json: { operationId: key, recipientLabel: "Willow" },
  });
  expect((await unbound(operationId)).status).toBe(409);
  const unboundKey = randomUUID();
  expect((await unbound(unboundKey)).status).toBe(201);
  expect((await add(admin, "Willow", unboundKey)).status).toBe(409);
  expect(await invitations(owner)).toHaveLength(2);

  const holder = addMember(app, communityId, visitor, "Aspen");
  expect((await created("ASPEN")).nameTaken).toBe(true);
  setStatus(app, holder, "suspended");
  expect((await created("Aspen")).nameTaken).toBe(false);
});

it("suggests the name, enforces uniqueness when joining and lets the person edit it, once", async () => {
  const holder = addMember(app, communityId, visitor, "Aspen");
  const link = await created("Aspen");
  expect(link.nameTaken).toBe(true);
  const shown = invitationPreviewSchema.parse(await (await app.request(link.path + "/enrollment")).json());
  expect(shown.proposedDisplayName).toBe("Aspen");

  const input = registration("garden-cat", "aspen");
  const clash = await enroll(link.path, input);
  expect(clash.status).toBe(400);
  expect(await clash.json()).toMatchObject({ fieldErrors: { displayName: [expect.stringContaining("already used")] } });
  expect((await invitations(admin))[0]?.status).toBe("pending");
  expect((await enroll(link.path, { ...input, acceptance: acceptance("Aspen Two") })).status).toBe(201);

  const members = app.db.select().from(membership).where(eq(membership.communityId, communityId)).all();
  expect(members.find(({ displayName }) => displayName === "Aspen Two")).toMatchObject({ role: "member", status: "active" });
  expect(members.find(({ id }) => id === holder)?.displayName).toBe("Aspen");
  expect((await app.request(link.path + "/enrollment")).status).toBe(404);
  expect((await enroll(link.path, registration("garden-owl", "Bramble"))).status).toBe(404);
  expect((await invitations(admin))[0]).toMatchObject({ status: "accepted", recipientLabel: "Aspen" });

  // Other links never carry a suggested name, even when they have a private label.
  const unbound = app.invitations().generateUnbound(owner.accountId, communityId, { operationId: randomUUID(), recipientLabel: "Private label" });
  const other = await (await app.request("/api" + new URL(unbound.url ?? "").pathname + "/enrollment")).text();
  expect(other).not.toMatch(/proposedDisplayName|Private label/);
});

it("stops working when the link expires or is revoked", async () => {
  const unavailable = async (path: string) => {
    expect((await app.request(path + "/enrollment")).status).toBe(404);
    expect((await enroll(path, registration("garden-cat", "Willow"))).status).toBe(404);
    expect((await app.request(path, { cookie: visitor.cookie })).status).toBe(404);
    expect((await accept(path, visitor, "Willow")).status).toBe(404);
  };
  const expired = await created("Willow");
  app.db.update(invitation).set({ expiresAt: new Date(0) }).where(eq(invitation.id, expired.invitation.id)).run();
  await unavailable(expired.path);
  const revoked = await created("Willow");
  expect((await app.request(`/api/communities/${communityId}/invitations/${revoked.invitation.id}`, { method: "DELETE", cookie: admin.cookie })).status).toBe(204);
  await unavailable(revoked.path);
});

it("refuses creation and redemption while the community requires a verified email", async () => {
  const link = await created("Willow");
  allowEmailFree(false);
  for (const person of [admin, owner]) {
    const refused = await add(person, "Bramble");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "UNBOUND_INVITATIONS_DISABLED" });
  }
  expect((await app.request(link.path + "/enrollment")).status).toBe(404);
  expect((await enroll(link.path, registration("garden-cat", "Willow"))).status).toBe(404);
  // A verified account is refused too, so the link is never a way around the owner's choice.
  expect((await app.request(link.path, { cookie: visitor.cookie })).status).toBe(404);
  expect((await accept(link.path, visitor, "Willow")).status).toBe(404);
  allowEmailFree(true);
  expect((await accept(link.path, visitor, "Willow")).status).toBe(201);
});

it("admits a member of another community without revealing that membership", async () => {
  const otherId = await createCommunity(app, owner, "Hidden Orchard");
  addMember(app, otherId, visitor, "Orchard Name");
  const revealing = /Hidden Orchard|Orchard Name|visitor@example\.test|placeholder\.invalid/;
  const link = await created("Willow");
  const preview = await app.request(link.path, { cookie: visitor.cookie });
  expect(preview.status).toBe(200);
  const shown = await preview.text();
  expect(invitationPreviewSchema.parse(JSON.parse(shown)).proposedDisplayName).toBe("Willow");
  expect(shown).not.toMatch(revealing);

  // An email-free account needs its own recovery method before it joins a second community.
  app.db.update(user).set({ email: placeholderEmail(visitor.accountId), emailVerified: false, emailFree: true })
    .where(eq(user.id, visitor.accountId)).run();
  const blocked = await accept(link.path, visitor, "Willow");
  expect(blocked.status).toBe(409);
  expect(await blocked.json()).toEqual({ code: "RECOVERY_METHOD_REQUIRED" });
  expect((await invitations(admin))[0]?.status).toBe("pending");
  app.db.insert(passkey).values({
    id: "visitor-key", userId: visitor.accountId, publicKey: "synthetic", credentialID: "visitor-key", counter: 0, deviceType: "singleDevice", backedUp: false,
  }).run();
  const joined = await accept(link.path, visitor, "Willow");
  expect(joined.status).toBe(201);
  expect(await joined.text()).not.toMatch(revealing);

  for (const [path, json] of [["/invitations"], ["/members"], ["/members/access"], ["/admin/activity/search", {}]] as const) {
    const response = await app.request(`/api/communities/${communityId}${path}`, { cookie: admin.cookie, ...(json ? { json } : {}) });
    expect(response.status, path).toBe(200);
    expect(await response.text(), path).not.toMatch(revealing);
  }
});
