import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "#contracts/community";
import { CommunitiesModule } from "#communities/api";
import { generatedInvitationSchema, invitationPreviewSchema, invitationSchema, invitationsSchema } from "#invitations/contracts";
import { community as communityTable, membership, user } from "#platform/api/schema";
import { mailedLink, openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import type { MailService, Message } from "#platform/api";
import { InvitationsModule } from "./invitations.module.js";
import { invitation } from "./schema.js";

// Invitations with Communities, which creates the community and shows the one a member joins. The Cache-Control header and
// the app's origin check come from the app's middleware, so they are tested with the whole app in apps/api/src/invitations.

const ownerEmail = "owner@example.test";
const recipientEmail = "recipient@example.test";
const unrelatedEmail = "unrelated@example.test";
const messages: Message[] = [];
let mailUnavailable = false;
const mail: MailService = {
  send(message) {
    if (mailUnavailable) return Promise.reject(new Error("Local test transport unavailable"));
    messages.push(message);
    return Promise.resolve();
  },
  close() {},
};
let app: FeatureTestApp;
let owner: string;
let recipient: string;
let unrelated: string;

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => {
    const communities = CommunitiesModule.register(db, auth, join(tmpdir(), "folkstead-logos-" + randomUUID()));
    return [communities, InvitationsModule.register(db, auth, { origin: "http://127.0.0.1:5173" }, mail, communities)];
  });
  for (const email of [ownerEmail, recipientEmail, unrelatedEmail]) app.register(email);
  [owner, recipient, unrelated] = [app.signIn(ownerEmail), app.signIn(recipientEmail), app.signIn(unrelatedEmail)];
});

afterAll(async () => app?.close());

async function community(name: string, cookie = owner) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Shared conversation", guidelines: "Respect everyone.", theme: "grove", displayName: "Own name" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json());
}

const path = (communityId: string) => "/api/communities/" + communityId + "/invitations";
const issue = (communityId: string, email = recipientEmail, cookie = owner) => app.request(path(communityId), { cookie, json: { email } });
const generate = (communityId: string, email = recipientEmail, cookie = owner) => app.request(path(communityId) + "/generate", { cookie, json: { email } });
const revoke = (communityId: string, id: string, cookie = owner) => app.request(path(communityId) + "/" + id, { cookie, method: "DELETE" });
const retry = (communityId: string, id: string, cookie = owner) => app.request(path(communityId) + "/" + id + "/retry", { cookie, json: {} });
const preview = (token: string, cookie = recipient) => app.request("/api/invitations/" + token, { cookie });
const accept = (token: string, displayName = "Local profile", guidelinesAccepted = true, guidelines = "Respect everyone.") => app.request("/api/invitations/" + token + "/accept", {
  cookie: recipient, json: { displayName, guidelinesAccepted, guidelines },
});

it("rejects the inviter's own normalized address for both delivery choices", async () => {
  const created = await community("Self invitation");
  const before = messages.length;
  for (const request of [generate, issue]) {
    const response = await request(created.id, " " + ownerEmail.toUpperCase() + " ");
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVITATION_SELF_EMAIL" });
  }
  expect(await (await app.request(path(created.id), { cookie: owner })).json()).toEqual([]);
  expect(messages).toHaveLength(before);
});

it("generates a copyable invitation without sending mail and keeps the link out of history", async () => {
  const created = await community("Copyable invitation");
  const other = await community("Other invitation owner", unrelated);
  const before = messages.length;
  expect((await generate(created.id, recipientEmail, unrelated)).status).toBe(404);
  expect((await generate(created.id, "invalid address")).status).toBe(400);
  const response = await generate(created.id, recipientEmail.toUpperCase());
  expect(response.status).toBe(201);
  const body = generatedInvitationSchema.parse(await response.json());
  expect(body.invitation).toMatchObject({ email: recipientEmail, deliveryStatus: "not_requested", status: "pending" });
  const pathname = new URL(body.url).pathname;
  expect(pathname).toMatch(/^\/invitations\/[A-Za-z0-9_-]{43}$/);
  const token = pathname.slice("/invitations/".length);
  const stored = app.db.select().from(invitation).where(eq(invitation.id, body.invitation.id)).get();
  expect(stored?.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
  expect(JSON.stringify(stored)).not.toContain(token);
  expect((await preview(token, unrelated)).status).toBe(404);
  expect((await revoke(other.id, body.invitation.id, unrelated)).status).toBe(404);
  expect((await retry(created.id, body.invitation.id)).status).toBe(409);
  expect(messages).toHaveLength(before);
  const history: unknown = await (await app.request(path(created.id), { cookie: owner })).json();
  expect(history).toEqual([body.invitation]);
  expect((await preview(token)).status).toBe(200);
});

it("leaves one pending invitation when manual generation and email delivery compete", async () => {
  const created = await community("Competing invitation sends");
  const before = messages.length;
  const [manual, delivered] = await Promise.all([generate(created.id), issue(created.id)]);
  expect([manual.status, delivered.status].sort()).toEqual([201, 409]);
  const rows = invitationsSchema.parse(await (await app.request(path(created.id), { cookie: owner })).json());
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: "pending", deliveryStatus: manual.ok ? "not_requested" : "sent" });
  expect(messages).toHaveLength(before + (delivered.ok ? 1 : 0));
});

function lastToken(email = recipientEmail) {
  const message = messages.findLast((item) => item.to === email && item.subject === "Your Folkstead invitation");
  if (!message) throw new Error("Expected local invitation mail");
  expect(message.text).toMatch(/^[^\n]+invited[^\n]+\n\nhttps?:\/\/\S+\n?$/);
  const address = mailedLink(message.text);
  const token = address.pathname.split("/").at(-1);
  if (!token) throw new Error("Expected an invitation token");
  return token;
}

it("restricts management to the community owner and stores only the token hash", async () => {
  const first = await community("Owner management");
  const second = await community("Unrelated owner", unrelated);
  expect((await issue(first.id, recipientEmail, unrelated)).status).toBe(404);
  expect((await app.request(path(first.id), { cookie: unrelated })).status).toBe(404);
  const sent = await issue(first.id);
  expect(sent.status).toBe(201);
  const row = invitationSchema.parse(await sent.json());
  expect(row).toMatchObject({ email: recipientEmail, deliveryStatus: "sent", status: "pending" });
  const token = lastToken();
  const stored = app.db.select().from(invitation).where(eq(invitation.id, row.id)).get();
  expect(stored?.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
  expect(JSON.stringify(stored)).not.toContain(token);
  expect((await revoke(first.id, row.id, unrelated)).status).toBe(404);
  expect((await retry(first.id, row.id, unrelated)).status).toBe(404);
  expect((await revoke(second.id, row.id, unrelated)).status).toBe(404);
  expect((await retry(second.id, row.id, unrelated)).status).toBe(404);
  const current = await app.request(path(first.id), { cookie: owner });
  expect(invitationsSchema.parse(await current.json())).toEqual([row]);

  expect((await accept(token)).status).toBe(201);
  expect((await issue(first.id, unrelatedEmail, recipient)).status).toBe(404);
  expect((await app.request(path(first.id), { cookie: recipient })).status).toBe(404);
});

it("reveals a preview only to the verified recipient and consumes it once with consent", async () => {
  const created = await community("Joining");
  expect((await issue(created.id)).status).toBe(201);
  const token = lastToken();
  const forbidden = await preview(token, unrelated);
  const missing = await preview("unknown", unrelated);
  expect(forbidden.status).toBe(404);
  expect(await forbidden.json()).toEqual(await missing.json());
  expect((await app.request("/api/invitations/" + token)).status).toBe(401);

  app.db.update(user).set({ emailVerified: false }).where(eq(user.email, recipientEmail)).run();
  try { expect((await preview(token)).status).toBe(401); }
  finally { app.db.update(user).set({ emailVerified: true }).where(eq(user.email, recipientEmail)).run(); }

  const invitation = await preview(token);
  expect(invitation.status).toBe(200);
  expect(invitationPreviewSchema.parse(await invitation.json())).toEqual({
    name: created.name, purpose: created.purpose, guidelines: created.guidelines, chatHistory: "all",
  });
  expect((await accept(token, "No consent", false)).status).toBe(400);
  const results = await Promise.all([accept(token, "Local name"), accept(token, "Other local name")]);
  expect(results.map(({ status }) => status).sort()).toEqual([201, 404]);
  const winner = results.find(({ status }) => status === 201);
  if (!winner) throw new Error("Expected one acceptance");
  const joined = communitySchema.parse(await winner.json());
  expect(joined.membership.role).toBe("member");
  expect(["Local name", "Other local name"]).toContain(joined.membership.displayName);
  const profiles = app.db.select().from(membership).where(eq(membership.communityId, created.id)).all();
  expect(profiles).toHaveLength(2);
  expect((await preview(token)).status).toBe(404);
  expect((await issue(created.id)).status).toBe(409);
});

it("keeps an invitation pending when the owner changes the guidelines before the invitee accepts", async () => {
  const created = await community("Guidelines Changed");
  expect((await issue(created.id)).status).toBe(201);
  const token = lastToken();
  const { name, purpose, guidelines } = invitationPreviewSchema.parse(await (await preview(token)).json());
  const earlier = { name, purpose, guidelines };
  const updated = "Ask before sharing someone’s story.";
  expect((await app.request("/api/communities/" + created.id + "/settings/details", {
    cookie: owner, method: "PATCH", json: { ...earlier, guidelines: updated, expected: earlier },
  })).status).toBe(200);
  const stale = await accept(token, "Local profile", true, earlier.guidelines);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toHaveProperty("code", "INVITATION_GUIDELINES_CHANGED");
  expect(invitationPreviewSchema.parse(await (await preview(token)).json()).guidelines).toBe(updated);
  const rows = invitationsSchema.parse(await (await app.request(path(created.id), { cookie: owner })).json());
  expect(rows[0]?.status).toBe("pending");
  expect(app.db.select().from(membership).where(eq(membership.communityId, created.id)).all()).toHaveLength(1);
  expect((await accept(token, "Local profile", true, updated)).status).toBe(201);
});

it("rejects expired and revoked links and resolves revoke versus acceptance atomically", async () => {
  const expiredCommunity = await community("Expired invitation");
  const sent = invitationSchema.parse(await (await issue(expiredCommunity.id)).json());
  const expired = lastToken();
  app.db.update(invitation).set({ expiresAt: new Date(0) }).where(eq(invitation.id, sent.id)).run();
  expect((await preview(expired)).status).toBe(404);
  expect((await accept(expired)).status).toBe(404);

  const revokedCommunity = await community("Revoked invitation");
  const revocable = invitationSchema.parse(await (await issue(revokedCommunity.id)).json());
  const revoked = lastToken();
  expect((await revoke(revokedCommunity.id, revocable.id)).status).toBe(204);
  expect((await accept(revoked)).status).toBe(404);

  const racingCommunity = await community("Revoke race");
  const racing = invitationSchema.parse(await (await issue(racingCommunity.id)).json());
  const token = lastToken();
  const [accepted, canceled] = await Promise.all([accept(token), revoke(racingCommunity.id, racing.id)]);
  expect([[201, 409], [404, 204]]).toContainEqual([accepted.status, canceled.status]);
  expect((await preview(token)).status).toBe(404);
});

it("shows failed delivery and rotates tokens on retry, including against acceptance", async () => {
  const created = await community("Mail recovery");
  mailUnavailable = true;
  try {
    const failed = await issue(created.id);
    expect(failed.status).toBe(502);
    expect(await failed.json()).toHaveProperty("code", "INVITATION_DELIVERY_FAILED");
  } finally {
    mailUnavailable = false;
  }
  const rows = invitationsSchema.parse(await (await app.request(path(created.id), { cookie: owner })).json());
  const failed = rows.find((row) => row.deliveryStatus === "failed");
  if (!failed) throw new Error("Expected a retryable failed invitation");
  const recovered = await retry(created.id, failed.id);
  expect(recovered.status).toBe(201);
  const fresh = invitationSchema.parse(await recovered.json());
  expect(fresh.id).not.toBe(failed.id);
  expect(fresh.deliveryStatus).toBe("sent");
  const priorToken = lastToken();
  const [accepted, rotated] = await Promise.all([accept(priorToken), retry(created.id, fresh.id)]);
  expect([[201, 409], [404, 201]]).toContainEqual([accepted.status, rotated.status]);
  expect((await preview(priorToken)).status).toBe(404);
  if (rotated.status === 201) {
    expect(lastToken()).not.toBe(priorToken);
    expect((await accept(lastToken())).status).toBe(201);
    const rotation = invitationSchema.parse(await rotated.json());
    expect((await retry(created.id, rotation.id)).status).toBe(409);
  } else {
    expect((await retry(created.id, fresh.id)).status).toBe(409);
  }
});

it("does not retry an expired invitation once the recipient joined using its replacement", async () => {
  const created = await community("Already joined after expiry");
  const first = invitationSchema.parse(await (await issue(created.id)).json());
  app.db.update(invitation).set({ expiresAt: new Date(0) }).where(eq(invitation.id, first.id)).run();
  expect((await issue(created.id)).status).toBe(201);
  expect((await accept(lastToken())).status).toBe(201);
  const mailBeforeRetry = messages.length;
  const rejected = await retry(created.id, first.id);
  expect(rejected.status).toBe(409);
  expect(await rejected.json()).toHaveProperty("code", "ALREADY_MEMBER");
  expect(messages).toHaveLength(mailBeforeRetry);
  const original = app.db.select().from(invitation).where(eq(invitation.id, first.id)).get();
  expect(original?.revokedAt).toBeNull();
});

it.each([
  ["off by the owner", { featureSwitches: '{"chat":"off"}' }],
  ["locked by staff", { featureAvailability: '{"chat":"unavailable"}' }],
] as const)("leaves Chat out of the preview while Chat is %s, and describes its history when it is on", async (_name, off) => {
  const created = await community("Quiet preview " + _name);
  expect((await issue(created.id)).status).toBe(201);
  const token = lastToken();
  const shown = async () => {
    const response = await preview(token);
    expect(response.status).toBe(200);
    return invitationPreviewSchema.parse(await response.json());
  };
  expect(await shown()).toEqual({ name: created.name, purpose: created.purpose, guidelines: created.guidelines, chatHistory: "all" });
  app.db.update(communityTable).set(off).where(eq(communityTable.id, created.id)).run();
  const quiet = await shown();
  expect(quiet).toEqual({ name: created.name, purpose: created.purpose, guidelines: created.guidelines });
  expect("chatHistory" in quiet).toBe(false);
  app.db.update(communityTable).set({ featureSwitches: "{}", featureAvailability: "{}", chatHistory: "after-join" }).where(eq(communityTable.id, created.id)).run();
  expect((await shown()).chatHistory).toBe("after-join");
});

it("reveals no other membership of the recipient in a preview or an acceptance", async () => {
  const own = await community("Recipient's own community", recipient);
  const created = await community("Private join");
  expect((await issue(created.id)).status).toBe(201);
  const token = lastToken();
  const shown = await preview(token);
  expect(shown.status).toBe(200);
  const body = await shown.text();
  expect(Object.keys(invitationPreviewSchema.parse(JSON.parse(body))).sort()).toEqual(["chatHistory", "guidelines", "name", "purpose"]);
  const joined = await accept(token, "Joined name");
  expect(joined.status).toBe(201);
  const summary = communitySchema.parse(await joined.json());
  expect(summary.id).toBe(created.id);
  for (const text of [body, JSON.stringify(summary)]) {
    expect(text).not.toContain(own.id);
    expect(text).not.toContain(own.slug);
    expect(text).not.toContain(own.name);
    expect(text).not.toContain(own.membership.displayName);
  }
});

it("keeps an invitation to one community out of reach of another community's path, even for its owner", async () => {
  const first = await community("Path scope first");
  const second = await community("Path scope second");
  const sent = invitationSchema.parse(await (await issue(first.id)).json());
  const token = lastToken();
  expect((await revoke(second.id, sent.id)).status).toBe(404);
  expect((await retry(second.id, sent.id)).status).toBe(404);
  expect(invitationsSchema.parse(await (await app.request(path(second.id), { cookie: owner })).json())).toEqual([]);
  const stored = app.db.select().from(invitation).where(eq(invitation.id, sent.id)).get();
  expect(stored).toMatchObject({ communityId: first.id, revokedAt: null, acceptedAt: null });
  const joined = communitySchema.parse(await (await accept(token)).json());
  expect(joined.id).toBe(first.id);
});
