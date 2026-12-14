import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { canAdminister } from "#contracts/community";
import { chatReportBackupDays, chatReportEvidenceDays, chatReportMineLimit } from "#chat/contracts";
import type { ChatReportDetail, ChatReportList, ChatReportListQuery, ChatReportMine, ChatReportPreview, ChatReportReceipt, ChatReportSummary, CreateChatReport, ResolveChatReport } from "#chat/contracts";
import type { ChatFeed } from "#contracts/chat";
import type { Database } from "#platform/api";
import { chatMessageReport, chatPhoto } from "./schema.js";
import { ChatPhotoFiles, photoNotFound } from "./chat-photo-files.js";
import { livePhoto, retainPhoto } from "./chat-photo-records.js";
import {
  findReport, isExpired, missingReport, openReportCount, communityReports, projectReport, purgeExpiredChatReports, reportAudience, reporterReceipts, reportPage,
  reportReceipt, requireReportCapacity, requireUnusedReportOperation, resolveReport,
} from "./chat-report-records.js";
import type { ReportDatabase } from "./chat-report-records.js";
import { meetup, meetupPhoto } from "#meetups/api/schema";
import { APP_CONFIG, featureEnabled, missingCommunity, DATABASE } from "#platform/api";
import { fingerprint, pollEvidence } from "#messaging/api";
import { ChatService } from "./chat.service.js";

type Member = ReturnType<ChatService["access"]>;
const day = 86_400_000;

interface ReportConfig {
  staffEmails: readonly string[];
}

@Injectable()
export class ChatReportsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(APP_CONFIG) private readonly config: ReportConfig,
    @Inject(ChatPhotoFiles) private readonly photoFiles: ChatPhotoFiles,
  ) {}

  preview(accountId: string, communityId: string, feed: ChatFeed, messageId: string): ChatReportPreview {
    return this.db.transaction((tx) => {
      const member = this.chat.feedAccess(accountId, communityId, feed, tx);
      const target = this.target(tx, member, feed, messageId);
      if (target.removed) throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
      return {
        audience: reportAudience(tx, this.config.staffEmails.length > 0, communityId, target.authorId),
        messageVersion: target.version,
        hasOpenReport: this.openReport(tx, member, feed, messageId) !== undefined,
        evidenceDays: chatReportEvidenceDays,
        backupDays: chatReportBackupDays,
      };
    });
  }

  submit(accountId: string, communityId: string, feed: ChatFeed, messageId: string, operationKey: string, input: CreateChatReport): ChatReportReceipt {
    this.purge();
    const reason = input.reason || null;
    const requestFingerprint = fingerprint({ feed, messageId, expectedMessageVersion: input.expectedMessageVersion, expectedAudience: input.expectedAudience, reason });
    return this.db.transaction((tx) => {
      const member = this.chat.feedAccess(accountId, communityId, feed, tx);
      // A retry after a lost response returns the original report, even once it has been resolved.
      const original = tx.select().from(chatMessageReport).where(and(
        eq(chatMessageReport.communityId, communityId), eq(chatMessageReport.reporterId, member.id), eq(chatMessageReport.operationKey, operationKey),
      )).get();
      if (original) {
        if (original.fingerprint !== requestFingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
        return reportReceipt(original);
      }
      requireUnusedReportOperation(tx, communityId, member.id, operationKey);
      const target = this.target(tx, member, feed, messageId);
      const open = this.openReport(tx, member, feed, messageId);
      if (open) return reportReceipt(open);
      if (target.removed || target.version !== input.expectedMessageVersion) throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
      // The audience is fixed here, from the roles now, and is what the reporter was shown.
      const audience = reportAudience(tx, this.config.staffEmails.length > 0, communityId, target.authorId);
      if (input.expectedAudience !== undefined && input.expectedAudience !== audience) {
        throw new ConflictException({ code: "CHAT_REPORT_AUDIENCE_CHANGED" });
      }
      if (audience === "unavailable") throw new ConflictException({ code: "CHAT_REPORT_NO_REVIEWER" });
      const now = new Date();
      requireReportCapacity(tx, communityId, member.id, now);
      const attachment = target.meetup?.available ? { kind: "meetup" as const, title: target.meetup.title }
        : target.thread?.available ? { kind: "discussion" as const, title: target.thread.title } : null;
      // The report keeps the photo for its evidence window, even if the message is removed meanwhile.
      const photo = target.photo ? livePhoto(tx, communityId, messageId) : undefined;
      if (photo) retainPhoto(tx, photo.id, new Date(now.getTime() + chatReportEvidenceDays * day));
      return reportReceipt(tx.insert(chatMessageReport).values({
        id: randomUUID(), communityId, feed, messageId, messageVersion: target.version, reporterId: member.id, reportedId: target.authorId, audience,
        operationKey, fingerprint: requestFingerprint, evidenceText: pollEvidence(target.body, target.poll), attachmentKind: attachment?.kind ?? null,
        attachmentTitle: attachment?.title ?? null, evidencePhotoId: photo?.id ?? null, reason, submittedAt: now, expiresAt: new Date(now.getTime() + chatReportEvidenceDays * day),
      }).returning().get());
    }, { behavior: "immediate" });
  }

  mine(accountId: string, communityId: string): ChatReportMine {
    return this.db.transaction((tx) => {
      const member = this.chat.access(accountId, communityId, tx);
      return { items: reporterReceipts(tx, communityId, member.id, chatReportMineLimit) };
    });
  }

  list(accountId: string, communityId: string, query: ChatReportListQuery): ChatReportList {
    this.purge();
    return this.db.transaction((tx) => {
      const reviewer = this.reviewer(tx, accountId, communityId);
      const now = new Date();
      const page = reportPage(tx, communityReports(communityId, reviewer), "owner", communityId, query);
      return { items: page.rows.map((row) => projectReport(row, now)), nextCursor: page.nextCursor };
    });
  }

  summary(accountId: string, communityId: string): ChatReportSummary {
    this.purge();
    return this.db.transaction((tx) => {
      const reviewer = this.reviewer(tx, accountId, communityId);
      return { open: openReportCount(tx, communityReports(communityId, reviewer), new Date()) };
    });
  }

  detail(accountId: string, communityId: string, reportId: string): ChatReportDetail {
    this.purge();
    return this.db.transaction((tx) => this.read(tx, this.reviewer(tx, accountId, communityId), reportId));
  }

  // The reported photo, for the eligible reviewer until the evidence expires.
  async evidencePhoto(accountId: string, communityId: string, reportId: string) {
    this.purge();
    const access = () => this.db.transaction((tx) => {
      const found = findReport(tx, communityReports(communityId, this.reviewer(tx, accountId, communityId)), reportId);
      if (!found?.report.evidencePhotoId || isExpired(found.report.expiresAt, new Date())) throw photoNotFound();
      return tx.select().from(chatPhoto).where(and(eq(chatPhoto.communityId, communityId), eq(chatPhoto.id, found.report.evidencePhotoId))).get();
    });
    const photo = access();
    if (!photo) throw photoNotFound();
    const image = await this.photoFiles.read(photo.communityId, photo.storageKey);
    if (access()?.id !== photo.id) throw photoNotFound();
    return image;
  }

  resolve(accountId: string, communityId: string, reportId: string, operationKey: string, input: ResolveChatReport): ChatReportDetail {
    this.purge();
    return this.db.transaction((tx) => {
      const reviewer = this.reviewer(tx, accountId, communityId);
      const found = findReport(tx, communityReports(communityId, reviewer), reportId);
      if (!found) throw missingReport();
      resolveReport(tx, found.report, input, operationKey, { membershipId: reviewer.id });
      return this.read(tx, reviewer, reportId);
    }, { behavior: "immediate" });
  }

  // Expired evidence goes with its photo file, once nothing else needs it.
  private purge() {
    purgeExpiredChatReports(this.db);
    void this.photoFiles.sweep();
  }

  private read(tx: ReportDatabase, reviewer: Member, reportId: string): ChatReportDetail {
    const found = findReport(tx, communityReports(reviewer.communityId, reviewer), reportId);
    if (!found) throw missingReport();
    const { feed, messageId } = found.report;
    // A direct message is private to its conversation, so reviewers get no live state or link for it.
    if (feed === "direct") return { ...projectReport(found, new Date()), liveMessage: null };
    if (feed === "meetup-photo") {
      const now = new Date();
      const evidence = projectReport(found, now);
      const photo = !evidence.expired && featureEnabled(reviewer.community, "meetup-photos") ? tx.select({
        id: meetupPhoto.id, meetupId: meetupPhoto.meetupId, removedAt: meetupPhoto.removedAt, startAt: meetup.startAt,
      }).from(meetupPhoto).innerJoin(meetup, and(eq(meetup.communityId, meetupPhoto.communityId), eq(meetup.id, meetupPhoto.meetupId)))
        .where(and(eq(meetupPhoto.communityId, reviewer.communityId), eq(meetupPhoto.id, messageId), eq(meetup.status, "confirmed"))).get() : undefined;
      const moderationPhoto = photo && !photo.removedAt && photo.startAt <= now ? { id: photo.id, meetupId: photo.meetupId } : undefined;
      return { ...evidence, liveMessage: null, ...(moderationPhoto ? { moderationPhoto } : {}) };
    }
    const live = this.chat.visibleMessage(tx, reviewer, feed, messageId);
    return {
      ...projectReport(found, new Date()),
      liveMessage: { feed, messageId, state: !live ? "unavailable" : live.removed ? "removed" : "available" },
    };
  }

  // Only an active owner or admin may review, and the same not-found answer hides the endpoints from everyone else. Chat's switch is not
  // read: open reports stay reachable while Chat is off, though no new one can be made.
  private reviewer(tx: ReportDatabase, accountId: string, communityId: string) {
    const member = this.chat.member(accountId, communityId, tx);
    if (!canAdminister(member.role)) throw missingCommunity();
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
}
