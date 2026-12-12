import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, count, desc, eq, gt, ne } from "drizzle-orm";
import {
  chatReportBackupDays, chatReportDailyLimit, chatReportEvidenceDays, chatReportMineLimit,
} from "../../../../libs/contracts/src/chat-report.js";
import type {
  ChatReportDetail, ChatReportList, ChatReportListQuery, ChatReportMine, ChatReportPreview, ChatReportReceipt, ChatReportSummary,
  CreateChatReport, ResolveChatReport,
} from "../../../../libs/contracts/src/chat-report.js";
import type { ChatFeed } from "../../../../libs/contracts/src/chat.js";
import { activeCommunityMember, missingCommunity } from "../communities/membership.guard.js";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { chatMessageReport, membership, user } from "../db/schema.js";
import { findReport, missingReport, ownerReports, projectReport, purgeExpiredChatReports, reportPage, resolveReport } from "./chat-report-records.js";
import type { ReportDatabase, ReportRow } from "./chat-report-records.js";
import { ChatService, fingerprint } from "./chat.service.js";

type Member = ReturnType<ChatService["access"]>;
const day = 86_400_000;

function receipt(report: ReportRow): ChatReportReceipt {
  return {
    id: report.id, feed: report.feed, messageId: report.messageId, status: report.status,
    submittedAt: report.submittedAt.toISOString(), expiresAt: report.expiresAt.toISOString(),
  };
}

@Injectable()
export class ChatReportsService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  preview(accountId: string, communityId: string, feed: ChatFeed, messageId: string): ChatReportPreview {
    return this.db.transaction((tx) => {
      const member = this.chat.access(accountId, communityId, tx);
      const target = this.target(tx, member, feed, messageId);
      if (target.removed) throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
      return {
        audience: this.audience(tx, communityId, target.authorId),
        messageVersion: target.version,
        hasOpenReport: this.openReport(tx, member, feed, messageId) !== undefined,
        evidenceDays: chatReportEvidenceDays,
        backupDays: chatReportBackupDays,
      };
    });
  }

  submit(accountId: string, communityId: string, feed: ChatFeed, messageId: string, operationKey: string, input: CreateChatReport): ChatReportReceipt {
    purgeExpiredChatReports(this.db);
    const reason = input.reason || null;
    const requestFingerprint = fingerprint({ feed, messageId, expectedMessageVersion: input.expectedMessageVersion, reason });
    return this.db.transaction((tx) => {
      const member = this.chat.access(accountId, communityId, tx);
      // A retry after a lost response returns the original report, even once it has been resolved.
      const original = tx.select().from(chatMessageReport).where(and(
        eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.reporterId, member.id), eq(chatMessageReport.operationKey, operationKey),
      )).get();
      if (original) {
        if (original.fingerprint !== requestFingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
        return receipt(original);
      }
      const target = this.target(tx, member, feed, messageId);
      const open = this.openReport(tx, member, feed, messageId);
      if (open) return receipt(open);
      if (target.removed || target.version !== input.expectedMessageVersion) throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
      // The audience is fixed here, from the roles now, and is what the reporter was shown.
      const audience = this.audience(tx, communityId, target.authorId);
      if (audience === "unavailable") throw new ConflictException({ code: "CHAT_REPORT_NO_REVIEWER" });
      const now = new Date();
      const recent = tx.select({ value: count() }).from(chatMessageReport).where(and(
        eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.reporterId, member.id),
        gt(chatMessageReport.submittedAt, new Date(now.getTime() - day)),
      )).get()?.value ?? 0;
      if (recent >= chatReportDailyLimit) throw new HttpException({ code: "CHAT_REPORT_RATE_LIMITED" }, HttpStatus.TOO_MANY_REQUESTS);
      const attachment = target.meetup ? { kind: "meetup" as const, title: target.meetup.title }
        : target.thread?.available ? { kind: "discussion" as const, title: target.thread.title } : null;
      return receipt(tx.insert(chatMessageReport).values({
        id: randomUUID(), communityId, feed, messageId, messageVersion: target.version, reporterId: member.id, reportedId: target.authorId, audience,
        operationKey, fingerprint: requestFingerprint, evidenceText: target.body, attachmentKind: attachment?.kind ?? null,
        attachmentTitle: attachment?.title ?? null, reason, submittedAt: now, expiresAt: new Date(now.getTime() + chatReportEvidenceDays * day),
      }).returning().get());
    }, { behavior: "immediate" });
  }

  mine(accountId: string, communityId: string): ChatReportMine {
    return this.db.transaction((tx) => {
      const member = this.chat.access(accountId, communityId, tx);
      return {
        items: tx.select().from(chatMessageReport).where(and(eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.reporterId, member.id)))
          .orderBy(desc(chatMessageReport.submittedAt), desc(chatMessageReport.id)).limit(chatReportMineLimit).all().map(receipt),
      };
    });
  }

  list(accountId: string, communityId: string, query: ChatReportListQuery): ChatReportList {
    purgeExpiredChatReports(this.db);
    return this.db.transaction((tx) => {
      const reviewer = this.reviewer(tx, accountId, communityId);
      const now = new Date();
      const page = reportPage(tx, ownerReports(communityId, reviewer.id), "owner", communityId, query);
      return { items: page.rows.map((row) => projectReport(row, now)), nextCursor: page.nextCursor };
    });
  }

  summary(accountId: string, communityId: string): ChatReportSummary {
    purgeExpiredChatReports(this.db);
    return this.db.transaction((tx) => {
      const reviewer = this.reviewer(tx, accountId, communityId);
      const open = tx.select({ value: count() }).from(chatMessageReport).where(and(
        ownerReports(communityId, reviewer.id), eq(chatMessageReport.status, "open"), gt(chatMessageReport.expiresAt, new Date()),
      )).get()?.value ?? 0;
      return { open };
    });
  }

  detail(accountId: string, communityId: string, reportId: string): ChatReportDetail {
    purgeExpiredChatReports(this.db);
    return this.db.transaction((tx) => this.read(tx, this.reviewer(tx, accountId, communityId), reportId));
  }

  resolve(accountId: string, communityId: string, reportId: string, operationKey: string, input: ResolveChatReport): ChatReportDetail {
    purgeExpiredChatReports(this.db);
    return this.db.transaction((tx) => {
      const reviewer = this.reviewer(tx, accountId, communityId);
      const found = findReport(tx, ownerReports(communityId, reviewer.id), reportId);
      if (!found) throw missingReport();
      resolveReport(tx, found.report, input, operationKey, { membershipId: reviewer.id });
      return this.read(tx, reviewer, reportId);
    }, { behavior: "immediate" });
  }

  private read(tx: ReportDatabase, reviewer: Member, reportId: string): ChatReportDetail {
    const found = findReport(tx, ownerReports(reviewer.communityId, reviewer.id), reportId);
    if (!found) throw missingReport();
    const live = this.chat.visibleMessage(tx, reviewer, found.report.feed, found.report.messageId);
    return {
      ...projectReport(found, new Date()),
      liveMessage: { feed: found.report.feed, messageId: found.report.messageId, state: !live ? "unavailable" : live.removed ? "removed" : "available" },
    };
  }

  // Only a current owner may review, and the same not-found answer hides the endpoints from everyone else.
  private reviewer(tx: ReportDatabase, accountId: string, communityId: string) {
    const member = this.chat.access(accountId, communityId, tx);
    if (member.role !== "owner") throw missingCommunity();
    return member;
  }

  // The message as the reporter reads it. Hidden, missing, and other-community messages are all "not found".
  private target(tx: ReportDatabase, member: Member, feed: ChatFeed, messageId: string) {
    const message = this.chat.visibleMessage(tx, member, feed, messageId);
    if (!message?.author) throw new NotFoundException({ code: "CHAT_MESSAGE_NOT_FOUND" });
    if (message.isOwn) throw new BadRequestException({ code: "CHAT_REPORT_OWN_MESSAGE" });
    return { ...message, authorId: message.author.id };
  }

  private openReport(tx: ReportDatabase, member: Member, feed: ChatFeed, messageId: string) {
    return tx.select().from(chatMessageReport).where(and(
      eq(chatMessageReport.communityId, member.communityId), eq(chatMessageReport.feed, feed), eq(chatMessageReport.messageId, messageId),
      eq(chatMessageReport.reporterId, member.id), eq(chatMessageReport.status, "open"),
    )).get();
  }

  // Current owners other than the reported member review; the only owner is reviewed by platform staff.
  private audience(tx: ReportDatabase, communityId: string, reportedId: string): ChatReportPreview["audience"] {
    const otherOwner = tx.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId)).where(and(
      eq(membership.communityId, communityId), eq(membership.role, "owner"), ne(membership.id, reportedId), activeCommunityMember(),
    )).get();
    if (otherOwner) return "owners";
    const reported = tx.select({ role: membership.role }).from(membership).where(and(eq(membership.communityId, communityId), eq(membership.id, reportedId))).get();
    return reported?.role === "owner" && this.config.staffEmails.length > 0 ? "staff" : "unavailable";
  }
}
