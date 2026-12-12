import { BadRequestException } from "@nestjs/common";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { mentionCandidates } from "../../../../libs/contracts/src/message-markdown.js";
import {
  everyoneMention, everyoneMentionError, mentionSuggestionLimit,
} from "../../../../libs/contracts/src/mention.js";
import type { MentionSuggestionsQuery, MessageMention } from "../../../../libs/contracts/src/mention.js";
import type { ChatFeed } from "../../../../libs/contracts/src/chat.js";
import { comparableDisplayName } from "../communities/display-names.js";
import type { AppDatabase } from "../db/database.js";
import { activeCommunityMember } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { chatMessageMention, replyMention, threadMention } from "../db/schema.js";

type ReadDatabase = Pick<AppDatabase, "select">;
type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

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
  author: { role: "owner" | "member" };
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
  const mayMentionEveryone = input.author.role === "owner" && input.place !== "discussion";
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

/** What a Community Chat message's saved mentions said, as text to match again when the message is edited. */
export function chatMentionAliases(db: ReadDatabase, communityId: string, feed: ChatFeed, messageId: string, body: string | null): MentionAlias[] {
  if (body === null) return [];
  return db.select({ start: chatMessageMention.start, end: chatMessageMention.end, memberId: chatMessageMention.memberId })
    .from(chatMessageMention).where(and(
      eq(chatMessageMention.communityId, communityId), eq(chatMessageMention.feed, feed), eq(chatMessageMention.messageId, messageId),
    )).all().flatMap((row) => row.memberId === null ? [] : [{ text: body.slice(row.start + 1, row.end), memberId: row.memberId }]);
}

export function replaceChatMentions(tx: Transaction, communityId: string, feed: ChatFeed, messageId: string, spans: readonly MentionSpan[]) {
  clearChatMentions(tx, communityId, feed, messageId);
  for (const span of spans) tx.insert(chatMessageMention).values({ communityId, feed, messageId, ...span }).run();
}

export function clearChatMentions(tx: Transaction, communityId: string, feed: ChatFeed, messageId: string) {
  tx.delete(chatMessageMention).where(and(
    eq(chatMessageMention.communityId, communityId), eq(chatMessageMention.feed, feed), eq(chatMessageMention.messageId, messageId),
  )).run();
}

export function saveThreadMentions(tx: Transaction, communityId: string, threadId: string, spans: readonly MentionSpan[]) {
  for (const { start, end, memberId } of spans) {
    if (memberId !== null) tx.insert(threadMention).values({ communityId, threadId, start, end, memberId }).run();
  }
}

export function saveReplyMentions(tx: Transaction, communityId: string, threadId: string, replyId: string, spans: readonly MentionSpan[]) {
  for (const { start, end, memberId } of spans) {
    if (memberId !== null) tx.insert(replyMention).values({ communityId, threadId, replyId, start, end, memberId }).run();
  }
}

export interface ReadMentions { mentions: MessageMention[]; mentionsYou: boolean }

// Saved spans become what a reader sees: mentions of members still active in the community (with their current
// name) and of everyone. A mention of anyone else is left out and so reads as the text that was typed.
function readable(rows: ReadonlyArray<{ start: number; end: number; memberId: string | null; displayName: string | null }>, viewerId: string, isOwn: boolean): ReadMentions {
  const mentions = rows.flatMap((row): MessageMention[] => row.memberId === null
    ? [{ start: row.start, end: row.end, memberId: null, displayName: everyoneMention }]
    : row.displayName === null ? [] : [{ start: row.start, end: row.end, memberId: row.memberId, displayName: row.displayName }]);
  return { mentions, mentionsYou: !isOwn && mentions.some((mention) => mention.memberId === null || mention.memberId === viewerId) };
}

export const noMentions: ReadMentions = { mentions: [], mentionsYou: false };

export function readChatMentions(db: ReadDatabase, row: { communityId: string; feed: ChatFeed; id: string }, viewerId: string, isOwn: boolean): ReadMentions {
  return readable(db.select({
    start: chatMessageMention.start, end: chatMessageMention.end, memberId: chatMessageMention.memberId, displayName: membership.displayName,
  }).from(chatMessageMention)
    .leftJoin(membership, and(eq(membership.communityId, chatMessageMention.communityId), eq(membership.id, chatMessageMention.memberId)))
    .leftJoin(user, eq(user.id, membership.accountId))
    .where(and(
      eq(chatMessageMention.communityId, row.communityId), eq(chatMessageMention.feed, row.feed), eq(chatMessageMention.messageId, row.id),
      or(isNull(chatMessageMention.memberId), activeCommunityMember()),
    )).orderBy(asc(chatMessageMention.start)).all(), viewerId, isOwn);
}

export function readThreadMentions(db: ReadDatabase, communityId: string, threadId: string, viewerId: string, isOwn: boolean): ReadMentions {
  return readable(db.select({
    start: threadMention.start, end: threadMention.end, memberId: threadMention.memberId, displayName: membership.displayName,
  }).from(threadMention)
    .innerJoin(membership, and(eq(membership.communityId, threadMention.communityId), eq(membership.id, threadMention.memberId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(threadMention.communityId, communityId), eq(threadMention.threadId, threadId), activeCommunityMember()))
    .orderBy(asc(threadMention.start)).all(), viewerId, isOwn);
}

export function readReplyMentions(db: ReadDatabase, communityId: string, replyId: string, viewerId: string, isOwn: boolean): ReadMentions {
  return readable(db.select({
    start: replyMention.start, end: replyMention.end, memberId: replyMention.memberId, displayName: membership.displayName,
  }).from(replyMention)
    .innerJoin(membership, and(eq(membership.communityId, replyMention.communityId), eq(membership.id, replyMention.memberId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(replyMention.communityId, communityId), eq(replyMention.replyId, replyId), activeCommunityMember()))
    .orderBy(asc(replyMention.start)).all(), viewerId, isOwn);
}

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
