import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { fromNodeHeaders } from "better-auth/node";
import { eq } from "drizzle-orm";
import type { Request } from "express";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { user } from "../db/schema.js";
import { AUTH } from "./auth.js";
import type { PlatformAuth } from "./auth.js";

interface PlatformAccount {
  id: string;
  email: string;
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
    @Inject(AUTH) private readonly auth: PlatformAuth,
    @Inject(DATABASE) private readonly db: AppDatabase,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const session = await this.auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
      query: { disableCookieCache: true, disableRefresh: true },
    });
    if (!session) throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
    const account = this.db.select().from(user).where(eq(user.id, session.user.id)).get();
    if (!account?.emailVerified || account.status !== "active") {
      throw new UnauthorizedException({ code: "SIGN_IN_REQUIRED" });
    }
    accounts.set(request, { id: account.id, email: account.email });
    return true;
  }
}
