import { currentTermsVersion } from "#contracts/legal";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MembershipGuard } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { account, invitation, invitationEnrollment, session, verification } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { createCommunity, createPerson } from "../testing/community-world.js";

describe("invitation account enrollment", () => {
  let app: TestApp;
  const password = "long-test-password";
  const acceptance = { displayName: "New Member", guidelinesAccepted: true, guidelines: "Be kind." } as const;

  beforeAll(async () => { app = await openTestApp(); });
  afterAll(async () => { await app?.close(); });

  function fixture() {
    const id = randomUUID();
    const slug = "club-" + id;
    const email = id + "@example.test";
    const invitationToken = randomBytes(32).toString("base64url");
    const enrollmentKey = randomBytes(32).toString("base64url");
    const invitationId = randomUUID();
    const now = new Date();
    app.db.insert(community).values({
      id, slug, name: "Enrollment Club", purpose: "Test invitation enrollment", guidelines: "Be kind.", theme: "grove", createdAt: now,
    }).run();
    app.db.insert(invitation).values({
      id: invitationId, communityId: id, email, tokenHash: createHash("sha256").update(invitationToken).digest("hex"),
      createdAt: now, expiresAt: new Date(now.getTime() + 3_600_000),
    }).run();
    return { id, slug, email, invitationId, key: { invitationToken, enrollmentKey } };
  }

  function enrollments(invitationId: string) {
    return app.db.select().from(invitationEnrollment).where(eq(invitationEnrollment.invitationId, invitationId)).all();
  }

  function accountIdFor(invitationId: string) {
    const id = enrollments(invitationId)[0]?.accountId;
    if (!id) throw new Error("Expected a reserved account");
    return id;
  }

  const stage = () => app.invitationEnrollment();
  const accountRow = (id: string) => app.db.select().from(user).where(eq(user.id, id)).get();
  const credentialRows = (id: string) => app.db.select().from(account).where(eq(account.userId, id)).all();
  const members = (id: string) => app.db.select().from(membership).where(eq(membership.communityId, id)).all();
  const redeemed = (id: string) => app.db.select().from(invitation).where(eq(invitation.id, id)).get()?.acceptedAt;

  it("keeps the placeholder out of verification mail", async () => {
    const link = fixture();
    stage().reserve(link.key);
    const account = accountRow(accountIdFor(link.invitationId));
    if (!account) throw new Error("Expected a staged account");

    const response = await app.request("/api/auth/send-verification-email", {
      json: { email: account.email, callbackURL: "/sign-in" },
    });

    expect(response.status).toBe(200);
    expect(app.inbox.messages.filter((mail) => mail.to === account.email)).toEqual([]);
  });

  it("retries interrupted credential storage and recovers lost responses after restarting", async () => {
    const link = fixture();
    stage().reserve(link.key);
    const id = accountIdFor(link.invitationId);
    stage().reserve(link.key);
    expect(enrollments(link.invitationId)).toHaveLength(1);
    expect(accountRow(id)).toMatchObject({ status: "staged", emailVerified: false });
    expect(redeemed(link.invitationId)).toBeNull();

    app.db.$client.exec("CREATE TEMP TRIGGER interrupt_password_write BEFORE INSERT ON account BEGIN SELECT RAISE(ABORT, 'interrupted password write'); END");
    try {
      await expect(stage().writeInitialPassword(link.key, password)).rejects.toThrow("interrupted password write");
    } finally {
      app.db.$client.exec("DROP TRIGGER interrupt_password_write");
    }
    expect(credentialRows(id)).toEqual([]);
    expect(members(link.id)).toEqual([]);
    expect(accountRow(id)?.status).toBe("staged");

    await app.restart();
    stage().reserve(link.key);
    expect(accountIdFor(link.invitationId)).toBe(id);
    await stage().writeInitialPassword(link.key, password);
    // The caller loses the credential response and later the admission response.
    await app.restart();
    await expect(stage().admit(link.key, "incorrect password", link.email, acceptance)).rejects.toMatchObject({ status: 404 });
    await expect(stage().admit(link.key, password, "other@example.test", acceptance)).rejects.toMatchObject({ status: 404 });
    await expect(stage().admit(link.key, password, null, acceptance)).rejects.toMatchObject({ status: 404 });
    await stage().admit(link.key, password, link.email, acceptance);
    await app.restart();
    await expect(stage().admit(link.key, password, link.email, acceptance))
      .resolves.toEqual({ accountId: id, communityId: link.id, slug: link.slug });

    expect(credentialRows(id)).toHaveLength(1);
    expect(accountRow(id)).toMatchObject({ status: "active", email: link.email, emailVerified: true });
    expect(members(link.id)).toMatchObject([{ accountId: id, displayName: "New Member" }]);
    expect(redeemed(link.invitationId)).toBeInstanceOf(Date);
    const cookie = await app.signIn(link.email);
    expect((await app.request("/api/session", { cookie })).status).toBe(200);
    const listed = await app.request("/api/me/communities", { cookie });
    expect(listed.status).toBe(200);
    expect(await listed.text()).toContain(link.slug);
  });

  it("admits one staged email-free account through an unbound link and replays only the winning proof", async () => {
    const owner = await createPerson(app, "unbound-enrollment-owner@example.test");
    const id = await createCommunity(app, owner, "New Garden");
    const policy = (next: "no-email-required" | "verified-email-required") => app.communities().updateEmailPolicy(
      owner.accountId, id, next, next === "no-email-required" ? "verified-email-required" : "no-email-required",
    );
    policy("no-email-required");
    const link = app.invitations().generateUnbound(owner.accountId, id, { operationId: randomUUID() });
    if (!link.url) throw new Error("Expected a new URL");
    const invitationToken = new URL(link.url).pathname.slice("/invitations/".length);
    const key = { invitationToken, enrollmentKey: randomBytes(32).toString("base64url") };
    const otherKey = { invitationToken, enrollmentKey: randomBytes(32).toString("base64url") };
    stage().reserve(key);
    stage().reserve(otherKey);
    await stage().writeInitialPassword(key, password);
    await stage().writeInitialPassword(otherKey, password);
    const consent = { ...acceptance, guidelines: "Be kind" };

    policy("verified-email-required");
    await expect(stage().admit(key, password, null, consent)).rejects.toMatchObject({ status: 404 });
    const reservations = enrollments(link.invitation.id);
    expect(reservations).toHaveLength(2);
    for (const reservation of reservations) {
      if (!reservation.accountId) throw new Error("Expected a reserved account");
      expect(accountRow(reservation.accountId)).toMatchObject({ status: "staged", emailFree: false });
    }
    expect(members(id)).toHaveLength(1);
    expect(redeemed(link.invitation.id)).toBeNull();

    policy("no-email-required");
    const results = await Promise.allSettled([
      stage().admit(key, password, null, consent), stage().admit(otherKey, password, null, consent),
    ]);
    const [first, second] = results;
    const winner = first.status === "fulfilled" ? first : second;
    if (winner.status !== "fulfilled") throw new Error("Expected one admitted account");
    expect((winner === first ? second : first).status).toBe("rejected");
    const winningKey = winner === first ? key : otherKey;
    const losingKey = winningKey === key ? otherKey : key;
    expect(accountRow(winner.value.accountId)).toMatchObject({ status: "active", emailFree: true, emailVerified: false });
    expect(members(id)).toHaveLength(2);
    expect(redeemed(link.invitation.id)).toBeInstanceOf(Date);

    await app.restart();
    policy("verified-email-required");
    await expect(stage().admit(winningKey, password, null, consent)).resolves.toEqual(winner.value);
    await expect(stage().admit(losingKey, password, null, consent)).rejects.toMatchObject({ status: 404 });
    await expect(stage().admit(winningKey, "incorrect password", null, consent)).rejects.toMatchObject({ status: 404 });
  });

  it("rolls back activation, membership and redemption if admission is interrupted", async () => {
    const link = fixture();
    stage().reserve(link.key);
    const id = accountIdFor(link.invitationId);
    const staged = accountRow(id);
    await stage().writeInitialPassword(link.key, password);
    app.db.$client.exec("CREATE TEMP TRIGGER interrupt_admission BEFORE UPDATE OF admitted_at ON invitation_enrollment BEGIN SELECT RAISE(ABORT, 'interrupted admission'); END");
    try {
      await expect(stage().admit(link.key, password, link.email, acceptance)).rejects.toThrow("interrupted admission");
    } finally {
      app.db.$client.exec("DROP TRIGGER interrupt_admission");
    }
    expect(accountRow(id)).toEqual(staged);
    expect(members(link.id)).toEqual([]);
    expect(redeemed(link.invitationId)).toBeNull();
    expect(enrollments(link.invitationId)[0]?.admittedAt).toBeNull();
    await expect(stage().admit(link.key, password, link.email, acceptance)).resolves.toMatchObject({ accountId: id });
    expect(members(link.id)).toHaveLength(1);
    expect(redeemed(link.invitationId)).toBeInstanceOf(Date);
  });

  it("admits only one of two enrollments competing for the same invitation", async () => {
    const link = fixture();
    const other = { ...link.key, enrollmentKey: randomBytes(32).toString("base64url") };
    stage().reserve(link.key);
    stage().reserve(other);
    expect(enrollments(link.invitationId)).toHaveLength(2);
    await Promise.all([stage().writeInitialPassword(link.key, password), stage().writeInitialPassword(other, password)]);
    const results = await Promise.allSettled([
      stage().admit(link.key, password, link.email, acceptance),
      stage().admit(other, password, link.email, acceptance),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(members(link.id)).toHaveLength(1);
    expect(redeemed(link.invitationId)).toBeInstanceOf(Date);
    expect(enrollments(link.invitationId).filter((row) => row.admittedAt)).toHaveLength(1);
    const loser = enrollments(link.invitationId).find((row) => !row.admittedAt);
    if (!loser?.accountId) throw new Error("Expected the competing staged account");
    expect(accountRow(loser.accountId)?.status).toBe("staged");
  });

  it("rejects concurrent and late initial passwords and leaves subsequent credential writes available after activation", async () => {
    const link = fixture();
    stage().reserve(link.key);
    const id = accountIdFor(link.invitationId);
    const { password: passwords } = await app.auth().$context;
    const hash = passwords.hash;
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const pause = vi.spyOn(passwords, "hash").mockImplementationOnce(async (input) => {
      const result = await hash(input);
      started.resolve();
      await release.promise;
      return result;
    });
    const late = stage().writeInitialPassword(link.key, "late test password");
    const lateRejected = expect(late).rejects.toMatchObject({ status: 404 });
    try {
      await started.promise;
      const writes = await Promise.allSettled([
        stage().writeInitialPassword(link.key, password), stage().writeInitialPassword(link.key, password),
      ]);
      expect(writes.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
      const attempt = {
        id: randomUUID(), userId: id, accountId: id, providerId: "credential",
        password: await hash(password), createdAt: new Date(), updatedAt: new Date(),
      };
      expect(() => app.db.insert(account).values(attempt).run()).toThrow("staged account already has a credential");
      await stage().admit(link.key, password, link.email, acceptance);
      release.resolve();
      await lateRejected;
      expect(credentialRows(id)).toHaveLength(1);
      app.db.insert(account).values({ ...attempt, providerId: "synthetic-backup", password: null }).run();
      expect(credentialRows(id).map((row) => row.providerId).sort()).toEqual(["credential", "synthetic-backup"]);
    } finally {
      release.resolve();
      await Promise.allSettled([late, lateRejected]);
      pause.mockRestore();
    }
  });

  it("rate-limits reservations, prevents key reuse, and purges expired staged accounts on startup", async () => {
    const link = fixture();
    stage().reserve(link.key);
    const expiredId = accountIdFor(link.invitationId);
    for (let index = 0; index < 4; index++) {
      stage().reserve({ ...link.key, enrollmentKey: randomBytes(32).toString("base64url") });
    }
    expect(() => stage().reserve({ ...link.key, enrollmentKey: randomBytes(32).toString("base64url") }))
      .toThrow(expect.objectContaining({ status: 429 }));
    stage().reserve(link.key);
    expect(enrollments(link.invitationId)).toHaveLength(5);
    const other = fixture();
    expect(() => stage().reserve({ ...other.key, enrollmentKey: link.key.enrollmentKey })).toThrow(expect.objectContaining({ status: 404 }));

    await stage().writeInitialPassword(link.key, password);
    app.db.update(invitationEnrollment).set({ expiresAt: new Date(0) }).where(eq(invitationEnrollment.accountId, expiredId)).run();
    await expect(stage().admit(link.key, password, link.email, acceptance)).rejects.toMatchObject({ status: 404 });
    expect(() => stage().reserve(link.key)).toThrow(expect.objectContaining({ status: 404 }));
    await app.restart();
    expect(accountRow(expiredId)).toBeUndefined();
    expect(credentialRows(expiredId)).toEqual([]);
    stage().reserve({ ...link.key, enrollmentKey: randomBytes(32).toString("base64url") });
    expect(redeemed(link.invitationId)).toBeNull();
  });

  it("does not write credentials or admit after revocation", async () => {
    const link = fixture();
    stage().reserve(link.key);
    const other = { ...link.key, enrollmentKey: randomBytes(32).toString("base64url") };
    stage().reserve(other);
    await stage().writeInitialPassword(link.key, password);
    app.db.update(invitation).set({ revokedAt: new Date() }).where(eq(invitation.id, link.invitationId)).run();
    await expect(stage().admit(link.key, password, link.email, acceptance)).rejects.toMatchObject({ status: 404 });
    await expect(stage().writeInitialPassword(other, password)).rejects.toMatchObject({ status: 404 });
    expect(members(link.id)).toEqual([]);
    expect(redeemed(link.invitationId)).toBeNull();
  });

  it("denies sign-in, recovery, and ordinary platform and community access for a staged account", async () => {
    const link = fixture();
    stage().reserve(link.key);
    await stage().writeInitialPassword(link.key, password);
    const id = accountIdFor(link.invitationId);
    const staged = accountRow(id);
    if (!staged) throw new Error("Expected a staged account");
    const signup = await app.request("/api/auth/sign-up/email", { json: { name: "Another Account", email: staged.email, password, ageConfirmed: true, termsVersion: currentTermsVersion } });
    expect(signup.status).toBe(400);
    expect(await signup.text()).not.toContain(staged.email);
    const signin = await app.request("/api/auth/sign-in/email", { json: { email: staged.email, password } });
    expect(signin.status).toBe(401);
    expect(signin.headers.getSetCookie()).toEqual([]);
    const recover = (email: string) => app.request("/api/auth/request-password-reset", { json: { email, redirectTo: "/reset-password" } });
    expect(await (await recover(staged.email)).json()).toEqual(await (await recover("unknown@example.test")).json());
    expect(app.db.select().from(verification).where(eq(verification.value, id)).all()).toEqual([]);

    // Prove both guards reject staged status even if a fixture supplies a
    // verified address, a session cookie and a membership.
    app.db.update(user).set({ emailVerified: true, email: link.email }).where(eq(user.id, id)).run();
    expect((await app.request("/api/auth/sign-in/email", { json: { email: link.email, password } })).status).toBe(401);
    expect((await recover(link.email)).status).toBe(200);
    expect(app.db.select().from(verification).where(eq(verification.value, id)).all()).toEqual([]);
    expect(app.db.select().from(session).where(eq(session.userId, id)).all()).toEqual([]);
    const probe = randomUUID() + "@example.test";
    await app.register(probe);
    const cookie = await app.signIn(probe);
    const probeAccount = app.db.select().from(user).where(eq(user.email, probe)).get();
    if (!probeAccount) throw new Error("Expected an account with a session");
    app.db.update(session).set({ userId: id }).where(eq(session.userId, probeAccount.id)).run();
    app.db.insert(membership).values({
      id: randomUUID(), communityId: link.id, accountId: id, displayName: "Guard Probe", role: "member", createdAt: new Date(),
    }).run();
    expect((await app.request("/api/session", { cookie })).status).toBe(401);
    expect((await app.request("/api/auth/get-session", { cookie })).status).toBe(401);
    expect((await app.request(`/api/communities/${link.id}/threads`, { cookie })).status).toBe(401);
    expect(new MembershipGuard(app.db).list(id)).toEqual([]);
  });
});
