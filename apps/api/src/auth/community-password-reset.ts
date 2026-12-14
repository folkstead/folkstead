import { createHash, randomBytes, randomUUID } from "node:crypto";
import { ConflictException, UnauthorizedException } from "@nestjs/common";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { and, eq, gt, isNotNull, lte, ne } from "drizzle-orm";
import { communityPasswordResetSchema } from "#contracts/account";
import { canAdminister } from "#contracts/community";
import { activeCommunityMember, findActivePlatformAccount, hasPasskey, missingCommunity, recordCommunityActivity } from "#platform/api";
import type { Database } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { account, communityPasswordReset, session } from "../db/schema/auth.js";

const resetLifetimeMs = 24 * 60 * 60 * 1_000;
const resetPath = "/redeem-community-password-reset";

function hash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function unavailable() {
  return new APIError("BAD_REQUEST", { code: "COMMUNITY_PASSWORD_RESET_UNAVAILABLE", message: "This reset link is unavailable." });
}

function activeMembership(db: Pick<Database, "select">, communityId: string, selector: ReturnType<typeof eq>) {
  return db.select({ id: membership.id, accountId: membership.accountId, role: membership.role, version: membership.accessVersion })
    .from(membership).innerJoin(user, eq(membership.accountId, user.id))
    .where(and(eq(membership.communityId, communityId), activeCommunityMember(), selector)).get();
}

function eligibleTarget(db: Pick<Database, "select">, communityId: string, subjectId: string) {
  const subject = activeMembership(db, communityId, eq(membership.id, subjectId));
  if (!subject || findActivePlatformAccount(db, subject.accountId)?.email !== null || hasPasskey(db, subject.accountId)) return;
  if (db.select({ id: membership.id }).from(membership)
    .where(and(eq(membership.accountId, subject.accountId), ne(membership.id, subject.id))).get()) return;
  const credentials = db.select({ id: account.id }).from(account).innerJoin(user, eq(user.id, account.userId))
    .where(and(eq(account.userId, subject.accountId), eq(account.accountId, user.id), eq(account.providerId, "credential"),
      isNotNull(account.password), isNotNull(user.username))).get();
  if (credentials) return { ...subject, credentialId: credentials.id };
}

export function issueCommunityPasswordReset(db: Database, origin: string, actorAccount: { id: string; sessionId: string }, communityId: string, subjectId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = db.transaction((tx) => {
    const now = new Date();
    if (!tx.select({ id: session.id }).from(session)
      .where(and(eq(session.id, actorAccount.sessionId), eq(session.userId, actorAccount.id), gt(session.expiresAt, now))).get()) {
      throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
    }
    const actor = activeMembership(tx, communityId, eq(membership.accountId, actorAccount.id));
    if (!actor || !canAdminister(actor.role)) throw missingCommunity();
    const subject = eligibleTarget(tx, communityId, subjectId);
    if (!subject) throw new ConflictException({ code: "COMMUNITY_PASSWORD_RESET_INELIGIBLE" });
    const expiresAt = new Date(now.getTime() + resetLifetimeMs);
    tx.delete(communityPasswordReset).where(lte(communityPasswordReset.expiresAt, now)).run();
    const values = { communityId, actorId: actor.id, actorVersion: actor.version, subjectVersion: subject.version, tokenHash: hash(token), expiresAt };
    tx.insert(communityPasswordReset).values({ subjectId: subject.id, ...values })
      .onConflictDoUpdate({ target: communityPasswordReset.subjectId, set: values }).run();
    recordCommunityActivity(tx, { communityId, kind: "password-reset-link-issued", actorId: actor.id, subjectId: subject.id }, now);
    return expiresAt;
  }, { behavior: "immediate" });
  const url = new URL("/reset-password", origin);
  url.hash = new URLSearchParams({ communityReset: token }).toString();
  return { url: url.href, expiresAt: expiresAt.toISOString() };
}

function resetTarget(db: Pick<Database, "select">, tokenHash: string, now: Date) {
  const link = db.select().from(communityPasswordReset)
    .where(and(eq(communityPasswordReset.tokenHash, tokenHash), gt(communityPasswordReset.expiresAt, now))).get();
  if (!link) throw unavailable();
  const actor = activeMembership(db, link.communityId, eq(membership.id, link.actorId));
  if (!actor || !canAdminister(actor.role) || actor.version !== link.actorVersion) throw unavailable();
  const target = eligibleTarget(db, link.communityId, link.subjectId);
  if (!target || target.version !== link.subjectVersion) throw unavailable();
  return target;
}

export function communityPasswordRecovery(db: Database) {
  return {
    id: "folkstead-community-password-recovery",
    rateLimit: [{ pathMatcher: (path: string) => path === resetPath, window: 60, max: 5 }],
    endpoints: {
      redeemCommunityPasswordReset: createAuthEndpoint(resetPath, {
        method: "POST", body: communityPasswordResetSchema,
      }, async (ctx) => {
        const tokenHash = hash(ctx.body.token);
        resetTarget(db, tokenHash, new Date());
        const password = await ctx.context.password.hash(ctx.body.password);
        db.transaction((tx) => {
          const now = new Date();
          const { accountId, credentialId } = resetTarget(tx, tokenHash, now);
          const used = tx.delete(communityPasswordReset).where(eq(communityPasswordReset.tokenHash, tokenHash)).run();
          if (used.changes !== 1) throw unavailable();
          tx.update(account).set({ password, updatedAt: now }).where(eq(account.id, credentialId)).run();
          tx.update(user).set({ passwordResetNotice: randomUUID() }).where(eq(user.id, accountId)).run();
          // Session deletion cascades to devices, their queued jobs and their delivered Quick Invite references.
          tx.delete(session).where(eq(session.userId, accountId)).run();
        }, { behavior: "immediate" });
        return ctx.json({ status: true as const });
      }),
    },
  };
}
