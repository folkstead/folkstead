import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Database } from "#platform/api";
import { memberPhoto } from "#platform/api/schema";
import {
  directBlock, directConversation, profileCelebrationConsent, profileCelebrationSettings, profileDateEntry, profileDateField,
  profileDateGrant, profileDateSection, profileDateSettings, profileFieldChoice, profileFieldOption, virtueCrewIdentity,
} from "../db/schema.js";
import type { PreparedProfiles, ProfileField } from "./prepare-profiles.js";
import { fixtureInstant } from "./synthetic-fixtures.js";
import { legacyMeetupAreas } from "./synthetic-profiles.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface StagedProfiles {
  communityId: string;
  prepared: PreparedProfiles;
  photoKeys: ReadonlyMap<number, string>;
}

type FieldDefinition = Pick<typeof profileDateField.$inferInsert, "name" | "type" | "format" | "sharing">;
const fields = {
  bio: { name: "About Me", type: "text", format: "multiline", sharing: "community-visible" },
  phone: { name: "Phone", type: "phone", format: "none", sharing: "selected-or-community" },
  email: { name: "Email", type: "email", format: "none", sharing: "selected-or-community" },
  areas: { name: "Meetup areas", type: "choice", format: "multiple", sharing: "community-visible" },
  sobriety: { name: "Sobriety date", type: "date", format: "full-date", sharing: "member-chooses" },
} satisfies Record<ProfileField, FieldDefinition>;

export function writeProfiles(tx: Transaction, { communityId, prepared, photoKeys }: StagedProfiles) {
  const scopedMembers = tx.select({ sourceId: virtueCrewIdentity.sourceId, membershipId: virtueCrewIdentity.membershipId })
    .from(virtueCrewIdentity).where(and(eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.sourceKind, "member"))).all();
  const membershipIds = new Map(scopedMembers.map(({ sourceId, membershipId }) => [sourceId, membershipId]));
  const member = (id: number) => {
    const membershipId = membershipIds.get(id);
    if (membershipId === undefined) throw new Error("Missing imported profile membership");
    return membershipId;
  };

  const sectionId = randomUUID();
  const fieldIds: Record<ProfileField, string> = { bio: randomUUID(), phone: randomUUID(), email: randomUUID(), areas: randomUUID(), sobriety: randomUUID() };
  tx.insert(profileDateSettings).values({ communityId, revision: 1 }).run();
  tx.insert(profileDateSection).values({ id: sectionId, communityId, name: "Profile", icon: "info", position: 0 }).run();
  tx.insert(profileDateField).values([
    { id: fieldIds.bio, ...fields.bio }, { id: fieldIds.phone, ...fields.phone }, { id: fieldIds.email, ...fields.email },
    { id: fieldIds.areas, ...fields.areas }, { id: fieldIds.sobriety, ...fields.sobriety },
  ].map((field, position) => ({ ...field, communityId, sectionId, position, helpText: "", archived: false }))).run();
  const options = legacyMeetupAreas.map((label, position) => ({ label, position, id: randomUUID(), communityId, fieldId: fieldIds.areas }));
  tx.insert(profileFieldOption).values(options).run();
  const optionIds = new Map<string, string>(options.map(({ label, id }) => [label, id]));

  for (const { field, memberId, value, shared } of prepared.entries) {
    tx.insert(profileDateEntry).values({ communityId, fieldId: fieldIds[field], membershipId: member(memberId), value, shared, version: 1 }).run();
  }
  for (const { label, memberId } of prepared.choices) {
    const optionId = optionIds.get(label);
    if (optionId === undefined) throw new Error("Missing imported profile choice");
    tx.insert(profileFieldChoice).values({ communityId, fieldId: fieldIds.areas, membershipId: member(memberId), optionId }).run();
  }
  for (const { field, ownerId, memberId } of prepared.grants) {
    tx.insert(profileDateGrant).values({ communityId, fieldId: fieldIds[field], membershipId: member(ownerId), recipientId: member(memberId) }).run();
  }
  tx.insert(profileCelebrationSettings).values({ communityId, fieldId: fieldIds.sobriety }).run();
  for (const id of prepared.consents) {
    tx.insert(profileCelebrationConsent).values({
      communityId, fieldId: fieldIds.sobriety, membershipId: member(id), consentedAt: fixtureInstant,
    }).run();
  }

  const rows = (table: SQLiteTable & { communityId: SQLiteColumn }) =>
    tx.select({ value: count() }).from(table).where(eq(table.communityId, communityId)).get()?.value ?? 0;
  const historyConversations = rows(directConversation);
  let addedConversations = 0;
  for (const { ownerId, memberId } of prepared.blocks) {
    const blockerId = member(ownerId);
    const peerId = member(memberId);
    const [lowMemberId, highMemberId] = blockerId < peerId ? [blockerId, peerId] : [peerId, blockerId];
    const pair = tx.select({ id: directConversation.id }).from(directConversation).where(and(
      eq(directConversation.communityId, communityId), eq(directConversation.lowMemberId, lowMemberId), eq(directConversation.highMemberId, highMemberId),
    )).get();
    const conversationId = pair?.id ?? randomUUID();
    if (!pair) {
      tx.insert(directConversation).values({
        id: conversationId, communityId, lowMemberId, highMemberId, createdById: blockerId, createOperationKey: conversationId,
        createFingerprint: "synthetic-import", createdAt: fixtureInstant, lastActivityAt: fixtureInstant,
      }).run();
      addedConversations++;
    }
    tx.insert(directBlock).values({ communityId, conversationId, blockerId, createdAt: fixtureInstant }).run();
  }
  for (const { memberId, fingerprint } of prepared.photos) {
    const storageKey = photoKeys.get(memberId);
    if (!storageKey) throw new Error("Missing staged profile photo");
    tx.insert(memberPhoto).values({
      communityId, membershipId: member(memberId), storageKey, operationKey: storageKey, fingerprint, updatedAt: fixtureInstant,
    }).run();
  }

  const directConversations = rows(directConversation);
  const counts = {
    profileFields: rows(profileDateField), profileOptions: rows(profileFieldOption),
    profileEntries: rows(profileDateEntry), profileChoices: rows(profileFieldChoice), contactGrants: rows(profileDateGrant),
    celebrationConsents: rows(profileCelebrationConsent), profileBlocks: rows(directBlock), profilePhotos: rows(memberPhoto),
    blockOnlyConversations: directConversations - historyConversations, directConversations,
  };
  return {
    counts,
    matches: counts.profileFields === Object.keys(fields).length && counts.profileOptions === legacyMeetupAreas.length
      && counts.profileEntries === prepared.entries.length && counts.profileChoices === prepared.choices.length
      && counts.contactGrants === prepared.grants.length && counts.celebrationConsents === prepared.consents.length
      && counts.profileBlocks === prepared.blocks.length && counts.profilePhotos === prepared.photos.length
      && counts.blockOnlyConversations === addedConversations,
  };
}

export type ProfileDestinationCounts = ReturnType<typeof writeProfiles>["counts"];
