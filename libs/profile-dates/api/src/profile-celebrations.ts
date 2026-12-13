import { Injectable, Module } from "@nestjs/common";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import type { CelebrationSettings, ProfileDateSettings } from "#profile-dates/contracts";
import type { Database, FeatureRow } from "#platform/api";
import { activeCommunityMember, featureChosen } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { profileCelebrationConsent, profileCelebrationSettings, profileDateEntry, profileDateField } from "./schema.js";
import type { Transaction } from "./profile-date-grants.js";

type ReadDatabase = Pick<Database, "select">;

/**
 * A change that could make a celebration due is announced here after it commits: the owner's chosen field, a member's consent, any
 * date entry, or the layout. A saved feature switch re-arms the scheduled-post timer itself. The celebration source (`CelebrationPosts`) listens and re-arms its timer.
 */
@Injectable()
export class ProfileCelebrationChanges {
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Never throws: callers run it after a commit, and a listener failing must not turn a saved change into an error. */
  notify() {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        console.error("A Folkstead celebration change listener failed.");
      }
    }
  }
}

/** One shared instance for the service that saves and the source that listens: import this module in both. */
@Module({ providers: [ProfileCelebrationChanges], exports: [ProfileCelebrationChanges] })
export class ProfileCelebrationChangesModule {}

export interface CelebrationValues { fieldId: string | null }

/** The active full-date Date fields an owner can choose, in layout order: sections, then each section's subsections. */
export function eligibleCelebrationFields({ fields, layout }: ProfileDateSettings): CelebrationSettings["fields"] {
  const dates = new Map(fields.flatMap((field) => field.type === "date" && field.format === "full-date" && !field.archived
    ? [[field.id, { id: field.id, name: field.name }] as const] : []));
  const ordered: CelebrationSettings["fields"] = [];
  const place = (fieldIds: string[]) => {
    for (const id of fieldIds) {
      const field = dates.get(id);
      if (field) ordered.push(field);
    }
  };
  for (const section of layout.sections) {
    place(section.fieldIds);
    for (const subsection of section.subsections) place(subsection.fieldIds);
  }
  return ordered;
}

/** No row means no field. Whether celebrations post is the `celebrations` feature, not this. */
export function readCelebrationValues(db: ReadDatabase, communityId: string): CelebrationValues {
  const row = db.select({ fieldId: profileCelebrationSettings.fieldId })
    .from(profileCelebrationSettings).where(eq(profileCelebrationSettings.communityId, communityId)).get();
  return row ?? { fieldId: null };
}

export function writeCelebrationValues(tx: Transaction, communityId: string, { fieldId }: CelebrationValues) {
  tx.insert(profileCelebrationSettings).values({ communityId, fieldId })
    .onConflictDoUpdate({ target: profileCelebrationSettings.communityId, set: { fieldId } }).run();
}

/** Every consent for a field goes with the field being chosen, changed, or archived, so choosing it again celebrates nobody. */
export function deleteFieldConsents(tx: Transaction, communityId: string, fieldId: string) {
  tx.delete(profileCelebrationConsent).where(and(
    eq(profileCelebrationConsent.communityId, communityId), eq(profileCelebrationConsent.fieldId, fieldId),
  )).run();
}

export function hasCelebrationConsent(db: ReadDatabase, communityId: string, membershipId: string, fieldId: string) {
  return db.select({ fieldId: profileCelebrationConsent.fieldId }).from(profileCelebrationConsent).where(and(
    eq(profileCelebrationConsent.communityId, communityId), eq(profileCelebrationConsent.membershipId, membershipId),
    eq(profileCelebrationConsent.fieldId, fieldId),
  )).get() !== undefined;
}

export interface CelebrationCandidate {
  communityId: string;
  /** The community's switch columns, so the post can check Chat's switch at no cost. */
  features: FeatureRow;
  timeZone: string;
  membershipId: string;
  fieldId: string;
  fieldName: string;
  /** The member's full date, YYYY-MM-DD. */
  value: string;
}

/**
 * The communities whose own Celebrations choice is on and not locked, with a chosen field, whatever Chat says: a celebration that
 * comes due while Chat is off is still settled. The switches are read in the application, so no SQL depends on them.
 */
function celebratingCommunities(db: ReadDatabase) {
  return db.select({
    communityId: community.id, timeZone: community.timeZone,
    features: { featureSwitches: community.featureSwitches, plan: community.plan, featureAvailability: community.featureAvailability },
  }).from(profileCelebrationSettings)
    .innerJoin(community, eq(community.id, profileCelebrationSettings.communityId))
    .where(isNotNull(profileCelebrationSettings.fieldId)).orderBy(asc(community.id)).all()
    .filter(({ features }) => featureChosen(features, "celebrations"));
}

/**
 * The one eligibility rule for celebrating: active members with a verified, active account who consented, in a community with
 * Celebrations chosen and a chosen field that is still an active full-date Date field, and who have a value in it. `CelebrationPosts`
 * calls it both to find the next due time and inside its posting transaction, so the switch, field, consent, and membership are read
 * again at the moment of posting. Sharing a date is not consent, so the entry's audience is never read. Nothing beyond the settings
 * row is read for a community that has Celebrations off.
 */
export function celebrationCandidates(db: ReadDatabase): CelebrationCandidate[] {
  const communityIds = celebratingCommunities(db).map(({ communityId }) => communityId);
  if (communityIds.length === 0) return [];
  const rows = db.select({
    communityId: community.id, timeZone: community.timeZone, membershipId: membership.id,
    features: { featureSwitches: community.featureSwitches, plan: community.plan, featureAvailability: community.featureAvailability },
    fieldId: profileDateField.id, fieldName: profileDateField.name, value: profileDateEntry.value,
  }).from(profileCelebrationSettings)
    .innerJoin(community, eq(community.id, profileCelebrationSettings.communityId))
    .innerJoin(profileDateField, and(
      eq(profileDateField.communityId, profileCelebrationSettings.communityId), eq(profileDateField.id, profileCelebrationSettings.fieldId),
      eq(profileDateField.archived, false), eq(profileDateField.type, "date"), eq(profileDateField.format, "full-date"),
    ))
    .innerJoin(profileCelebrationConsent, and(
      eq(profileCelebrationConsent.communityId, profileDateField.communityId), eq(profileCelebrationConsent.fieldId, profileDateField.id),
    ))
    .innerJoin(membership, and(
      eq(membership.communityId, profileCelebrationConsent.communityId), eq(membership.id, profileCelebrationConsent.membershipId),
    ))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(profileDateEntry, and(
      eq(profileDateEntry.communityId, membership.communityId), eq(profileDateEntry.membershipId, membership.id),
      eq(profileDateEntry.fieldId, profileDateField.id),
    ))
    .where(and(inArray(profileCelebrationSettings.communityId, communityIds), activeCommunityMember()))
    .orderBy(asc(community.id), asc(membership.id)).all();
  return rows.flatMap(({ value, ...row }) => value === null ? [] : [{ ...row, value }]);
}

/** The communities with Celebrations chosen and a chosen field, and each one's time zone, for finding the next 9:00. */
export function celebrationCommunities(db: ReadDatabase): Array<{ communityId: string; timeZone: string }> {
  return celebratingCommunities(db).map(({ communityId, timeZone }) => ({ communityId, timeZone }));
}
