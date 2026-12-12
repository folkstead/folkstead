import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { generatedInvitationSchema, invitationPreviewSchema, invitationSchema, invitationsSchema } from "../../../../libs/contracts/src/invitation.js";
import { invitation } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

const ownerEmail = "owner@example.test";
const recipientEmail = "recipient@example.test";
const unrelatedEmail = "unrelated@example.test";
let app: TestApp;
let owner: string;
let recipient: string;
let unrelated: string;

beforeAll(async () => {
  app = await openTestApp();
  for (const email of [ownerEmail, recipientEmail, unrelatedEmail]) await app.register(email);
  [owner, recipient, unrelated] = await Promise.all([app.signIn(ownerEmail), app.signIn(recipientEmail), app.signIn(unrelatedEmail)]);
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

it("generates a copyable invitation without sending mail and keeps the link out of history", async () => {
  const created = await community("Copyable invitation");
  const other = await community("Other invitation owner", unrelated);
  const before = app.inbox.messages.length;
  expect((await generate(created.id, recipientEmail, unrelated)).status).toBe(404);
  expect((await generate(created.id, "invalid address")).status).toBe(400);
  const response = await generate(created.id, recipientEmail.toUpperCase());
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("no-store");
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
  expect(app.inbox.messages).toHaveLength(before);
  const history: unknown = await (await app.request(path(created.id), { cookie: owner })).json();
  expect(history).toEqual([body.invitation]);
  expect((await preview(token)).status).toBe(200);
});

it("leaves one pending invitation when manual generation and email delivery compete", async () => {
  const created = await community("Competing invitation sends");
  const before = app.inbox.messages.length;
  const [manual, delivered] = await Promise.all([generate(created.id), issue(created.id)]);
  expect([manual.status, delivered.status].sort()).toEqual([201, 409]);
  const rows = invitationsSchema.parse(await (await app.request(path(created.id), { cookie: owner })).json());
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: "pending", deliveryStatus: manual.ok ? "not_requested" : "sent" });
  expect(app.inbox.messages).toHaveLength(before + (delivered.ok ? 1 : 0));
});

function lastToken(email = recipientEmail) {
  const message = app.inbox.messages.findLast((item) => item.to === email && item.subject === "Your Folkstead invitation");
  if (!message) throw new Error("Expected local invitation mail");
  const address = new URL(message.text.trim());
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
  app.setMailUnavailable(true);
  try {
    const failed = await issue(created.id);
    expect(failed.status).toBe(502);
    expect(await failed.json()).toHaveProperty("code", "INVITATION_DELIVERY_FAILED");
  } finally {
    app.setMailUnavailable(false);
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
  const mailBeforeRetry = app.inbox.messages.length;
  const rejected = await retry(created.id, first.id);
  expect(rejected.status).toBe(409);
  expect(await rejected.json()).toHaveProperty("code", "ALREADY_MEMBER");
  expect(app.inbox.messages).toHaveLength(mailBeforeRetry);
  const original = app.db.select().from(invitation).where(eq(invitation.id, first.id)).get();
  expect(original?.revokedAt).toBeNull();
});
