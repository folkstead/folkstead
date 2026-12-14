import { canAdminister } from "#contracts/community";
import type { CommunityRole } from "#contracts/community";
import { BadRequestException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { everyoneMention, everyoneMentionError, mentionSuggestionLimit } from "#contracts/mention";
import type { MentionSuggestionsQuery, MessageMention } from "#contracts/mention";
import { mentionCandidates } from "#contracts/message-markdown";
import type { Database } from "#platform/api";
import { activeCommunityMember, comparableDisplayName } from "#platform/api";
import { membership, user } from "#platform/api/schema";

type ReadDatabase = Pick<Database, "select">;

/** Where a body is posted. `@everyone` is allowed only in the first two, and only for the owner. */
export type MentionPlace = "community" | "announcements" | "discussion";

/** A mention span as saved: `[start, end)` in the stored body, and the member (null for everyone). */
export interface MentionSpan { start: number; end: number; memberId: string | null }

/** Text an earlier version of the body used for a member, kept resolving across an edit. */
export interface MentionAlias { text: string; memberId: string }

// A name is cut off at a word boundary: the next character is not part of a word.
const wordCharacter = /[\p{L}\p{N}\p{M}_]/u;
// The longest name searched for after an "@". Display names are far shorter.
const longestNameScanned = 120;

function activeMembers(db: ReadDatabase, communityId: string) {
  return db.select({ id: membership.id, displayName: membership.displayName }).from(membership)
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(membership.communityId, communityId), activeCommunityMember())).all();
}

function everyoneRejected() {
  return new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { body: [everyoneMentionError] } });
}

function endsWord(following: string, length: number) {
  if (length >= following.length) return true;
  const unit = following.charCodeAt(length);
  // Never cut a character made of two UTF-16 units in half.
  if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  return !wordCharacter.test(String.fromCodePoint(following.codePointAt(length) ?? unit));
}

/**
 * Finds the mentions in a body for saving. The client never sends member ids: each "@" the Markdown parser finds
 * is matched, at a word boundary and longest name first, against this community's active members, comparing names
 * the way unique display names are compared. A name shared by two active members is ambiguous and stays plain
 * text, as does anything that matches no active member of this community. `@everyone` is reserved: it resolves for
 * the owner in Community Chat and Announcements and is rejected everywhere else. `previous` carries the text of an
 * edited message's earlier mentions so that editing never drops a member who has been renamed since.
 */
export function resolveMentions(db: ReadDatabase, input: {
  communityId: string;
  body: string;
  author: { role: CommunityRole };
  place: MentionPlace;
  previous?: readonly MentionAlias[];
}): MentionSpan[] {
  const candidates = mentionCandidates(input.body);
  if (candidates.length === 0) return [];
  const members = activeMembers(db, input.communityId);
  const names = new Map<string, Set<string>>();
  for (const member of members) {
    const key = comparableDisplayName(member.displayName);
    names.set(key, (names.get(key) ?? new Set()).add(member.id));
  }
  // An alias counts only while its member is active, and never overrides a name someone has now.
  const active = new Set(members.map((member) => member.id));
  const aliases = new Map<string, Set<string>>();
  for (const alias of input.previous ?? []) {
    if (!active.has(alias.memberId)) continue;
    const key = comparableDisplayName(alias.text);
    aliases.set(key, (aliases.get(key) ?? new Set()).add(alias.memberId));
  }
  const mayMentionEveryone = canAdminister(input.author.role) && input.place !== "discussion";
  const spans: MentionSpan[] = [];
  let taken = 0;
  for (const candidate of candidates) {
    if (candidate.start < taken) continue;
    const { following } = candidate;
    for (let length = Math.min(following.length, longestNameScanned); length >= 1; length--) {
      const text = following.slice(0, length);
      if (!endsWord(following, length) || /\s/u.test(text.charAt(0)) || /\s/u.test(text.charAt(length - 1))) continue;
      const key = comparableDisplayName(text);
      if (key === everyoneMention) {
        if (!mayMentionEveryone) throw everyoneRejected();
        spans.push({ start: candidate.start, end: candidate.start + 1 + length, memberId: null });
        taken = candidate.start + 1 + length;
        break;
      }
      const found = names.get(key) ?? aliases.get(key);
      if (!found) continue;
      const [only] = found;
      if (found.size === 1 && only !== undefined) {
        spans.push({ start: candidate.start, end: candidate.start + 1 + length, memberId: only });
        taken = candidate.start + 1 + length;
      }
      break;
    }
  }
  return spans;
}

export interface ReadMentions { mentions: MessageMention[]; mentionsYou: boolean }

// Saved spans become what a reader sees: mentions of members still active in the community (with their current
// name) and of everyone. A mention of anyone else is left out and so reads as the text that was typed.
export function readableMentions(rows: ReadonlyArray<{ start: number; end: number; memberId: string | null; displayName: string | null }>, viewerId: string, isOwn: boolean): ReadMentions {
  const mentions = rows.flatMap((row): MessageMention[] => row.memberId === null
    ? [{ start: row.start, end: row.end, memberId: null, displayName: everyoneMention }]
    : row.displayName === null ? [] : [{ start: row.start, end: row.end, memberId: row.memberId, displayName: row.displayName }]);
  return { mentions, mentionsYou: !isOwn && mentions.some((mention) => mention.memberId === null || mention.memberId === viewerId) };
}

export const noMentions: ReadMentions = { mentions: [], mentionsYou: false };

/** Active members of one community, never the viewer: names starting with the query, then names containing it, then A to Z. */
export function mentionSuggestions(db: ReadDatabase, communityId: string, viewerId: string, { q }: MentionSuggestionsQuery) {
  const wanted = comparableDisplayName(q);
  const ranked = activeMembers(db, communityId).flatMap((member) => {
    if (member.id === viewerId) return [];
    const name = comparableDisplayName(member.displayName);
    const rank = name.startsWith(wanted) ? 0 : name.includes(wanted) ? 1 : 2;
    return rank === 2 ? [] : [{ member, name, rank }];
  });
  ranked.sort((a, b) => a.rank - b.rank || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.member.id < b.member.id ? -1 : 1));
  return { items: ranked.slice(0, mentionSuggestionLimit).map(({ member }) => ({ id: member.id, displayName: member.displayName })) };
}
