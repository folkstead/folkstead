import { randomBytes, randomUUID } from "node:crypto";
import { lstat, readdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { PlatformAuth } from "../auth/auth.js";
import type { AppConfig } from "../config.js";
import type { AppDatabase } from "../db/database.js";
import * as schema from "../db/schema.js";
import type { LocalInbox } from "../mail/mail.service.js";

const personas = ["alex", "blair", "casey"] as const;
const personaSchema = z.enum(personas);

export function mountDemo(server: ReturnType<typeof express>, config: AppConfig, db: AppDatabase, auth: PlatformAuth, inbox: LocalInbox | undefined, begin: ((request: Request) => () => void) | undefined) {
  if (!config.local || !config.demo) return;
  const password = randomBytes(48).toString("base64url");
  const passwordHash = hashPassword(password);
  const router = express.Router();
  router.use((request, response, next) => {
    if (request.socket.remoteAddress !== "127.0.0.1" || request.get("sec-fetch-site") === "cross-site") {
      response.sendStatus(404);
      return;
    }
    next();
  });
  function identity(persona: typeof personas[number]) {
    const marker = db.select().from(schema.verification).where(eq(schema.verification.identifier, "demo:" + persona)).get();
    return marker ? db.select().from(schema.user).where(eq(schema.user.id, marker.value)).get() : undefined;
  }
  router.get("/", (_request, response) => response.json({ seeded: personas.every((persona) => Boolean(identity(persona))) }));
  const logoDirectory = resolve(dirname(config.databasePath), "logos");
  async function ordinaryLogoDirectory() {
    const stat = await lstat(logoDirectory).catch((error: unknown) => {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return undefined;
      throw error;
    });
    if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) throw new Error("Demo logos must use an ordinary directory");
    return Boolean(stat);
  }
  async function seed(reset: boolean) {
    const hashed = await passwordHash;
    const oldFiles = reset && await ordinaryLogoDirectory()
      ? (await readdir(logoDirectory)).filter((file) => file.endsWith(".webp") && z.uuid().safeParse(file.slice(0, -5)).success)
      : [];
    db.transaction((tx) => {
      if (!reset && identity("alex")) return;

      if (reset) {
        for (const table of [schema.meetupMutation, schema.meetupRsvp, schema.meetup, schema.reply, schema.thread,
          schema.communityLogo, schema.invitation, schema.membership, schema.community,
          schema.session, schema.account, schema.verification, schema.user]) tx.delete(table).run();
      }
      const now = new Date();
      const ids = { alex: randomUUID(), blair: randomUUID(), casey: randomUUID() };
      for (const persona of personas) {
        const id = ids[persona];
        const name = persona.charAt(0).toUpperCase() + persona.slice(1);
        const preferredEmail = persona + "@demo.example.test";
        const email = tx.select().from(schema.user).where(eq(schema.user.email, preferredEmail)).get()
          ? persona + "+" + id + "@demo.example.test" : preferredEmail;
        tx.insert(schema.user).values({ id, name, email, emailVerified: true, createdAt: now, updatedAt: now }).run();
        tx.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hashed, createdAt: now, updatedAt: now }).run();
        tx.insert(schema.verification).values({ id: randomUUID(), identifier: "demo:" + persona, value: id, expiresAt: new Date("2099-01-01"), createdAt: now, updatedAt: now }).run();
      }
      const a = randomUUID();
      const b = randomUUID();
      function slug(preferred: string, id: string) {
        return tx.select().from(schema.community).where(eq(schema.community.slug, preferred)).get() ? preferred + "-" + id : preferred;
      }
      tx.insert(schema.community).values([
        { id: a, slug: slug("the-sunday-table", a), name: "The Sunday Table", purpose: "Good food and shared stories.", guidelines: "Respect each other’s privacy.", theme: "grove", createdAt: now },
        { id: b, slug: slug("trail-companions", b), name: "Trail Companions", purpose: "Explore nearby paths together.", guidelines: "Look after one another.", theme: "clay", createdAt: now },
      ]).run();
      tx.insert(schema.membership).values([
        { id: randomUUID(), communityId: a, accountId: ids.alex, displayName: "Alex", role: "owner", createdAt: now },
        { id: randomUUID(), communityId: a, accountId: ids.casey, displayName: "Casey", role: "member", createdAt: now },
        { id: randomUUID(), communityId: b, accountId: ids.blair, displayName: "Blair", role: "owner", createdAt: now },
        { id: randomUUID(), communityId: b, accountId: ids.alex, displayName: "A. Rivers", role: "member", createdAt: now },
      ]).run();

    }, { behavior: "immediate" });
    if (reset) inbox?.messages.splice(0);
    for (const file of oldFiles) {
      await ordinaryLogoDirectory();
      await rm(resolve(logoDirectory, file), { force: true });
    }
  }
  function action(handler: (request: Request, response: Response) => Promise<void>) {
    return async (request: Request, response: Response) => {
      const end = begin?.(request);
      try { await handler(request, response); } finally { end?.(); }
    };
  }
  router.post("/seed", action(async (_request, response) => { await seed(false); response.json({ seeded: true }); }));
  router.post("/reset", action(async (_request, response) => { await seed(true); response.json({ seeded: true }); }));
  router.post("/enter/:persona", action(async (request, response) => {
    const parsed = personaSchema.safeParse(request.params.persona);
    const selected = parsed.success ? identity(parsed.data) : undefined;
    if (!selected) { response.sendStatus(404); return; }
    db.update(schema.account).set({ password: await passwordHash, updatedAt: new Date() }).where(and(
      eq(schema.account.userId, selected.id), eq(schema.account.providerId, "credential"),
    )).run();
    const result = await auth.api.signInEmail({ body: { email: selected.email, password }, asResponse: true });
    for (const cookie of result.headers.getSetCookie()) response.append("Set-Cookie", cookie);
    if (!result.ok) { response.sendStatus(result.status); return; }
    response.json({ entered: true });
  }));
  server.use("/api/dev/demo", router);
}
