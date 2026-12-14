import { randomUUID } from "node:crypto";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { usernameSchema } from "#contracts/account";
import { createCommunitySchema, displayNameSchema } from "#contracts/community";
import { comparableDisplayName, isPlaceholderEmail, placeholderEmail } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership, passkey, user } from "#platform/api/schema";
import { account, session } from "../db/schema/auth.js";
import { virtueCrewIdentity } from "../db/schema/virtue-crew-import.js";
import { writeChatHistory } from "./import-chat-history.js";
import { prepareMeetupHistory, writeMeetupHistory } from "./import-meetups.js";
import { importReport } from "./import-reconciliation.js";
import type { ImportIssue } from "./import-reconciliation.js";
import { prepareChatHistory } from "./prepare-chat-history.js";
import { fixtureInstant } from "./synthetic-fixtures.js";
import type { SyntheticCommunity, SyntheticMember, SyntheticReference } from "./synthetic-fixtures.js";
import { writeProfiles } from "./write-profiles.js";
import type { StagedProfiles } from "./write-profiles.js";
import { writeProtectedHistory } from "./write-protected-history.js";
import type { ProtectedWrite } from "./write-protected-history.js";

type ReadDatabase = Pick<Database, "select">;
type PreparedMember = Omit<SyntheticMember, "email"> & { emailKey: string | null };

const emailSchema = z.email();
const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
const normalizeEmail = (value: string) => value.trim().toLowerCase();

function validate(db: ReadDatabase, source: SyntheticCommunity) {
  const issues: ImportIssue[] = [];
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(source.slug) || !createCommunitySchema.shape.name.safeParse(source.name).success) {
    issues.push({ reason: "invalid-community" });
  }
  if (db.select({ id: community.id }).from(community).where(eq(community.slug, source.slug)).get()) {
    issues.push({ reason: "target-slug-exists" });
  }

  const operators = source.members.filter((member) => member.operator);
  if (operators.length !== 1) issues.push({ reason: operators.length === 0 ? "missing-operator" : "multiple-operators" });

  const reserved = db.select().from(virtueCrewIdentity).all();
  const usernames = new Set<string>();
  const emails = new Set(db.select({ email: user.email }).from(user).all().map(({ email }) => normalizeEmail(email)));
  const googleSubjects = new Set(db.select({ subject: account.accountId }).from(account)
    .where(eq(account.providerId, "google")).all().map(({ subject }) => subject));
  for (const row of reserved) {
    if (row.emailKey !== null) emails.add(row.emailKey);
    if (row.googleSubject !== null) googleSubjects.add(row.googleSubject);
  }
  const displayNames = new Set<string>();
  const memberIds = new Set<number>();
  const members: PreparedMember[] = [];
  for (const { email, ...member } of source.members) {
    const add = (reason: ImportIssue["reason"]) => issues.push(validId(member.id)
      ? { reason, source: { kind: "members", id: member.id } }
      : { reason });
    const username = usernameSchema.safeParse(member.username);
    const displayName = member.displayName.trim();
    const emailKey = email === null ? null : normalizeEmail(email);
    if (!validId(member.id) || !username.success || !displayNameSchema.safeParse(displayName).success
      || (emailKey !== null && (!emailSchema.safeParse(emailKey).success || isPlaceholderEmail(emailKey)))
      || (member.googleSubject !== null && !/^\S+$/.test(member.googleSubject))) add("invalid-member");
    if (member.operator && (!member.active || !member.admin)) add("invalid-operator");
    if (memberIds.has(member.id)) add("duplicate-member-id");
    memberIds.add(member.id);
    if (username.success) {
      if (usernames.has(username.data) || db.select({ id: user.id }).from(user).where(eq(user.username, username.data)).get()) {
        add("username-collision");
      }
      usernames.add(username.data);
      members.push({ ...member, username: username.data, displayName, emailKey });
    }
    if (emailKey !== null) {
      if (emails.has(emailKey)) add("email-collision");
      emails.add(emailKey);
    }
    if (member.googleSubject !== null) {
      if (googleSubjects.has(member.googleSubject)) add("google-subject-collision");
      googleSubjects.add(member.googleSubject);
    }
    const nameKey = comparableDisplayName(displayName);
    if (displayNames.has(nameKey)) add("display-name-collision");
    displayNames.add(nameKey);
  }

  const invalidReferences = new Set<SyntheticReference>();
  const referencesByKey = new Map<string, SyntheticReference>();
  for (const reference of source.references) {
    if (!validId(reference.id)) {
      issues.push({ reason: "invalid-reference" });
      invalidReferences.add(reference);
      continue;
    }
    const key = `${reference.kind}:${reference.id}`;
    const row = { kind: reference.kind, id: reference.id };
    if (reference.memberIds.length === 0) {
      issues.push({ reason: "invalid-reference", source: row });
      invalidReferences.add(reference);
    }
    const previous = referencesByKey.get(key);
    if (previous) {
      issues.push({ reason: "duplicate-reference", source: row });
      invalidReferences.add(previous);
      invalidReferences.add(reference);
    }
    referencesByKey.set(key, reference);
    if (reference.memberIds.some((id) => !memberIds.has(id))) {
      issues.push({ reason: "dangling-member-reference", source: row });
      invalidReferences.add(reference);
    }
  }
  return { issues, invalidReferences, members };
}

function reconcile(db: ReadDatabase, communityId: string, members: readonly PreparedMember[]) {
  const local = eq(membership.communityId, communityId);
  const communities = db.select({ id: community.id }).from(community).where(eq(community.id, communityId)).all();
  const memberships = db.select({ id: membership.id }).from(membership).where(local).all();
  const accounts = db.select({ id: user.id, username: user.username, status: user.status, email: user.email,
    emailVerified: user.emailVerified, emailFree: user.emailFree })
    .from(user).innerJoin(membership, eq(membership.accountId, user.id)).where(local).all();
  const mappings = db.select({ id: virtueCrewIdentity.sourceId }).from(virtueCrewIdentity)
    .where(eq(virtueCrewIdentity.communityId, communityId)).all();
  const credentials = db.select({ id: account.id }).from(account).innerJoin(membership, eq(membership.accountId, account.userId)).where(local).all();
  const passkeys = db.select({ id: passkey.id }).from(passkey).innerJoin(membership, eq(membership.accountId, passkey.userId)).where(local).all();
  const sessions = db.select({ id: session.id }).from(session).innerJoin(membership, eq(membership.accountId, session.userId)).where(local).all();
  const expectedUsernames = new Set(members.map(({ username }) => username));
  const locked = accounts.every((entry) => entry.status === "staged" && !entry.emailVerified && !entry.emailFree
    && entry.email === placeholderEmail(entry.id) && entry.username !== null && expectedUsernames.has(entry.username));
  return {
    communityId, locked,
    counts: { communities: communities.length, memberships: memberships.length, accounts: accounts.length, mappings: mappings.length,
      credentials: credentials.length + passkeys.length, sessions: sessions.length },
  };
}

class Rollback extends Error {
  constructor(readonly report: ReturnType<typeof importReport>) {
    super(report.outcome);
  }
}

interface StagedMedia {
  communityId: string;
  profiles?: Omit<StagedProfiles, "communityId"> | undefined;
  protection?: Omit<ProtectedWrite, "communityId"> | undefined;
}

/** Takes a built-in synthetic fixture and an isolated, already migrated destination. */
export function importIdentities(
  db: Pick<Database, "transaction">, source: SyntheticCommunity, mode: "commit" | "dry-run", media?: StagedMedia,
) {
  const memberIds = new Set(source.members.map(({ id }) => id));
  const history = source.meetupHistory && prepareMeetupHistory(source.meetupHistory, memberIds);
  const preparedProtection = media?.protection?.prepared;
  const chat = source.chatHistory && prepareChatHistory(source.chatHistory, memberIds, preparedProtection?.contentIds);
  const prepared = { history, chat, profiles: media?.profiles?.prepared, preparedProtection };
  if (prepared.profiles?.fatal || preparedProtection?.invalid) return importReport("refused", source, [], prepared);
  try {
    return db.transaction((tx) => {
      const { issues, invalidReferences, members } = validate(tx, source);
      if (issues.length > 0 || history?.duplicate || chat?.issues.length) {
        return importReport("refused", source, issues, { ...prepared, invalidReferences });
      }

      const communityId = media?.communityId ?? randomUUID();
      tx.insert(community).values({
        id: communityId, slug: source.slug, name: source.name.trim(), purpose: "Synthetic migration fixture",
        guidelines: "Fixture data for offline reconciliation", theme: "grove", createdAt: fixtureInstant,
      }).run();
      for (const member of members) {
        const accountId = randomUUID();
        const membershipId = randomUUID();
        tx.insert(user).values({
          id: accountId, name: member.displayName, username: member.username, email: placeholderEmail(accountId), status: "staged",
          createdAt: fixtureInstant, updatedAt: fixtureInstant,
        }).run();
        tx.insert(membership).values({
          id: membershipId, communityId, accountId, displayName: member.displayName,
          role: member.operator ? "owner" : member.admin ? "admin" : "member",
          status: member.active ? "active" : "suspended", createdAt: fixtureInstant,
        }).run();
        tx.insert(virtueCrewIdentity).values({
          communityId, sourceKind: "member", sourceId: member.id, membershipId,
          emailKey: member.emailKey, googleSubject: member.googleSubject,
        }).run();
      }

      const meetups = history && writeMeetupHistory(tx, communityId, history);
      const chatHistory = source.chatHistory && chat && writeChatHistory(tx, communityId, source.chatHistory, chat);
      const protectedHistory = media?.protection && writeProtectedHistory(tx, source.slug, { communityId, ...media.protection });
      const profiles = media?.profiles && writeProfiles(tx, { communityId, ...media.profiles });
      const checked = reconcile(tx, communityId, members);
      const evidence = { ...prepared, checked, checkedMeetups: meetups?.counts, checkedChat: chatHistory?.counts,
        checkedProfiles: profiles?.counts, checkedProtection: protectedHistory?.counts };
      const { counts } = checked;
      if (!checked.locked || counts.communities !== 1 || counts.accounts !== members.length || counts.memberships !== members.length
        || counts.mappings !== members.length || counts.credentials !== 0 || counts.sessions !== 0
        || meetups?.matches === false || chatHistory?.matches === false || protectedHistory?.matches === false || profiles?.matches === false) {
        throw new Rollback(importReport("refused", source, [{ reason: "destination-mismatch" }], evidence));
      }
      if (mode === "dry-run") throw new Rollback(importReport("dry-run", source, [], evidence));
      return importReport("committed", source, [], evidence);
    }, { behavior: "immediate" });
  } catch (error) {
    if (error instanceof Rollback) return error.report;
    if (error instanceof Sqlite.SqliteError) return importReport("refused", source, [{ reason: "destination-write-failed" }], prepared);
    throw error;
  }
}
