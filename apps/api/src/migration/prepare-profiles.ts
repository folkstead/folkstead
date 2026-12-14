import { createHash } from "node:crypto";
import sharp from "sharp";
import { profilePhotoSide } from "#contracts/profile-photo";
import { encodePhoto } from "#platform/api";
import {
  isProfileDateValue, normalizeProfileEmail, normalizeProfilePhone, profileDateRecipientLimit, profileTextValueSchema,
} from "#profile-dates/contracts";
import { fixtureInstant } from "./synthetic-fixtures.js";
import type { SyntheticCommunity } from "./synthetic-fixtures.js";
import { legacyMeetupAreas, legacyProfilePhotoMaxBytes, legacyProfilePhotoSide } from "./synthetic-profiles.js";
import type { ContactField, SyntheticProfiles } from "./synthetic-profiles.js";

type ProfileData = "profileValues" | "profileChoices" | "contactAudiences" | "contactGrants"
  | "profileDateShares" | "celebrationConsents" | "profileBlocks" | "profilePhotos";
type ProfileReason = "invalid-profile-member" | "invalid-profile-bio" | "unmapped-profile-area" | "invalid-profile-contact"
  | "unrepresentable-contact-audience" | "invalid-sobriety-date" | "invalid-profile-block" | "invalid-contact-grant"
  | "blocked-contact-grant" | "stale-contact-grant" | "inactive-contact-recipient" | "excess-contact-grants"
  | "invalid-profile-photo" | "profile-photo-stage-failed";

export interface ProfileIssue {
  reason: ProfileReason;
  source?: { kind: ProfileData; id: number; memberId?: number; field?: ContactField };
}

export type ProfileField = "bio" | "areas" | ContactField | "sobriety";

interface Entry {
  field: ProfileField;
  memberId: number;
  value: string | null;
  shared: boolean;
}

interface PreparedPhoto {
  memberId: number;
  encoded: Buffer;
  fingerprint: string;
}

const profileBio = profileTextValueSchema("multiline");
const contactFields = ["phone", "email"] as const;
const day = fixtureInstant.toISOString().slice(0, 10);

async function encodeLegacyPhoto(jpeg: Buffer) {
  if (jpeg.length < 5 || jpeg.length > legacyProfilePhotoMaxBytes
      || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff || jpeg.at(-2) !== 0xff || jpeg.at(-1) !== 0xd9) {
    throw new Error("Invalid legacy profile photo");
  }
  const metadata = await sharp(jpeg, { failOn: "warning", limitInputPixels: legacyProfilePhotoSide ** 2 }).metadata();
  if (metadata.format !== "jpeg" || metadata.width !== legacyProfilePhotoSide || metadata.height !== legacyProfilePhotoSide) {
    throw new Error("Invalid legacy profile photo");
  }
  const { encoded } = await encodePhoto(jpeg, { kind: "square", side: profilePhotoSide, crop: { x: 0, y: 0, size: 1 } },
    () => new Error("Invalid legacy profile photo"));
  return { encoded, fingerprint: createHash("sha256").update(jpeg).digest("hex") };
}

export async function prepareProfiles(source: SyntheticCommunity, fixture: SyntheticProfiles) {
  const memberStatus = new Map(source.members.map(({ id, active }) => [id, active]));
  const entries: Entry[] = [];
  const choices: { memberId: number; label: string }[] = [];
  const consents: number[] = [];
  const photos: PreparedPhoto[] = [];
  const blocks: SyntheticProfiles["blocks"][number][] = [];
  const grants: SyntheticProfiles["grants"][number][] = [];
  const issues: ProfileIssue[] = [];
  const blockedWith = new Map<number, Set<number>>();
  const directionalBlocks = new Set<string>();
  let fatal = false;
  const tallies = {
    profileValues: 0, profileChoices: 0, contactAudiences: 0, contactGrants: fixture.grants.length,
    profileDateShares: 0, celebrationConsents: 0, profileBlocks: fixture.blocks.length, profilePhotos: fixture.photos.length,
  };
  let mappedAudiences = 0;
  let withdrawnGrants = 0;

  for (const block of fixture.blocks) {
    const { ownerId, memberId } = block;
    const key = `${ownerId}:${memberId}`;
    if (!memberStatus.has(ownerId) || !memberStatus.has(memberId) || ownerId === memberId || directionalBlocks.has(key)) {
      issues.push({ reason: "invalid-profile-block", source: { kind: "profileBlocks", id: ownerId, memberId } });
      fatal = true;
      continue;
    }
    directionalBlocks.add(key);
    blocks.push(block);
    for (const [owner, peer] of [[ownerId, memberId], [memberId, ownerId]] as const) {
      const peers = blockedWith.get(owner) ?? new Set<number>();
      peers.add(peer);
      blockedWith.set(owner, peers);
    }
  }

  const seen = new Set<number>();
  const selected = new Set<string>();
  for (const { memberId, bio, areas = [], phone, email, sobriety } of fixture.profiles) {
    const hasBio = bio !== undefined && bio.trim() !== "";
    tallies.profileValues += Number(hasBio) + Number(phone !== undefined) + Number(email !== undefined) + Number(sobriety !== undefined);
    tallies.profileChoices += areas.length;
    tallies.contactAudiences += Number(phone !== undefined) + Number(email !== undefined);
    tallies.profileDateShares += Number(sobriety?.show === true);
    tallies.celebrationConsents += Number(sobriety?.celebrate === true);
    if (!memberStatus.has(memberId) || seen.has(memberId)) {
      issues.push({ reason: "invalid-profile-member", source: { kind: "profileValues", id: memberId } });
      fatal = true;
      continue;
    }
    seen.add(memberId);
    if (hasBio) {
      const parsed = profileBio.safeParse(bio);
      if (parsed.success) entries.push({ field: "bio", memberId, value: parsed.data, shared: true });
      else issues.push({ reason: "invalid-profile-bio", source: { kind: "profileValues", id: memberId } });
    }
    const knownAreas = legacyMeetupAreas.filter((label) => areas.includes(label));
    if (knownAreas.length < areas.length) issues.push({ reason: "unmapped-profile-area", source: { kind: "profileChoices", id: memberId } });
    if (knownAreas.length) entries.push({ field: "areas", memberId, value: null, shared: false });
    for (const label of knownAreas) choices.push({ memberId, label });
    for (const field of contactFields) {
      const contact = field === "phone" ? phone : email;
      if (!contact) continue;
      const value = field === "phone" ? normalizeProfilePhone(contact.value, "US") : normalizeProfileEmail(contact.value);
      if (value === null) {
        issues.push({ reason: "invalid-profile-contact", source: { kind: "profileValues", id: memberId, field } });
        continue;
      }
      const communityWide = contact.audience === "everyone";
      const blocked = communityWide && blockedWith.has(memberId);
      if (blocked) issues.push({ reason: "unrepresentable-contact-audience", source: { kind: "contactAudiences", id: memberId, field } });
      else mappedAudiences++;
      entries.push({ field, memberId, value, shared: communityWide && !blocked });
      if (contact.audience === "selected") selected.add(`${memberId}:${field}`);
    }
    if (sobriety) {
      if (isProfileDateValue("full-date", sobriety.date) && sobriety.date <= day) {
        entries.push({ field: "sobriety", memberId, value: sobriety.date, shared: sobriety.show });
        if (sobriety.celebrate) consents.push(memberId);
      } else {
        issues.push({ reason: "invalid-sobriety-date", source: { kind: "profileValues", id: memberId } });
      }
    }
  }

  const grantSizes = new Map<string, number>();
  const seenGrants = new Set<string>();
  for (const grant of fixture.grants) {
    const { ownerId, memberId, field } = grant;
    const audience = `${ownerId}:${field}`;
    const key = `${audience}:${memberId}`;
    const source = { kind: "contactGrants" as const, id: ownerId, memberId, field };
    const size = grantSizes.get(audience) ?? 0;
    if (!memberStatus.has(ownerId) || !memberStatus.has(memberId) || ownerId === memberId || seenGrants.has(key)) {
      issues.push({ reason: "invalid-contact-grant", source });
    } else if (blockedWith.get(ownerId)?.has(memberId) || !memberStatus.get(memberId) || !selected.has(audience)) {
      const reason = blockedWith.get(ownerId)?.has(memberId) ? "blocked-contact-grant"
        : !memberStatus.get(memberId) ? "inactive-contact-recipient" : "stale-contact-grant";
      issues.push({ reason, source });
      withdrawnGrants++;
    } else if (size >= profileDateRecipientLimit) {
      issues.push({ reason: "excess-contact-grants", source });
    } else {
      grants.push(grant);
      grantSizes.set(audience, size + 1);
    }
    seenGrants.add(key);
  }

  const photographed = new Set<number>();
  for (const { memberId, jpeg } of fixture.photos) {
    try {
      if (!memberStatus.has(memberId) || photographed.has(memberId)) throw new Error("Invalid profile photo owner");
      photos.push({ memberId, ...await encodeLegacyPhoto(jpeg) });
      photographed.add(memberId);
    } catch {
      issues.push({ reason: "invalid-profile-photo", source: { kind: "profilePhotos", id: memberId } });
      fatal = true;
    }
  }

  const mapped = {
    profileValues: entries.filter(({ field }) => field !== "areas").length,
    profileChoices: choices.length, contactAudiences: mappedAudiences, contactGrants: grants.length,
    profileDateShares: entries.filter(({ field, shared }) => field === "sobriety" && shared).length,
    celebrationConsents: consents.length, profileBlocks: blocks.length, profilePhotos: photos.length,
  };
  return { entries, choices, consents, grants, blocks, photos, issues, tallies, mapped, withdrawnGrants, fatal };
}

export type PreparedProfiles = Awaited<ReturnType<typeof prepareProfiles>>;
