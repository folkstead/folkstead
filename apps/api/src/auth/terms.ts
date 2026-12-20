import { Body, ConflictException, Controller, Get, Inject, Post, Req, Res, UseGuards } from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import { and, eq, sql } from "drizzle-orm";
import type { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { accountChangedCode, accountHeader, accountQuery } from "#contracts/account";
import { currentTermsVersion, termsRequiredCode, termsSummary } from "#contracts/legal";
import terms from "#contracts/terms";
import privacy from "#contracts/privacy";
import { AUTH, DATABASE, MemberLifecycle, platformAccount, requestSession, SessionGuard, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { session, virtueCrewIdentity } from "../db/schema.js";
import type { PlatformAuth } from "./auth.js";

function acceptance(db: Pick<Database, "select">, id: string) {
  return db.select({ version: user.termsVersion, at: user.termsAcceptedAt }).from(user).where(eq(user.id, id)).get();
}

function current(record: ReturnType<typeof acceptance>) {
  return record?.version === currentTermsVersion && record.at !== null;
}

// Public legal pages are static. Only the decision, sign-out and account deletion need API access.
const allowed = new Set([
  "GET /terms", "POST /terms/accept", "POST /terms/decline", "POST /auth/sign-out",
  "GET /auth/delete-my-account", "POST /auth/delete-my-account",
]);

export function termsGate(auth: PlatformAuth, db: Database): RequestHandler {
  return async (request, response, next) => {
    if (!request.headers.cookie || allowed.has(request.method + " " + request.path)) return next();
    const signedIn = await requestSession(auth, db, request);
    if (signedIn.status !== "active" || current(acceptance(db, signedIn.account.id))) return next();
    const claimed = request.get(accountHeader) ?? request.query[accountQuery];
    if (claimed !== undefined && claimed !== signedIn.account.id) {
      response.status(409).json({ code: accountChangedCode });
      return;
    }
    response.status(403).json({ code: termsRequiredCode, message: "Accept the current Terms of Service and Privacy Policy to continue." });
  };
}

// Imported identities are staged today. Only an imported, never-accepted identity can be erased on decline.
function firstImport(db: Pick<Database, "select">, id: string, record: ReturnType<typeof acceptance>) {
  if (record?.version !== null || record.at !== null) return false;
  return db.select({ id: membership.id }).from(membership).innerJoin(virtueCrewIdentity, and(
    eq(virtueCrewIdentity.communityId, membership.communityId), eq(virtueCrewIdentity.membershipId, membership.id),
  )).where(eq(membership.accountId, id)).get() !== undefined;
}

@Controller("api/terms")
@UseGuards(SessionGuard)
export class TermsController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AUTH) private readonly auth: PlatformAuth,
    @Inject(MemberLifecycle) private readonly lifecycle: MemberLifecycle,
  ) {}

  @Get()
  review(@Req() request: Request) {
    const { id } = platformAccount(request);
    const record = acceptance(this.db, id);
    // Installed apps can predate the latest documents. Send the text and version together.
    return { terms, privacy, version: currentTermsVersion, summary: termsSummary,
      accepted: current(record), deletesOnDecline: firstImport(this.db, id, record) };
  }

  @Post("accept")
  accept(@Req() request: Request, @Body() body: unknown) {
    validation(z.strictObject({ version: z.literal(currentTermsVersion) }), body);
    const { id } = platformAccount(request);
    this.db.update(user).set({ termsVersion: currentTermsVersion, termsAcceptedAt: new Date() }).where(eq(user.id, id)).run();
    return { status: true };
  }

  @Post("decline")
  async decline(@Req() request: Request, @Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const { deleteAccount } = validation(z.strictObject({ deleteAccount: z.boolean() }), body);
    const { id, sessionId } = platformAccount(request);
    this.db.transaction((tx) => {
      const record = acceptance(tx, id);
      if (deleteAccount !== firstImport(tx, id, record)) throw new ConflictException({ code: "TERMS_DECISION_CHANGED" });
      tx.delete(session).where(and(eq(session.id, sessionId), eq(session.userId, id))).run();
      if (!deleteAccount) return;
      const members = tx.select().from(membership).where(eq(membership.accountId, id)).all();
      // The migration plan gates activation of sole owners on a separate ownership decision.
      if (members.some((member) => member.role === "owner")) throw new ConflictException({ code: "OWNER_TRANSFER_REQUIRED" });
      this.lifecycle.accountDeleted(tx, id);
      for (const member of members) {
        this.lifecycle.removed(tx, { communityId: member.communityId, membershipId: member.id });
      }
      tx.update(membership).set({
        accountId: null, displayName: "Former member", role: "member", status: "revoked", createdAt: new Date(0),
        accessVersion: sql`${membership.accessVersion} + 1`, createOperationKey: null, createRequestFingerprint: null,
        lastActiveOn: null, showMemberSince: false, setupCompletedAt: null, setupSkippedSteps: null,
      }).where(eq(membership.accountId, id)).run();
      tx.delete(user).where(eq(user.id, id)).run();
    }, { behavior: "immediate" });
    const signedOut = await this.auth.api.signOut({ headers: fromNodeHeaders(request.headers), asResponse: true });
    response.setHeader("Set-Cookie", signedOut.headers.getSetCookie());
    return { status: true };
  }
}
