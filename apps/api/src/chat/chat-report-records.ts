import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { and, desc, eq, isNotNull, lt, lte, ne, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import type { ChatReportItem, ChatReportListQuery, ResolveChatReport, ResolveStaffChatReport } from "../../../../libs/contracts/src/chat-report.js";
import type { AppDatabase } from "../db/database.js";
import { chatMessageReport, community, membership } from "../db/schema.js";
import { fingerprint } from "./chat.service.js";

// Everything the reporting and review flows share. Report rows are read only through these helpers, so they
// can never reach the timeline, changes, search, pins, or live events.
export type ReportDatabase = Pick<AppDatabase, "select" | "insert" | "update">;
export type ReportRow = typeof chatMessageReport.$inferSelect;

const reporter = alias(membership, "report_reporter");
const reported = alias(membership, "report_reported");

export function missingReport() {
  return new NotFoundException({ code: "CHAT_REPORT_NOT_FOUND" });
}

export function isExpired(expiresAt: Date, now: Date) {
  return expiresAt.getTime() <= now.getTime();
}

// Removes the evidence text, attachment note, reason, and resolution note from expired reports and keeps the
// content-free record: members, feed, message, outcome, resolver, and times.
export function purgeExpiredChatReports(db: ReportDatabase, now = new Date()) {
  return db.update(chatMessageReport).set({ evidenceText: null, attachmentKind: null, attachmentTitle: null, reason: null, note: null })
    .where(and(
      lte(chatMessageReport.expiresAt, now),
      or(isNotNull(chatMessageReport.evidenceText), isNotNull(chatMessageReport.attachmentKind), isNotNull(chatMessageReport.attachmentTitle),
        isNotNull(chatMessageReport.reason), isNotNull(chatMessageReport.note)),
    )).run().changes;
}

function reportQuery(db: Pick<ReportDatabase, "select">) {
  return db.select({
    report: chatMessageReport,
    communityName: community.name,
    reporterName: reporter.displayName,
    reporterStatus: reporter.status,
    reportedName: reported.displayName,
    reportedStatus: reported.status,
  }).from(chatMessageReport)
    .innerJoin(community, eq(community.id, chatMessageReport.communityId))
    .innerJoin(reporter, and(eq(reporter.communityId, chatMessageReport.communityId), eq(reporter.id, chatMessageReport.reporterId)))
    .innerJoin(reported, and(eq(reported.communityId, chatMessageReport.communityId), eq(reported.id, chatMessageReport.reportedId)));
}
export type JoinedReport = ReturnType<ReturnType<typeof reportQuery>["all"]>[number];

// Reports disclosed as going to the community's owners, except one about the viewer, who must not know it exists.
// Who may read them follows current roles; the caller has already required the viewer to be an active owner.
export function ownerReports(communityId: string, viewerId: string) {
  return and(eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.audience, "owners"), ne(chatMessageReport.reportedId, viewerId));
}

// Reports disclosed as going to platform staff, whatever the community's owners are now.
export function staffReports() {
  return eq(chatMessageReport.audience, "staff");
}

export function findReport(db: Pick<ReportDatabase, "select">, where: SQL | undefined, reportId: string) {
  return reportQuery(db).where(and(eq(chatMessageReport.id, reportId), where)).get();
}

const cursorSchema = z.strictObject({
  scope: z.enum(["owner", "staff"]), key: z.string().min(1), at: z.number().int().min(0).max(8_640_000_000_000_000), id: z.string().min(1),
});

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

// Newest first, one extra row decides whether another page exists. The cursor is bound to the community
// (or the staff list) it came from.
export function reportPage(
  db: Pick<ReportDatabase, "select">, where: SQL | undefined, scope: "owner" | "staff", key: string, query: ChatReportListQuery,
) {
  const cursor = decodeCursor(query.cursor, scope, key);
  const rows = reportQuery(db).where(and(
    where,
    cursor ? or(lt(chatMessageReport.submittedAt, new Date(cursor.at)), and(eq(chatMessageReport.submittedAt, new Date(cursor.at)), lt(chatMessageReport.id, cursor.id))) : undefined,
  )).orderBy(desc(chatMessageReport.submittedAt), desc(chatMessageReport.id)).limit(query.limit + 1).all();
  const items = rows.slice(0, query.limit);
  const last = items.at(-1);
  const next = rows.length > query.limit && last
    ? Buffer.from(JSON.stringify({ scope, key, at: last.report.submittedAt.getTime(), id: last.report.id })).toString("base64url")
    : null;
  return { rows: items, nextCursor: next };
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
    },
  };
}

// Marks one open report resolved, once. A retry of the same request replays; any other request against a
// resolved or newer report is stale. Resolving records the outcome only: it removes and suspends nothing.
export function resolveReport(
  tx: ReportDatabase, report: ReportRow, input: ResolveChatReport | ResolveStaffChatReport, operationKey: string,
  resolver: { membershipId: string } | { staffAccountId: string },
) {
  const note = input.note || null;
  const requestFingerprint = fingerprint({ outcome: input.outcome, note, expectedVersion: input.expectedVersion });
  if (report.resolveOperationKey === operationKey) {
    if (report.resolveFingerprint !== requestFingerprint) throw new ConflictException({ code: "MUTATION_OPERATION_CONFLICT" });
    return;
  }
  if (report.status !== "open" || report.version !== input.expectedVersion) throw new ConflictException({ code: "CHAT_REPORT_VERSION_CONFLICT" });
  tx.update(chatMessageReport).set({
    status: "resolved", version: report.version + 1, outcome: input.outcome, note, resolvedAt: new Date(),
    resolverId: "membershipId" in resolver ? resolver.membershipId : null,
    resolvedByStaffId: "staffAccountId" in resolver ? resolver.staffAccountId : null,
    resolveOperationKey: operationKey, resolveFingerprint: requestFingerprint,
  }).where(eq(chatMessageReport.id, report.id)).run();
}
