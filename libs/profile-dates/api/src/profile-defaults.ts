import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq, isNotNull } from "drizzle-orm";
import { copyProfileDefaultsSchema, isProfileDateValue, profileDefaultKeys, profileLinkSchema, profileTextValueSchema } from "#profile-dates/contracts";
import type { CopyProfileDefaults, ProfileDefaultKey, ProfileDefaults } from "#profile-dates/contracts";
import { DATABASE, MembershipGuard, photoVersion, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { memberPhoto } from "#platform/api/schema";
import { profileDateEntry, profileDateField, profileDateSettings, profileRequiredDismissal } from "./schema.js";
import type { Transaction } from "./profile-date-grants.js";

// What each default field was seeded as. A stored field that no longer matches takes no copy.
const kinds = {
  "about-me": { type: "text", format: "multiline" },
  interests: { type: "text", format: "short" },
  town: { type: "text", format: "short" },
  website: { type: "link", format: "https" },
  birthday: { type: "date", format: "month-day" },
} as const satisfies Record<ProfileDefaultKey, { type: string; format: string }>;

const changed = () => new ConflictException({ code: "PROFILE_DEFAULTS_CHANGED" });

/** The value as this field stores it. A Birthday copies privately: sharing it is a separate choice in Edit Profile. */
function parseCopy(key: ProfileDefaultKey, { value, shared }: CopyProfileDefaults["entries"][number]) {
  const schema = key === "website" ? profileLinkSchema
    : key === "birthday" ? null : profileTextValueSchema(kinds[key].format === "multiline" ? "multiline" : "short");
  if (!schema) {
    if (shared || !isProfileDateValue("month-day", value)) throw new BadRequestException({ code: "INVALID_INPUT" });
    return value;
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException({ code: "INVALID_INPUT" });
  return parsed.data;
}

/**
 * The destination side of a copy from Your Details. It only ever sees one community and the caller's own membership there:
 * the account's private details are composed with these fields in the app, and only confirmed rows arrive here.
 */
@Injectable()
export class ProfileDefaultsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  read(accountId: string, communityId: string): ProfileDefaults {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const filled = new Set(tx.select({ fieldId: profileDateEntry.fieldId }).from(profileDateEntry).where(and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, actor.id),
      )).all().map(({ fieldId }) => fieldId));
      const photo = tx.select({ storageKey: memberPhoto.storageKey }).from(memberPhoto).where(and(
        eq(memberPhoto.communityId, communityId), eq(memberPhoto.membershipId, actor.id),
      )).get();
      return {
        revision: this.revision(tx, communityId),
        photoVersion: photo ? photoVersion(photo.storageKey) : null,
        fields: this.fields(tx, communityId).filter(({ id }) => !filled.has(id))
          .map(({ id, key, name, helpText }) => ({ id, key, name, helpText })),
        filled: [...filled],
      };
    });
  }

  /** All the confirmed rows, or none. Repeating a copy that was saved succeeds; a value already here is never replaced. */
  copy(accountId: string, communityId: string, body: unknown) {
    this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const { expectedRevision, entries } = validation(copyProfileDefaultsSchema, body);
      if (this.revision(tx, communityId) !== expectedRevision) throw changed();
      const fields = new Map(this.fields(tx, communityId).map((field) => [field.id, field]));
      if (new Set(entries.map(({ fieldId }) => fieldId)).size !== entries.length) throw new BadRequestException({ code: "INVALID_INPUT" });
      for (const entry of entries) {
        const field = fields.get(entry.fieldId);
        if (!field) throw changed();
        const value = parseCopy(field.key, entry);
        const scope = and(
          eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, actor.id), eq(profileDateEntry.fieldId, field.id),
        );
        const current = tx.select().from(profileDateEntry).where(scope).get();
        if (current) {
          if (current.value === value && current.shared === entry.shared) continue;
          throw changed();
        }
        tx.insert(profileDateEntry).values({
          communityId, membershipId: actor.id, fieldId: field.id, value, shared: entry.shared, version: 1,
        }).run();
        tx.delete(profileRequiredDismissal).where(and(
          eq(profileRequiredDismissal.communityId, communityId), eq(profileRequiredDismissal.membershipId, actor.id),
          eq(profileRequiredDismissal.fieldId, field.id),
        )).run();
      }
    }, { behavior: "immediate" });
  }

  private revision(tx: Transaction, communityId: string) {
    return tx.select({ revision: profileDateSettings.revision }).from(profileDateSettings)
      .where(eq(profileDateSettings.communityId, communityId)).get()?.revision ?? 0;
  }

  private fields(tx: Transaction, communityId: string) {
    return tx.select().from(profileDateField).where(and(
      eq(profileDateField.communityId, communityId), eq(profileDateField.archived, false), isNotNull(profileDateField.defaultKey),
    )).all().flatMap((row) => {
      const key = row.defaultKey;
      if (!key || row.type !== kinds[key].type || row.format !== kinds[key].format) return [];
      return [{ id: row.id, key, name: row.name, helpText: row.helpText }];
    }).sort((a, b) => profileDefaultKeys.indexOf(a.key) - profileDefaultKeys.indexOf(b.key));
  }
}
