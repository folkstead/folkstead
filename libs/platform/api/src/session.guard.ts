import type { IncomingHttpHeaders } from "node:http";
import { ConflictException, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import { eq } from "drizzle-orm";
import type { Request, Response } from "express";
import { accountChangedCode, accountHeader, accountQuery } from "#contracts/account";
import { DATABASE } from "./database.js";
import type { Database } from "./database.js";
import { user } from "./schema.js";

/** The Nest token for the platform's authentication, which the app creates with better-auth. */
export const AUTH = Symbol("auth");

/** What the session guard needs from authentication: the session a request's cookies name. */
export interface SessionAuth {
  api: {
    getSession(context: { headers: Headers; query: { disableCookieCache: boolean; disableRefresh: boolean } }): Promise<{ user: { id: string }; session: { id: string } } | null>;
  };
}

interface PlatformAccount {
  id: string;
  email: string;
  sessionId: string;
}

type PlatformSession =
  | { status: "anonymous" | "inactive" }
  | { status: "active"; account: PlatformAccount };

export async function readPlatformSession(auth: SessionAuth, db: Database, headers: IncomingHttpHeaders): Promise<PlatformSession> {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(headers),
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (!session) return { status: "anonymous" };
  const account = db.select().from(user).where(eq(user.id, session.user.id)).get();
  if (!account?.emailVerified || account.status !== "active") return { status: "inactive" };
  return { status: "active", account: { id: account.id, email: account.email, sessionId: session.session.id } };
}

const accounts = new WeakMap<Request, PlatformAccount>();

export function platformAccount(request: Request): PlatformAccount {
  const account = accounts.get(request);
  if (!account) throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
  return account;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(AUTH) private readonly auth: SessionAuth,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const session = await readPlatformSession(this.auth, this.db, request.headers);
    if (session.status !== "active") throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
    // A tab that kept the previous person's page names them here; refuse it before any controller runs.
    const claimed = request.get(accountHeader) ?? (typeof request.query[accountQuery] === "string" ? request.query[accountQuery] : undefined);
    if (claimed !== undefined && claimed !== session.account.id) throw new ConflictException({ code: accountChangedCode });
    context.switchToHttp().getResponse<Response>().set(accountHeader, session.account.id);
    accounts.set(request, session.account);
    return true;
  }
}
