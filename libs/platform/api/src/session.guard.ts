import { createHash } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { ConflictException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response } from "express";
import { accountChangedCode, accountHeader, accountQuery } from "#contracts/account";
import { DATABASE } from "./database.js";
import type { Database } from "./database.js";
import { findActivePlatformAccount } from "./account-eligibility.js";
import type { PlatformAccount } from "./account-eligibility.js";

/** The Nest token for the platform's authentication, which the app creates with better-auth. */
export const AUTH = Symbol("auth");

/** What the session guard needs from authentication: the session a request's cookies name. */
export interface SessionAuth {
  api: {
    getSession(context: { headers: Headers; query: { disableCookieCache: boolean; disableRefresh: boolean } }): Promise<{ user: { id: string }; session: { id: string } } | null>;
  };
}

interface SessionAccount extends PlatformAccount {
  sessionId: string;
}

type PlatformSession =
  | { status: "anonymous" | "inactive" }
  | { status: "active"; account: SessionAccount };

export async function readPlatformSession(auth: SessionAuth, db: Database, headers: IncomingHttpHeaders): Promise<PlatformSession> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(headers),
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (!session) return { status: "anonymous" };
  const account = findActivePlatformAccount(db, session.user.id);
  return account ? { status: "active", account: { ...account, sessionId: session.session.id } } : { status: "inactive" };
}

// The API gate and the Nest guard share one uncached authentication read per HTTP request.
const requestSessions = new WeakMap<Request, Promise<PlatformSession>>();

export function requestSession(auth: SessionAuth, db: Database, request: Request) {
  const existing = requestSessions.get(request);
  if (existing) return existing;
  const result = readPlatformSession(auth, db, request.headers);
  requestSessions.set(request, result);
  return result;
}

const accounts = new WeakMap<Request, SessionAccount>();

export function platformAccount(request: Request): SessionAccount {
  const account = accounts.get(request);
  if (!account) throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
  return account;
}

/** Binds a report to the session and membership that opened the community. */
export function communityActivityClaim(sessionId: string, membershipId: string) {
  return createHash("sha256").update(JSON.stringify(["community-activity", sessionId, membershipId])).digest("hex");
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(AUTH) private readonly auth: SessionAuth,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const session = await requestSession(this.auth, this.db, request);
    if (session.status !== "active") throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
    // A tab that kept the previous person's page names them here; refuse it before any controller runs.
    const claimed = request.get(accountHeader) ?? (typeof request.query[accountQuery] === "string" ? request.query[accountQuery] : undefined);
    if (claimed !== undefined && claimed !== session.account.id) throw new ConflictException({ code: accountChangedCode });
    context.switchToHttp().getResponse<Response>().set(accountHeader, session.account.id);
    accounts.set(request, session.account);
    return true;
  }
}
