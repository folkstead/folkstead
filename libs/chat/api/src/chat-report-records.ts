import { BadRequestException, ConflictException, HttpException, HttpStatus, NotFoundException } from "@nestjs/common";
import { and, count, desc, eq, gt, inArray, isNotNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { chatReportDailyLimit } from "#chat/contracts";
import type { ChatReportItem, ChatReportListQuery, ChatReportPreview, ChatReportReceipt, ResolveChatReport, ResolveStaffChatReport } from "#chat/contracts";
import type { CommunityRole } from "#contracts/community";
import type { Database } from "#platform/api";
import { directMessageReport } from "#direct-messages/api";
import { chatMessageReport, chatPhoto, meetupPhotoReport } from "./schema.js";
import { activeCommunityMember } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { fingerprint } from "#messaging/api";

// Everything the reporting and review flows share. Reports about shared-feed messages and about direct messages
// are stored in two tables and read only through these helpers, together, so reviewers see one list and the
// limits hold across both. Report rows can never reach a timeline, changes, search, pins, or live events.
export type ReportDatabase = Pick<Database, "select" | "insert" | "update">;
type ReadDatabase = Pick<ReportDatabase, "select">;

const day = 86_400_000;
const reporter = alias(membership, "report_reporter");
const reported = alias(membership, "report_reported");

export function missingReport() {
  return new NotFoundException({ code: "CHAT_REPORT_NOT_FOUND" });
}

export function isExpired(expiresAt: Date, now: Date) {
  return expiresAt.getTime() <= now.getTime();
}

// Removes the evidence text, attachment note, photo, reason, and resolution note from expired reports and keeps the
// content-free record: members, feed, message, outcome, resolver, and times.
export function purgeExpiredChatReports(db: ReportDatabase, now = new Date()) {
  const shared = db.update(chatMessageReport).set({ evidenceText: null, attachmentKind: null, attachmentTitle: null, evidencePhotoId: null, reason: null, note: null })
    .where(and(
      lte(chatMessageReport.expiresAt, now),
      or(isNotNull(chatMessageReport.evidenceText), isNotNull(chatMessageReport.attachmentKind), isNotNull(chatMessageReport.attachmentTitle),
        isNotNull(chatMessageReport.evidencePhotoId), isNotNull(chatMessageReport.reason), isNotNull(chatMessageReport.note)),
    )).run().changes;
  const direct = db.update(directMessageReport).set({ evidenceText: null, evidencePhotoId: null, reason: null, note: null })
    .where(and(
      lte(directMessageReport.expiresAt, now),
      or(isNotNull(directMessageReport.evidenceText), isNotNull(directMessageReport.evidencePhotoId), isNotNull(directMessageReport.reason),
        isNotNull(directMessageReport.note)),
    )).run().changes;
  const meetup = db.update(meetupPhotoReport).set({ meetupTitle: null, evidencePhotoId: null, reason: null, note: null })
    .where(and(lte(meetupPhotoReport.expiresAt, now),
      or(isNotNull(meetupPhotoReport.meetupTitle), isNotNull(meetupPhotoReport.evidencePhotoId), isNotNull(meetupPhotoReport.reason), isNotNull(meetupPhotoReport.note)),
    )).run().changes;
  return shared + direct + meetup;
}

const names = {
  communityName: community.name,
  reporterName: reporter.displayName,
  reporterStatus: reporter.status,
  reportedName: reported.displayName,
  reportedStatus: reported.status,
};

function sharedReportQuery(db: ReadDatabase) {
  const table = chatMessageReport;
  return db.select({
    report: {
      id: table.id, communityId: table.communityId, feed: table.feed, messageId: table.messageId, messageVersion: table.messageVersion,
      reportedId: table.reportedId, version: table.version, submittedAt: table.submittedAt, expiresAt: table.expiresAt, status: table.status,
      outcome: table.outcome, note: table.note, resolvedAt: table.resolvedAt, reason: table.reason, evidenceText: table.evidenceText,
      attachmentKind: table.attachmentKind, attachmentTitle: table.attachmentTitle, evidencePhotoId: table.evidencePhotoId,
      resolveOperationKey: table.resolveOperationKey, resolveFingerprint: table.resolveFingerprint,
    },
    photoWidth: chatPhoto.width,
    photoHeight: chatPhoto.height,
    ...names,
  }).from(table)
    .leftJoin(chatPhoto, eq(chatPhoto.id, table.evidencePhotoId))
    .innerJoin(community, eq(community.id, table.communityId))
    .innerJoin(reporter, and(eq(reporter.communityId, table.communityId), eq(reporter.id, table.reporterId)))
    .innerJoin(reported, and(eq(reported.communityId, table.communityId), eq(reported.id, table.reportedId)));
}

// The same shape for a direct-message report. It has no attachment but may have a photo, and its conversation never leaves this table.
function directReportQuery(db: ReadDatabase) {
  const table = directMessageReport;
  return db.select({
    report: {
      id: table.id, communityId: table.communityId, feed: sql<"direct">`'direct'`, messageId: table.messageId, messageVersion: table.messageVersion,
      reportedId: table.reportedId, version: table.version, submittedAt: table.submittedAt, expiresAt: table.expiresAt, status: table.status,
      outcome: table.outcome, note: table.note, resolvedAt: table.resolvedAt, reason: table.reason, evidenceText: table.evidenceText,
      attachmentKind: sql<"meetup" | "discussion" | null>`null`, attachmentTitle: sql<string | null>`null`, evidencePhotoId: table.evidencePhotoId,
      resolveOperationKey: table.resolveOperationKey, resolveFingerprint: table.resolveFingerprint,
    },
    photoWidth: chatPhoto.width,
    photoHeight: chatPhoto.height,
    ...names,
  }).from(table)
    .leftJoin(chatPhoto, eq(chatPhoto.id, table.evidencePhotoId))
    .innerJoin(community, eq(community.id, table.communityId))
    .innerJoin(reporter, and(eq(reporter.communityId, table.communityId), eq(reporter.id, table.reporterId)))
    .innerJoin(reported, and(eq(reported.communityId, table.communityId), eq(reported.id, table.reportedId)));
}
function meetupPhotoReportQuery(db: ReadDatabase) {
  const table = meetupPhotoReport;
  return db.select({
    report: {
      id: table.id, communityId: table.communityId, feed: sql<"meetup-photo">`'meetup-photo'`, messageId: table.photoId, messageVersion: sql<number>`1`,
      reportedId: table.reportedId, version: table.version, submittedAt: table.submittedAt, expiresAt: table.expiresAt, status: table.status,
      outcome: table.outcome, note: table.note, resolvedAt: table.resolvedAt, reason: table.reason, evidenceText: sql<null>`null`,
      attachmentKind: sql<"meetup-photo">`'meetup-photo'`, attachmentTitle: table.meetupTitle, evidencePhotoId: table.evidencePhotoId,
      resolveOperationKey: table.resolveOperationKey, resolveFingerprint: table.resolveFingerprint,
    },
    photoWidth: chatPhoto.width,
    photoHeight: chatPhoto.height,
    ...names,
  }).from(table)
    .leftJoin(chatPhoto, and(eq(chatPhoto.id, table.evidencePhotoId), eq(chatPhoto.communityId, table.communityId)))
    .innerJoin(community, eq(community.id, table.communityId))
    .innerJoin(reporter, and(eq(reporter.communityId, table.communityId), eq(reporter.id, table.reporterId)))
    .innerJoin(reported, and(eq(reported.communityId, table.communityId), eq(reported.id, table.reportedId)));
}

export type JoinedReport =
  | ReturnType<ReturnType<typeof sharedReportQuery>["all"]>[number]
  | ReturnType<ReturnType<typeof directReportQuery>["all"]>[number]
  | ReturnType<ReturnType<typeof meetupPhotoReportQuery>["all"]>[number];
export type ReportRecord = JoinedReport["report"];

// Which reports a reviewer may read, as one condition per table.
export interface ReportScope { shared: SQL | undefined; direct: SQL | undefined; meetupPhoto: SQL | undefined }

// Preserve the audience promised for older reports and always exclude the subject.
export function communityReports(communityId: string, reviewer: { id: string; role: CommunityRole }): ReportScope {
  const audiences: ("owners" | "moderators")[] = reviewer.role === "owner" ? ["owners", "moderators"] : ["moderators"];
  return {
    shared: and(eq(chatMessageReport.communityId, communityId), inArray(chatMessageReport.audience, audiences), ne(chatMessageReport.reportedId, reviewer.id)),
    direct: and(eq(directMessageReport.communityId, communityId), inArray(directMessageReport.audience, audiences), ne(directMessageReport.reportedId, reviewer.id)),
    meetupPhoto: and(eq(meetupPhotoReport.communityId, communityId), inArray(meetupPhotoReport.audience, audiences), ne(meetupPhotoReport.reportedId, reviewer.id)),
  };
}

// Reports disclosed as going to platform staff, whatever the community's owners are now.
export function staffReports(): ReportScope {
  return { shared: eq(chatMessageReport.audience, "staff"), direct: eq(directMessageReport.audience, "staff"), meetupPhoto: eq(meetupPhotoReport.audience, "staff") };
}

export function findReport(db: ReadDatabase, scope: ReportScope, reportId: string): JoinedReport | undefined {
  return sharedReportQuery(db).where(and(eq(chatMessageReport.id, reportId), scope.shared)).get()
    ?? directReportQuery(db).where(and(eq(directMessageReport.id, reportId), scope.direct)).get()
    ?? meetupPhotoReportQuery(db).where(and(eq(meetupPhotoReport.id, reportId), scope.meetupPhoto)).get();
}

export function openReportCount(db: ReadDatabase, scope: ReportScope, now: Date) {
  const shared = db.select({ value: count() }).from(chatMessageReport).where(and(
    scope.shared, eq(chatMessageReport.status, "open"), gt(chatMessageReport.expiresAt, now),
  )).get()?.value ?? 0;
  const direct = db.select({ value: count() }).from(directMessageReport).where(and(
    scope.direct, eq(directMessageReport.status, "open"), gt(directMessageReport.expiresAt, now),
  )).get()?.value ?? 0;
  const meetup = db.select({ value: count() }).from(meetupPhotoReport).where(and(
    scope.meetupPhoto, eq(meetupPhotoReport.status, "open"), gt(meetupPhotoReport.expiresAt, now),
  )).get()?.value ?? 0;
  return shared + direct + meetup;
}

const cursorSchema = z.strictObject({
  scope: z.enum(["owner", "staff"]), key: z.string().min(1), at: z.number().int().min(0).max(8_640_000_000_000_000), id: z.string().min(1),
});
type ReportCursor = z.infer<typeof cursorSchema>;

function decodeCursor(value: string | undefined, scope: "owner" | "staff", key: string) {
  if (!value) return undefined;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid encoding");
    const decoded = Buffer.from(value, "base64url");
    if (decoded.toString("base64url") !== value) throw new Error("Invalid encoding");
    const parsed = cursorSchema.parse(JSON.parse(decoded.toString("utf8")));
    if (parsed.scope !== scope || parsed.key !== key) throw new Error("Wrong page context");
    return parsed;
  } catch {
    throw new BadRequestException({ code: "INVALID_CHAT_PAGE_CURSOR" });
  }
}

function olderThan(submittedAt: AnySQLiteColumn, id: AnySQLiteColumn, cursor: ReportCursor | undefined) {
  return cursor ? or(lt(submittedAt, new Date(cursor.at)), and(eq(submittedAt, new Date(cursor.at)), lt(id, cursor.id))) : undefined;
}

function newestFirst(left: { submittedAt: Date; id: string }, right: { submittedAt: Date; id: string }) {
  return right.submittedAt.getTime() - left.submittedAt.getTime() || (left.id < right.id ? 1 : left.id > right.id ? -1 : 0);
}

// Newest first across both tables; one extra row decides whether another page exists. The cursor is bound to
// the community (or the staff list) it came from.
export function reportPage(db: ReadDatabase, scope: ReportScope, name: "owner" | "staff", key: string, query: ChatReportListQuery) {
  const cursor = decodeCursor(query.cursor, name, key);
  const shared = sharedReportQuery(db).where(and(scope.shared, olderThan(chatMessageReport.submittedAt, chatMessageReport.id, cursor)))
    .orderBy(desc(chatMessageReport.submittedAt), desc(chatMessageReport.id)).limit(query.limit + 1).all();
  const direct = directReportQuery(db).where(and(scope.direct, olderThan(directMessageReport.submittedAt, directMessageReport.id, cursor)))
    .orderBy(desc(directMessageReport.submittedAt), desc(directMessageReport.id)).limit(query.limit + 1).all();
  const meetup = meetupPhotoReportQuery(db).where(and(scope.meetupPhoto, olderThan(meetupPhotoReport.submittedAt, meetupPhotoReport.id, cursor)))
    .orderBy(desc(meetupPhotoReport.submittedAt), desc(meetupPhotoReport.id)).limit(query.limit + 1).all();
  const rows: JoinedReport[] = [...shared, ...direct, ...meetup].sort((left, right) => newestFirst(left.report, right.report));
  const items = rows.slice(0, query.limit);
  const last = items.at(-1);
  const next = rows.length > query.limit && last
    ? Buffer.from(JSON.stringify({ scope: name, key, at: last.report.submittedAt.getTime(), id: last.report.id })).toString("base64url")
    : null;
  return { rows: items, nextCursor: next };
}

// What a reporter sees of their own reports, newest first across both tables.
export function reporterReceipts(db: ReadDatabase, communityId: string, reporterId: string, limit: number): ChatReportReceipt[] {
  const shared = db.select({
    id: chatMessageReport.id, feed: chatMessageReport.feed, messageId: chatMessageReport.messageId, status: chatMessageReport.status,
    submittedAt: chatMessageReport.submittedAt, expiresAt: chatMessageReport.expiresAt,
  }).from(chatMessageReport)
    .where(and(eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.reporterId, reporterId)))
    .orderBy(desc(chatMessageReport.submittedAt), desc(chatMessageReport.id)).limit(limit).all();
  const direct = db.select({
    id: directMessageReport.id, feed: sql<"direct">`'direct'`, messageId: directMessageReport.messageId, status: directMessageReport.status,
    submittedAt: directMessageReport.submittedAt, expiresAt: directMessageReport.expiresAt,
  }).from(directMessageReport)
    .where(and(eq(directMessageReport.communityId, communityId), eq(directMessageReport.reporterId, reporterId)))
    .orderBy(desc(directMessageReport.submittedAt), desc(directMessageReport.id)).limit(limit).all();
  const meetup = db.select({
    id: meetupPhotoReport.id, feed: sql<"meetup-photo">`'meetup-photo'`, messageId: meetupPhotoReport.photoId, status: meetupPhotoReport.status,
    submittedAt: meetupPhotoReport.submittedAt, expiresAt: meetupPhotoReport.expiresAt,
  }).from(meetupPhotoReport)
    .where(and(eq(meetupPhotoReport.communityId, communityId), eq(meetupPhotoReport.reporterId, reporterId)))
    .orderBy(desc(meetupPhotoReport.submittedAt), desc(meetupPhotoReport.id)).limit(limit).all();
  return [...shared, ...direct, ...meetup].sort(newestFirst).slice(0, limit).map(reportReceipt);
}

export function reportReceipt(report: Pick<ReportRecord, "id" | "feed" | "messageId" | "status" | "submittedAt" | "expiresAt">): ChatReportReceipt {
  return {
    id: report.id, feed: report.feed, messageId: report.messageId, status: report.status,
    submittedAt: report.submittedAt.toISOString(), expiresAt: report.expiresAt.toISOString(),
  };
}

// Reports about the only owner go to staff. Other reports go to the eligible community reviewers.
export function reportAudience(db: ReadDatabase, staffConfigured: boolean, communityId: string, reportedId: string): ChatReportPreview["audience"] {
  const subject = db.select({ role: membership.role }).from(membership).where(and(eq(membership.communityId, communityId), eq(membership.id, reportedId))).get();
  const reviewers = db.select({ role: membership.role }).from(membership).innerJoin(user, eq(user.id, membership.accountId)).where(and(
    eq(membership.communityId, communityId), inArray(membership.role, ["owner", "admin"]), ne(membership.id, reportedId), activeCommunityMember(),
  )).all();
  const hasOwner = reviewers.some(({ role }) => role === "owner");
  if (subject?.role === "owner" && !hasOwner) return staffConfigured ? "staff" : "unavailable";
  if ((subject?.role === "admin" && hasOwner) || reviewers.some(({ role }) => role === "admin")) return "moderators";
  return hasOwner ? "owners" : "unavailable";
}

// One limit for every report a member submits in a community, about shared-feed and direct messages alike.
export function requireReportCapacity(db: ReadDatabase, communityId: string, reporterId: string, now: Date) {
  const since = new Date(now.getTime() - day);
  const shared = db.select({ value: count() }).from(chatMessageReport).where(and(
    eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.reporterId, reporterId), gt(chatMessageReport.submittedAt, since),
  )).get()?.value ?? 0;
  const direct = db.select({ value: count() }).from(directMessageReport).where(and(
    eq(directMessageReport.communityId, communityId), eq(directMessageReport.reporterId, reporterId), gt(directMessageReport.submittedAt, since),
  )).get()?.value ?? 0;
  const meetup = db.select({ value: count() }).from(meetupPhotoReport).where(and(
    eq(meetupPhotoReport.communityId, communityId), eq(meetupPhotoReport.reporterId, reporterId), gt(meetupPhotoReport.submittedAt, since),
  )).get()?.value ?? 0;
  if (shared + direct + meetup >= chatReportDailyLimit) throw new HttpException({ code: "CHAT_REPORT_RATE_LIMITED" }, HttpStatus.TOO_MANY_REQUESTS);
}

// An operation key names one report submission, whichever kind of message it was about.
export function requireUnusedReportOperation(db: ReadDatabase, communityId: string, reporterId: string, operationKey: string) {
  const used = db.select({ id: chatMessageReport.id }).from(chatMessageReport).where(and(
    eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.reporterId, reporterId), eq(chatMessageReport.operationKey, operationKey),
  )).get() ?? db.select({ id: directMessageReport.id }).from(directMessageReport).where(and(
    eq(directMessageReport.communityId, communityId), eq(directMessageReport.reporterId, reporterId), eq(directMessageReport.operationKey, operationKey),
  )).get() ?? db.select({ id: meetupPhotoReport.id }).from(meetupPhotoReport).where(and(
    eq(meetupPhotoReport.communityId, communityId), eq(meetupPhotoReport.reporterId, reporterId), eq(meetupPhotoReport.operationKey, operationKey),
  )).get();
  if (used) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
}

const displayName = (name: string, status: string) => status === "revoked" ? null : name;

// Evidence and reason are available only until the expiry instant, whether or not the purge has run yet.
export function projectReport(row: JoinedReport, now: Date): ChatReportItem {
  const { report } = row;
  const expired = isExpired(report.expiresAt, now);
  return {
    id: report.id,
    feed: report.feed,
    messageId: report.messageId,
    messageVersion: report.messageVersion,
    version: report.version,
    submittedAt: report.submittedAt.toISOString(),
    expiresAt: report.expiresAt.toISOString(),
    expired,
    status: report.status,
    outcome: report.outcome,
    resolvedAt: report.resolvedAt?.toISOString() ?? null,
    note: expired ? null : report.note,
    reporterDisplayName: displayName(row.reporterName, row.reporterStatus),
    reportedDisplayName: displayName(row.reportedName, row.reportedStatus),
    reason: expired ? null : report.reason,
    evidence: expired ? null : {
      text: report.evidenceText,
      attachment: report.attachmentKind && report.attachmentTitle ? { kind: report.attachmentKind, title: report.attachmentTitle } : null,
      photo: report.evidencePhotoId && row.photoWidth && row.photoHeight ? { width: row.photoWidth, height: row.photoHeight } : null,
    },
  };
}

// Marks one open report resolved, once. A retry of the same request replays; any other request against a
// resolved or newer report is stale. Resolving records the outcome only: it removes and suspends nothing.
// Nobody can remove a direct message for a reviewer, so that outcome does not apply to a direct-message report.
export function resolveReport(
  tx: ReportDatabase, report: ReportRecord, input: ResolveChatReport | ResolveStaffChatReport, operationKey: string,
  resolver: { membershipId: string } | { staffAccountId: string },
) {
  if (report.feed === "direct" && input.outcome === "message-removed") {
    throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { outcome: ["A direct message cannot be removed by a reviewer."] } });
  }
  const note = input.note || null;
  const requestFingerprint = fingerprint({ outcome: input.outcome, note, expectedVersion: input.expectedVersion });
  if (report.resolveOperationKey === operationKey) {
    if (report.resolveFingerprint !== requestFingerprint) throw new ConflictException({ code: "MUTATION_OPERATION_CONFLICT" });
    return;
  }
  if (report.status !== "open" || report.version !== input.expectedVersion) throw new ConflictException({ code: "CHAT_REPORT_VERSION_CONFLICT" });
  const values = {
    status: "resolved" as const, version: report.version + 1, outcome: input.outcome, note, resolvedAt: new Date(),
    resolverId: "membershipId" in resolver ? resolver.membershipId : null,
    resolvedByStaffId: "staffAccountId" in resolver ? resolver.staffAccountId : null,
    resolveOperationKey: operationKey, resolveFingerprint: requestFingerprint,
  };
  if (report.feed === "meetup-photo") tx.update(meetupPhotoReport).set(values).where(eq(meetupPhotoReport.id, report.id)).run();
  else if (report.feed === "direct") tx.update(directMessageReport).set(values).where(eq(directMessageReport.id, report.id)).run();
  else tx.update(chatMessageReport).set(values).where(eq(chatMessageReport.id, report.id)).run();
}
