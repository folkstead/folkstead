import { randomBytes, randomUUID } from "node:crypto";
import { lstat, readdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { hashPassword } from "better-auth/crypto";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { PlatformAuth } from "../auth/auth.js";
import type { AppConfig } from "../config.js";
import type { AppDatabase } from "../db/database.js";
import * as schema from "../db/schema.js";
import type { TestInbox } from "../mail/mail.service.js";
import { demoPersonas, demoPersonaSchema } from "../../../../libs/contracts/src/demo.js";
import type { DemoPersona } from "../../../../libs/contracts/src/demo.js";
import { communities, demoUsualTimes, people } from "./demo-communities.js";
import type { ChoiceExample, DemoCommunity } from "./demo-communities.js";
import type { DemoAdmission } from "./admission.js";
import { demoTimeZone, seedContent } from "./demo-content.js";
import type { SeededDateField } from "./demo-content.js";

/** Every table, children before the rows they reference, so a reset never trips a foreign key. */
export const demoResetTables = [
  schema.directMessageReport, schema.directMutation, schema.directBlock, schema.directMute, schema.directReadPosition,
  schema.directMessageChange, schema.directMessageReaction, schema.directMessage, schema.directConversation,
  schema.staffAccessLog, schema.chatMessageReport, schema.chatPhoto, schema.chatModerationAction, schema.chatMutation, schema.chatChange, schema.chatReadPosition,
  schema.chatReaction, schema.chatMessageMention, schema.chatMessageMeetup, schema.chatMessageThread, schema.chatMessage, schema.chatFeedHead,
  schema.meetupBallotMutation, schema.meetupBallotSelection, schema.meetupBallotResponse, schema.meetupBallotOption, schema.meetupBallot,
  schema.meetupChangeNotice, schema.meetupFeedback, schema.meetupMutation, schema.meetupRsvp, schema.meetup, schema.threadOutcome, schema.replyMention, schema.threadMention, schema.reply, schema.thread,
  schema.accountUsualTimes, schema.profileRequiredDismissal, schema.profileFieldChoice, schema.profileFieldOption, schema.profileDateGrant, schema.profileDateEntry, schema.profileDateField, schema.profileDateSection, schema.profileDateSettings,
  schema.communityLogo, schema.invitation, schema.membership, schema.community,
  schema.session, schema.account, schema.verification, schema.user,
];

export function mountDemo(server: ReturnType<typeof express>, config: AppConfig, db: AppDatabase, auth: PlatformAuth, inbox: TestInbox | undefined, admission: DemoAdmission | undefined) {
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
  function identity(persona: DemoPersona, database: Pick<AppDatabase, "select"> = db) {
    const marker = database.select().from(schema.verification).where(eq(schema.verification.identifier, "demo:" + persona)).get();
    return marker ? database.select().from(schema.user).where(eq(schema.user.id, marker.value)).get() : undefined;
  }
  router.get("/", (_request, response) => response.json({ seeded: demoPersonas.every(({ key }) => Boolean(identity(key))) }));
  const logoDirectory = resolve(dirname(config.databasePath), "logos");
  async function ordinaryLogoDirectory() {
    const stat = await lstat(logoDirectory).catch((error: unknown) => {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return undefined;
      throw error;
    });
    if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) throw new Error("Demo logos must use an ordinary directory");
    return Boolean(stat);
  }
  const photoDirectory = resolve(dirname(config.databasePath), "chat-photos");
  // Chat photos live in one directory for each community; a demo reset removes them all, as it removes the rows that name them.
  async function removePhotos() {
    const stat = await lstat(photoDirectory).catch((error: unknown) => {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return undefined;
      throw error;
    });
    if (!stat) return;
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("Demo chat photos must use an ordinary directory");
    await rm(photoDirectory, { recursive: true, force: true });
  }
  async function seed(reset: boolean) {
    const hashed = await passwordHash;
    const oldFiles = reset && await ordinaryLogoDirectory()
      ? (await readdir(logoDirectory)).filter((file) => file.endsWith(".webp") && z.uuid().safeParse(file.slice(0, -5)).success)
      : [];
    db.transaction((tx) => {
      function seedDates(communityId: string, { mainDates, nestedDate, choices = [], about }: DemoCommunity, members: ReadonlyMap<string, string> = new Map()) {
        const seeded = new Map<string, SeededDateField>();
        const result = tx.insert(schema.profileDateSettings).values({ communityId, revision: 1 })
          .onConflictDoNothing({ target: schema.profileDateSettings.communityId }).run();
        if (!result.changes) return seeded;
        const datesSectionId = randomUUID();
        if (mainDates.length || choices.length) tx.insert(schema.profileDateSection).values({ id: datesSectionId, communityId, name: "Dates", position: 0 }).run();
        const rows = mainDates.map((field, position) => ({
          ...field, id: randomUUID(), communityId, sectionId: datesSectionId, type: "date" as const, sharing: field.sharing ?? "selected-or-community", helpText: "", archived: false, position,
        }));
        if (rows.length) tx.insert(schema.profileDateField).values(rows).run();
        for (const { name, id, format, sharing = "selected-or-community" } of rows) seeded.set(name, { id, format, sharing });
        function seedField(sectionId: string, position: number, field: Pick<typeof schema.profileDateField.$inferInsert, "type" | "format" | "name" | "helpText">) {
          const fieldId = randomUUID();
          tx.insert(schema.profileDateField).values({ ...field, id: fieldId, communityId, sectionId, archived: false, sharing: "community-visible", position }).run();
          return fieldId;
        }
        function seedEntry(fieldId: string, displayName: string, shared: boolean, value: string | null) {
          const membershipId = members.get(displayName);
          if (membershipId) tx.insert(schema.profileDateEntry).values({ communityId, membershipId, fieldId, value, shared, version: 1 }).run();
          return membershipId;
        }
        function seedChoice(sectionId: string, position: number, choice: ChoiceExample) {
          const fieldId = seedField(sectionId, position, { type: "choice", name: choice.name, helpText: choice.helpText, format: choice.selection });
          const optionIds = new Map(choice.options.map((label) => [label, randomUUID()]));
          for (const [optionPosition, [label, id]] of [...optionIds].entries()) {
            tx.insert(schema.profileFieldOption).values({ id, communityId, fieldId, label, position: optionPosition }).run();
          }
          for (const [displayName, pick] of Object.entries(choice.picks)) {
            const membershipId = seedEntry(fieldId, displayName, pick.shared, null);
            if (!membershipId) continue;
            for (const label of pick.options) {
              const optionId = optionIds.get(label);
              if (optionId) tx.insert(schema.profileFieldChoice).values({ communityId, membershipId, fieldId, optionId }).run();
            }
          }
        }
        choices.forEach((choice, index) => seedChoice(datesSectionId, mainDates.length + index, choice));
        let sections = mainDates.length || choices.length ? 1 : 0;
        if (about) {
          const aboutId = randomUUID();
          tx.insert(schema.profileDateSection).values({ id: aboutId, communityId, name: "About", icon: "info", position: sections++ }).run();
          let position = 0;
          for (const text of about.texts) {
            const fieldId = seedField(aboutId, position++, { type: "text", name: text.name, helpText: text.helpText, format: text.format });
            for (const [displayName, { value, shared }] of Object.entries(text.values)) seedEntry(fieldId, displayName, shared, value);
          }
          for (const link of about.links) {
            const fieldId = seedField(aboutId, position++, { type: "link", name: link.name, helpText: link.helpText, format: "https" });
            for (const [displayName, { value, shared }] of Object.entries(link.values)) seedEntry(fieldId, displayName, shared, value);
          }
          for (const choice of about.choices) seedChoice(aboutId, position++, choice);
        }
        if (nestedDate) {
          const sectionId = randomUUID();
          const subsectionId = randomUUID();
          tx.insert(schema.profileDateSection).values({ id: sectionId, communityId, name: nestedDate.section, icon: nestedDate.icon, position: sections++ }).run();
          tx.insert(schema.profileDateSection).values({ id: subsectionId, communityId, parentId: sectionId, name: nestedDate.subsection, position: 0 }).run();
          const nestedId = randomUUID();
          tx.insert(schema.profileDateField).values({ ...nestedDate.field, id: nestedId, communityId, sectionId: subsectionId, type: "date" as const, sharing: nestedDate.field.sharing ?? "selected-or-community",
            helpText: "", archived: false, position: 0 }).run();
          const { name, format, sharing = "selected-or-community" } = nestedDate.field;
          seeded.set(name, { id: nestedId, format, sharing });
        }
        return seeded;
      }

      if (!reset && identity("mary-b", tx)) {
        for (const example of communities) {
          const owner = demoPersonas.find(({ name }) => name === example.members[0]);
          const ownerId = owner && identity(owner.key, tx)?.id;
          if (!ownerId) continue;
          const { slug } = example.community;
          const matches = tx.select({ id: schema.community.id }).from(schema.community)
            .innerJoin(schema.membership, and(eq(schema.membership.communityId, schema.community.id),
              eq(schema.membership.accountId, ownerId), eq(schema.membership.role, "owner"), isNull(schema.membership.createOperationKey)))
            .where(or(eq(schema.community.slug, slug), eq(schema.community.slug, sql`${slug} || '-' || ${schema.community.id}`))).all();
          for (const { id } of matches) seedDates(id, example);
        }
        return;
      }

      if (reset) {
        // Children first: foreign keys are enforced, and only some of these rows cascade.
        for (const table of demoResetTables) tx.delete(table).run();
      }
      const now = new Date();
      // Display name to platform user. Every person keeps the same name in each community they join.
      const accounts = new Map<string, string>();
      for (const [index, name] of people.entries()) {
        const id = randomUUID();
        accounts.set(name, id);
        const persona = demoPersonas.find((candidate) => candidate.name === name);
        const preferredEmail = persona ? persona.key + "@demo.example.test" : undefined;
        // Only personas can sign in. The rest are verified, credential-free directory members.
        const email = preferredEmail && !tx.select().from(schema.user).where(eq(schema.user.email, preferredEmail)).get()
          ? preferredEmail : (persona ? persona.key : "neighbor") + "+" + id + "@demo.example.test";
        tx.insert(schema.user).values({ id, name, email, emailVerified: true, createdAt: now, updatedAt: now }).run();
        const usualTimes = demoUsualTimes(index);
        if (usualTimes) tx.insert(schema.accountUsualTimes).values({ accountId: id, slots: JSON.stringify(usualTimes), checkedAt: now }).run();
        if (!persona) continue;
        tx.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hashed, createdAt: now, updatedAt: now }).run();
        tx.insert(schema.verification).values({ id: randomUUID(), identifier: "demo:" + persona.key, value: id, expiresAt: new Date("2099-01-01"), createdAt: now, updatedAt: now }).run();
      }
      const joinedAt = new Date(now.getTime() - 60 * 24 * 3_600_000);
      for (const example of communities) {
        const id = randomUUID();
        const preferred = example.community.slug;
        const slug = tx.select().from(schema.community).where(eq(schema.community.slug, preferred)).get() ? preferred + "-" + id : preferred;
        tx.insert(schema.community).values({ ...example.community, id, slug, timeZone: demoTimeZone, createdAt: joinedAt }).run();
        // Display name to membership, for the members who can take part. A suspended member is added after them.
        const members = new Map<string, string>();
        function join(name: string, role: "owner" | "member", access: Pick<typeof schema.membership.$inferInsert, "status" | "accessVersion"> = {}) {
          const accountId = accounts.get(name);
          if (!accountId) throw new Error("Unknown demo person " + name);
          const membershipId = randomUUID();
          tx.insert(schema.membership).values({ id: membershipId, communityId: id, accountId, displayName: name, role, createdAt: joinedAt, ...access }).run();
          if (!access.status) members.set(name, membershipId);
        }
        example.members.forEach((name, index) => join(name, index === 0 ? "owner" : "member"));
        if (example.suspended) join(example.suspended, "member", { status: "suspended", accessVersion: 1 });
        seedContent(tx, now, id, members, seedDates(id, example, members), example.content);
      }
    }, { behavior: "immediate" });
    if (reset) inbox?.messages.splice(0);
    if (reset) await removePhotos();
    for (const file of oldFiles) {
      await ordinaryLogoDirectory();
      await rm(resolve(logoDirectory, file), { force: true });
    }
  }
  function action(handler: (request: Request, response: Response) => Promise<void>) {
    return async (request: Request, response: Response) => {
      const end = admission?.begin(request);
      try { await handler(request, response); } finally { end?.(); }
    };
  }
  // Seed and reset rewrite every table and delete logo files, so they run with sole access.
  function alone(request: Request, task: () => Promise<void>) { return admission ? admission.exclusive(request, task) : task(); }
  router.post("/seed", action(async (request, response) => { await alone(request, () => seed(false)); response.json({ seeded: true }); }));
  router.post("/reset", action(async (request, response) => { await alone(request, () => seed(true)); response.json({ seeded: true }); }));
  router.post("/enter/:persona", action(async (request, response) => {
    const parsed = demoPersonaSchema.safeParse(request.params.persona);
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
