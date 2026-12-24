import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter } from "@nestjs/platform-express";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { eq } from "drizzle-orm";
import { community, membership, openDatabase, user } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import * as platformSchema from "#platform/api/schema";

const sessionCookie = "folkstead-test-account";

/**
 * Stands in for better-auth: a request's session is the account its test cookie names. The real session guard
 * still checks the account's eligibility and status. Sign-in itself is tested in apps/api.
 */
const testAuth: SessionAuth = {
  api: {
    getSession: ({ headers }) => {
      const value = (headers.get("cookie") ?? "").split(/;\s*/).find((part) => part.startsWith(sessionCookie + "="));
      const id = value?.slice(sessionCookie.length + 1);
      return Promise.resolve(id ? { user: { id }, session: { id } } : null);
    },
  },
};

/** The link a mail states alone on its own line. */
export function mailedLink(text: string): URL {
  const link = /^https?:\/\/\S+$/m.exec(text)?.[0];
  if (!link) throw new Error("Expected a link on its own line in the mail");
  return new URL(link);
}

@Module({})
class FeatureTestModule {
  static register(imports: DynamicModule[]): DynamicModule {
    return { module: FeatureTestModule, imports };
  }
}

interface RequestOptions {
  method?: string;
  cookie?: string;
  json?: object;
  headers?: HeadersInit;
}

/**
 * Serves one feature's Nest modules on a migrated in-memory database, with accounts, communities, and memberships
 * made directly in the database. Cross-feature behaviour, sign-in, and the app's middleware are tested in apps/api.
 */
export async function openFeatureTestApp(modules: (db: Database, auth: SessionAuth) => DynamicModule[]) {
  const database = openDatabase(":memory:", platformSchema);
  const db: Database = database.db;
  try {
    const app = await NestFactory.create<NestExpressApplication>(FeatureTestModule.register(modules(db, testAuth)), new ExpressAdapter(), { logger: false, abortOnError: false });
    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();

    function request(path: string, options: RequestOptions = {}) {
      const headers = new Headers(options.headers);
      if (options.cookie) headers.set("cookie", options.cookie);
      if (options.json) headers.set("content-type", "application/json");
      const init: RequestInit = { method: options.method ?? (options.json ? "POST" : "GET"), headers };
      if (options.json) init.body = JSON.stringify(options.json);
      return fetch(url + path, init);
    }

    /** Adds a verified, active platform account. */
    function register(email: string) {
      const now = new Date();
      const id = randomUUID();
      db.insert(user).values({ id, name: "Platform identity", email, emailVerified: true, createdAt: now, updatedAt: now }).run();
      return id;
    }

    /** The cookie that signs requests in as the account. */
    function signIn(email: string) {
      const row = db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
      if (!row) throw new Error("No test account for " + email);
      return sessionCookie + "=" + row.id;
    }

    /** Adds a community with the account as its owner, and returns its id. */
    function createCommunity(ownerAccountId: string, name: string, ownerName = "Owner") {
      const id = randomUUID();
      db.insert(community).values({ id, slug: "community-" + id, name, purpose: "Make plans", guidelines: "Be kind", theme: "grove", createdAt: new Date() }).run();
      join(id, ownerAccountId, ownerName, "owner");
      return id;
    }

    /** Adds the account to the community, and returns the membership id. */
    function join(communityId: string, accountId: string, displayName: string, role: "owner" | "member" = "member") {
      const id = randomUUID();
      db.insert(membership).values({ id, communityId, accountId, displayName, role, createdAt: new Date() }).run();
      return id;
    }

    return {
      db,
      request,
      register,
      signIn,
      createCommunity,
      join,
      async close() {
        await app.close();
        database.close();
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}

export type FeatureTestApp = Awaited<ReturnType<typeof openFeatureTestApp>>;
