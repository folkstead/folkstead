import { randomBytes } from "node:crypto";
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
import { communities } from "./demo-communities.js";
import { seedDemoFaces } from "./demo-faces.js";
import type { DemoAdmission } from "./admission.js";
import { seedContent } from "./demo-content.js";
import { seedAccounts } from "./seed-accounts.js";
import { seedCommunity } from "./seed-community.js";
import * as platformSchema from "#platform/api/schema";
import { seedCelebration, seedProfileFields } from "./seed-profile-fields.js";

/** Every table, children before the rows they reference, so a reset never trips a foreign key. */
export const demoResetTables = [
  platformSchema.memberReminder,
  schema.pushJob, schema.dailyCheckInOccurrence, schema.dailyCheckIn, schema.quickInvitePushEvent, schema.chatPushEvent, schema.meetupPushEvent,
  schema.notificationPrompt, schema.notificationTest, schema.pushDevice, schema.pushIdentity, schema.notificationPreference, schema.notificationLimit,
  schema.directMessageReport, schema.directMutation, schema.directBlock, schema.directMute, schema.directReadPosition,
  schema.directMessageChange, schema.directMessageReaction, schema.directPollVote, schema.virtueCrewMessage, schema.directMessage, schema.directConversation,
  platformSchema.communityActivity, schema.staffAccessLog, schema.staffCommunityChange, schema.chatMessageReport, schema.meetupPhotoReport, schema.chatPhoto, schema.chatMutation, schema.chatChange, schema.chatReadPosition,
  schema.chatReaction, schema.chatPollVote, schema.chatMessageMention, schema.chatMessageMeetup, schema.chatMessageThread, schema.chatCelebration, schema.chatMessage, schema.chatFeedHead, schema.chatDailyRoundupSettings, schema.chatDailyTipSettings,
  schema.activityIdeaInterest, schema.activityIdea,
  schema.quickInviteInterest, schema.quickInviteMutation, schema.quickInvite,
  schema.meetupBallotMutation, schema.meetupBallotSelection, schema.meetupBallotResponse, schema.meetupBallotOption, schema.meetupBallot,
  schema.meetupWelcomeRequest, schema.meetupWelcomeOffer, schema.meetupChangeNotice, schema.meetupFeedback, schema.meetupTimeSuggestion, schema.meetupMutation,
  schema.meetupRsvp, schema.meetupAttendanceSharing, schema.meetupPhoto, schema.virtueCrewMeetup, schema.meetup, schema.threadOutcome, schema.replyMention, schema.threadMention, schema.reply, schema.thread,
  schema.meetupSeriesCancellation, schema.meetupSeriesRule, schema.virtueCrewMeetupSeries, schema.meetupSeries,
  schema.availableToCall, schema.accountUsualTimes, schema.accountDetails, schema.accountPhoto, schema.profileDateCelebration, schema.profileCelebrationConsent, schema.profileCelebrationSettings, schema.profileRequiredDismissal, schema.profileFieldChoice, schema.profileFieldOption, schema.profileDateGrant, schema.profileDateEntry, schema.profileDateField, schema.profileDateSection, schema.profileDateSettings,
  schema.communityHelp, schema.communityPages, platformSchema.communityLogo, schema.invitationEnrollment, schema.invitation, schema.virtueCrewIdentity,
  schema.communityPasswordReset, platformSchema.memberPhotoRemoval, platformSchema.memberPhoto, platformSchema.switchingPrompt, platformSchema.membership, platformSchema.community,
  schema.session, schema.account, platformSchema.passkey, schema.verification, platformSchema.user,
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
    return marker ? database.select().from(platformSchema.user).where(eq(platformSchema.user.id, marker.value)).get() : undefined;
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
  const photoDirectories = ["chat-photos", "profile-photos", "account-photos"].map((name) => resolve(dirname(config.databasePath), name));
  // Chat photos and profile photos live in one directory for each community; a demo reset removes them all, as it removes the rows that name them.
  async function removePhotos() {
    for (const photoDirectory of photoDirectories) {
      const stat = await lstat(photoDirectory).catch((error: unknown) => {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return undefined;
        throw error;
      });
      if (!stat) continue;
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("Demo photos must use ordinary directories");
      await rm(photoDirectory, { recursive: true, force: true });
    }
  }
  async function seed(reset: boolean) {
    const hashed = await passwordHash;
    let seededAccounts: ReadonlyMap<string, string> | undefined;
    const oldFiles = reset && await ordinaryLogoDirectory()
      ? (await readdir(logoDirectory)).filter((file) => file.endsWith(".webp") && z.uuid().safeParse(file.slice(0, -5)).success)
      : [];
    db.transaction((tx) => {
      if (!reset && identity("mary-b", tx)) {
        for (const example of communities) {
          const owner = demoPersonas.find(({ name }) => name === example.members[0]);
          const ownerId = owner && identity(owner.key, tx)?.id;
          if (!ownerId) continue;
          const { slug } = example.community;
          const matches = tx.select({ id: platformSchema.community.id }).from(platformSchema.community)
            .innerJoin(platformSchema.membership, and(eq(platformSchema.membership.communityId, platformSchema.community.id),
              eq(platformSchema.membership.accountId, ownerId), eq(platformSchema.membership.role, "owner"), isNull(platformSchema.membership.createOperationKey)))
            .where(or(eq(platformSchema.community.slug, slug), eq(platformSchema.community.slug, sql`${slug} || '-' || ${platformSchema.community.id}`))).all();
          for (const { id } of matches) seedProfileFields(tx, id, example);
        }
        return;
      }

      if (reset) {
        // Children first: foreign keys are enforced, and only some of these rows cascade.
        for (const table of demoResetTables) tx.delete(table).run();
      }
      const now = new Date();
      const accounts = seedAccounts(tx, now, hashed);
      seededAccounts = accounts;
      for (const example of communities) {
        const { id, members } = seedCommunity(tx, example, accounts, now);
        const fields = seedProfileFields(tx, id, example, members);
        seedContent(tx, now, id, members, fields, example.content);
        seedCelebration(tx, now, id, example, members, fields);
      }
    }, { behavior: "immediate" });
    if (reset) inbox?.messages.splice(0);
    if (reset) await removePhotos();
    // Faces are files, so they are stored once the rows exist; a missing face leaves the person with their initial.
    if (seededAccounts) await seedDemoFaces(db, config.databasePath, seededAccounts);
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
