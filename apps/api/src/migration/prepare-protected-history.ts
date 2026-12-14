import { chatPhotoMaxBytes } from "#contracts/chat";
import { encodePhoto } from "#platform/api";
import sharp from "sharp";
import type { SyntheticChatMessage } from "./chat-history-fixture.js";
import { prepareMeetupHistory } from "./import-meetups.js";
import type { SyntheticProtectedHistory } from "./protected-history-fixture.js";
import type { SyntheticCommunity } from "./synthetic-fixtures.js";

type Kind = "messagePhotos" | "meetupLinks" | "attendanceNotices";
type Reason = "invalid-message-photo" | "duplicate-protected-reference" | "unmapped-protected-message"
  | "unmapped-protected-meetup" | "invalid-attendance-notice" | "unmapped-attendance-member"
  | "invalid-attendance-privacy" | "photo-storage-failed";
export interface ProtectedHistoryIssue {
  reason: Reason;
  source?: { kind: Kind; id: number };
}

type EncodedPhoto = Awaited<ReturnType<typeof encodePhoto>>;
const legacyPhotoSide = 2000;
const validId = (id: number) => Number.isSafeInteger(id) && id > 0;

async function preparePhoto(bytes: Buffer): Promise<EncodedPhoto | undefined> {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > chatPhotoMaxBytes) return;
  try {
    const { width, height } = await sharp(bytes, { limitInputPixels: legacyPhotoSide ** 2 }).metadata();
    if (width < 1 || width > legacyPhotoSide || height < 1 || height > legacyPhotoSide) return;
    return await encodePhoto(bytes, { kind: "fit", maxSide: legacyPhotoSide }, () => new Error("Invalid imported photo"));
  } catch {
    return undefined;
  }
}

export async function prepareProtectedHistory(source: SyntheticCommunity, protection: SyntheticProtectedHistory) {
  const messages = new Map(source.chatHistory?.messages.map((message) => [message.id, message]));
  const members = new Map(source.members.map((member) => [member.id, member]));
  const history = source.meetupHistory && prepareMeetupHistory(source.meetupHistory, new Set(members.keys()));
  const replies = new Set(history?.replies.filter((row) => row.answer === "yes"
    && row.proposalVersion === history.meetups.get(row.meetupId)?.source.proposalVersion)
    .map(({ meetupId, memberId }) => `${meetupId}:${memberId}`));
  const hiddenMembers = new Set(protection.hiddenAttendanceMemberIds);
  const issues: ProtectedHistoryIssue[] = [];
  const omitted = { messagePhotos: 0, meetupLinks: 0, attendanceNotices: 0 };
  const totals = {
    messagePhotos: protection.photos.length, meetupLinks: protection.meetupLinks.length, attendanceNotices: protection.attendanceNotices.length,
  };
  const seenPhotos = new Set<number>();
  const seenLinks = new Set<number>();
  const contentIds = new Set<number>();
  let invalid = false;
  const issue = (reason: Reason, kind?: Kind, id?: number) => issues.push(kind && id !== undefined && validId(id)
    ? { reason, source: { kind, id } }
    : { reason });
  const refuse = (reason: Reason, kind?: Kind, id?: number) => {
    issue(reason, kind, id);
    invalid = true;
  };
  function checkMessage(kind: "messagePhotos" | "meetupLinks", id: number, seen: Set<number>) {
    if (seen.has(id)) {
      refuse("duplicate-protected-reference", kind, id);
      return;
    }
    seen.add(id);
    const message = messages.get(id);
    if (!message) {
      issue("unmapped-protected-message", kind, id);
      return;
    }
    if (message.removedAt) {
      omitted[kind]++;
      return;
    }
    if (contentIds.has(id)) {
      refuse("duplicate-protected-reference", kind, id);
      return;
    }
    contentIds.add(id);
    return message;
  }

  const photos = new Map<number, EncodedPhoto>();
  for (const row of protection.photos) {
    if (!checkMessage("messagePhotos", row.messageId, seenPhotos)) continue;
    const photo = await preparePhoto(row.bytes);
    if (photo) photos.set(row.messageId, photo);
    else refuse("invalid-message-photo", "messagePhotos", row.messageId);
  }

  const links: { message: SyntheticChatMessage; sourceMeetupId: number; resolved: boolean }[] = [];
  for (const row of protection.meetupLinks) {
    const message = checkMessage("meetupLinks", row.messageId, seenLinks);
    if (!message) continue;
    const resolved = history?.meetups.has(row.meetupId) === true;
    if (!resolved) issue("unmapped-protected-meetup", "meetupLinks", row.messageId);
    links.push({ message, sourceMeetupId: row.meetupId, resolved });
  }

  if ([...hiddenMembers].some((id) => !members.has(id))) refuse("invalid-attendance-privacy");
  const notices: { message: SyntheticChatMessage; sourceMeetupId: number; shared: boolean }[] = [];
  const noticeIds = new Set(messages.keys());
  const noticePairs = new Set<string>();
  for (const row of protection.attendanceNotices) {
    const pair = `${row.meetupId}:${row.memberId}`;
    const member = members.get(row.memberId);
    if (!validId(row.id) || !validId(row.meetupId) || !validId(row.memberId) || !Number.isFinite(row.createdAt.getTime())) {
      refuse("invalid-attendance-notice", "attendanceNotices", row.id);
    } else if (noticeIds.has(row.id) || noticePairs.has(pair)) {
      refuse("duplicate-protected-reference", "attendanceNotices", row.id);
    } else if (source.chatHistory?.messages.some(({ quoteId }) => quoteId === row.id)
      || source.chatHistory?.reactions.some(({ messageId }) => messageId === row.id)) {
      refuse("invalid-attendance-notice", "attendanceNotices", row.id);
    } else if (!member) {
      issue("unmapped-attendance-member", "attendanceNotices", row.id);
    } else if (!history?.meetups.has(row.meetupId)) {
      issue("unmapped-protected-meetup", "attendanceNotices", row.id);
    } else if (!member.active || !replies.has(pair)) {
      omitted.attendanceNotices++;
    } else {
      notices.push({
        message: { id: row.id, scope: "community", authorId: row.memberId, body: "", createdAt: row.createdAt },
        sourceMeetupId: row.meetupId, shared: !hiddenMembers.has(row.memberId),
      });
      contentIds.add(row.id);
    }
    noticeIds.add(row.id);
    noticePairs.add(pair);
  }

  return { photos, links, notices, hiddenMembers, contentIds, issues, invalid, omitted, totals };
}

export type PreparedProtectedHistory = Awaited<ReturnType<typeof prepareProtectedHistory>>;
