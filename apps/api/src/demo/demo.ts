import { randomBytes, randomUUID } from "node:crypto";
import { lstat, readdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { PlatformAuth } from "../auth/auth.js";
import type { AppConfig } from "../config.js";
import type { AppDatabase } from "../db/database.js";
import * as schema from "../db/schema.js";
import type { TestInbox } from "../mail/mail.service.js";

const personas = ["alex", "blair", "casey"] as const;
const personaSchema = z.enum(personas);

type DateExample = Pick<typeof schema.profileDateField.$inferInsert, "name" | "format">;
type DemoCommunity = {
  community: Pick<typeof schema.community.$inferInsert, "slug" | "name" | "purpose" | "guidelines" | "theme">;
  owner: typeof personas[number];
  companion: typeof personas[number];
  companionName: string;
  mainDates: DateExample[];
  /** Directory-only members (verified, no credentials) so the member picker has people to search and tell apart. */
  neighbors?: string[];
  nestedDate?: { section: string; icon: typeof schema.profileDateSection.$inferInsert["icon"]; subsection: string; field: DateExample };
};

const examples: DemoCommunity[] = [
  {
    community: { slug: "the-sunday-table", name: "The Sunday Table", purpose: "Good food and shared stories.", guidelines: "Respect each other’s privacy.", theme: "grove" },
    owner: "alex", companion: "casey", companionName: "Casey",
    mainDates: [{ name: "Birthday", format: "month-day" }, { name: "Joined the Table", format: "full-date" }],
    neighbors: ["Dana", "Eli", "Farah", "Gus", "Hana", "Imani", "Jo", "Jo P.", "Bartholomew Featherstonehaugh-Montgomery of Little Wickham"],
  },
  {
    community: { slug: "trail-companions", name: "Trail Companions", purpose: "Explore nearby paths together.", guidelines: "Look after one another.", theme: "clay" },
    owner: "blair", companion: "alex", companionName: "A. Rivers",
    mainDates: [{ name: "First Hike", format: "full-date" }],
    nestedDate: { section: "Trail milestones", icon: "flag", subsection: "Traditions", field: { name: "Trail Anniversary", format: "month-day" } },
  },
];

function personaName(persona: typeof personas[number]) {
  return persona.charAt(0).toUpperCase() + persona.slice(1);
}

export function mountDemo(server: ReturnType<typeof express>, config: AppConfig, db: AppDatabase, auth: PlatformAuth, inbox: TestInbox | undefined, begin: ((request: Request) => () => void) | undefined) {
  // Local demos and the operator-enabled hosted demo (see config.ts) only.
  if (!config.demo) return;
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
  function identity(persona: typeof personas[number], database: Pick<AppDatabase, "select"> = db) {
    const marker = database.select().from(schema.verification).where(eq(schema.verification.identifier, "demo:" + persona)).get();
    return marker ? database.select().from(schema.user).where(eq(schema.user.id, marker.value)).get() : undefined;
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
      function seedDates(communityId: string, { mainDates, nestedDate }: DemoCommunity) {
        const result = tx.insert(schema.profileDateSettings).values({ communityId, revision: 1 })
          .onConflictDoNothing({ target: schema.profileDateSettings.communityId }).run();
        if (!result.changes) return;
        const rows = mainDates.map((field, position) => ({
          ...field, id: randomUUID(), communityId, helpText: "", archived: false, position,
        }));
        tx.insert(schema.profileDateField).values(rows).run();
        if (nestedDate) {
          const sectionId = randomUUID();
          const subsectionId = randomUUID();
          tx.insert(schema.profileDateSection).values({ id: sectionId, communityId, name: nestedDate.section, icon: nestedDate.icon, position: 0 }).run();
          tx.insert(schema.profileDateSection).values({ id: subsectionId, communityId, parentId: sectionId, name: nestedDate.subsection, position: 0 }).run();
          tx.insert(schema.profileDateField).values({ ...nestedDate.field, id: randomUUID(), communityId, sectionId: subsectionId,
            helpText: "", archived: false, position: 0 }).run();
        }
      }

      const existingAlex = !reset && identity("alex", tx);
      if (existingAlex) {
        const ids = { alex: existingAlex.id, blair: identity("blair", tx)?.id, casey: identity("casey", tx)?.id };
        const companion = alias(schema.membership, "demo_companion");
        for (const example of examples) {
          const ownerId = ids[example.owner];
          const companionId = ids[example.companion];
          if (!ownerId || !companionId) continue;
          const { slug } = example.community;
          const matches = tx.select({ id: schema.community.id }).from(schema.community)
            .innerJoin(schema.membership, and(eq(schema.membership.communityId, schema.community.id),
              eq(schema.membership.accountId, ownerId), eq(schema.membership.role, "owner"), isNull(schema.membership.createOperationKey)))
            .innerJoin(companion, and(eq(companion.communityId, schema.community.id), eq(companion.accountId, companionId), eq(companion.role, "member")))
            .where(or(eq(schema.community.slug, slug), eq(schema.community.slug, sql`${slug} || '-' || ${schema.community.id}`))).all();
          for (const { id } of matches) seedDates(id, example);
        }
        return;
      }

      if (reset) {
        for (const table of [schema.chatModerationAction, schema.chatMutation, schema.chatChange, schema.chatReadPosition,
          schema.chatReaction, schema.chatMessageMeetup, schema.chatMessageThread, schema.chatMessage, schema.chatFeedHead,
          schema.meetupChangeNotice, schema.meetupMutation, schema.meetupRsvp, schema.meetup, schema.threadOutcome, schema.reply, schema.thread,
          schema.communityLogo, schema.invitation, schema.membership, schema.community,
          schema.session, schema.account, schema.verification, schema.user]) tx.delete(table).run();
      }
      const now = new Date();
      const ids = { alex: randomUUID(), blair: randomUUID(), casey: randomUUID() };
      for (const persona of personas) {
        const id = ids[persona];
        const name = personaName(persona);
        const preferredEmail = persona + "@demo.example.test";
        const email = tx.select().from(schema.user).where(eq(schema.user.email, preferredEmail)).get()
          ? persona + "+" + id + "@demo.example.test" : preferredEmail;
        tx.insert(schema.user).values({ id, name, email, emailVerified: true, createdAt: now, updatedAt: now }).run();
        tx.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hashed, createdAt: now, updatedAt: now }).run();
        tx.insert(schema.verification).values({ id: randomUUID(), identifier: "demo:" + persona, value: id, expiresAt: new Date("2099-01-01"), createdAt: now, updatedAt: now }).run();
      }
      for (const example of examples) {
        const id = randomUUID();
        const preferred = example.community.slug;
        const slug = tx.select().from(schema.community).where(eq(schema.community.slug, preferred)).get() ? preferred + "-" + id : preferred;
        tx.insert(schema.community).values({ ...example.community, id, slug, createdAt: now }).run();
        tx.insert(schema.membership).values([
          { id: randomUUID(), communityId: id, accountId: ids[example.owner], displayName: personaName(example.owner), role: "owner", createdAt: now },
          { id: randomUUID(), communityId: id, accountId: ids[example.companion], displayName: example.companionName, role: "member", createdAt: now },
        ]).run();
        for (const displayName of example.neighbors ?? []) {
          const neighborId = randomUUID();
          tx.insert(schema.user).values({
            id: neighborId, name: displayName, email: "neighbor+" + neighborId + "@demo.example.test", emailVerified: true,
            createdAt: now, updatedAt: now,
          }).run();
          tx.insert(schema.membership).values({
            id: randomUUID(), communityId: id, accountId: neighborId, displayName, role: "member", createdAt: now,
          }).run();
        }
        seedDates(id, example);
      }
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
