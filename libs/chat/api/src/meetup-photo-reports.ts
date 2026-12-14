import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { chatReportBackupDays, chatReportEvidenceDays } from "#contracts/chat-reports";
import type { ChatReportPreview, CreateChatReport } from "#contracts/chat-reports";
import { fingerprint } from "#messaging/api";
import type { MeetupPhotoReports, MeetupPhotoReportTarget } from "#messaging/api";
import { APP_CONFIG } from "#platform/api";
import { retainPhoto } from "./chat-photo-records.js";
import { reportAudience, reportReceipt, requireReportCapacity, requireUnusedReportOperation } from "./chat-report-records.js";
import { meetupPhotoReport } from "./schema.js";

type Transaction = Parameters<MeetupPhotoReports["submit"]>[0];

@Injectable()
export class MeetupPhotoReportsService implements MeetupPhotoReports {
  constructor(@Inject(APP_CONFIG) private readonly config: { staffEmails: readonly string[] }) {}

  preview(tx: Transaction, communityId: string, target: MeetupPhotoReportTarget): ChatReportPreview {
    this.requireOtherUploader(target);
    return {
      audience: reportAudience(tx, this.config.staffEmails.length > 0, communityId, target.uploaderId),
      messageVersion: 1, hasOpenReport: this.open(tx, communityId, target) !== undefined,
      evidenceDays: chatReportEvidenceDays, backupDays: chatReportBackupDays,
    };
  }

  submit(tx: Transaction, communityId: string, target: MeetupPhotoReportTarget, operationKey: string, input: CreateChatReport) {
    this.requireOtherUploader(target);
    const reason = input.reason || null;
    const requestFingerprint = fingerprint({ photoId: target.id, reason, expectedAudience: input.expectedAudience, expectedMessageVersion: input.expectedMessageVersion });
    const original = tx.select().from(meetupPhotoReport).where(and(
      eq(meetupPhotoReport.communityId, communityId), eq(meetupPhotoReport.reporterId, target.memberId), eq(meetupPhotoReport.operationKey, operationKey),
    )).get();
    if (original) {
      if (original.fingerprint !== requestFingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
      return this.receipt(original);
    }
    requireUnusedReportOperation(tx, communityId, target.memberId, operationKey);
    const open = this.open(tx, communityId, target);
    if (open) return this.receipt(open);
    if (input.expectedMessageVersion !== 1) throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
    const audience = reportAudience(tx, this.config.staffEmails.length > 0, communityId, target.uploaderId);
    if (audience === "unavailable") throw new ConflictException({ code: "CHAT_REPORT_NO_REVIEWER" });
    if (input.expectedAudience !== audience) throw new ConflictException({ code: "CHAT_REPORT_AUDIENCE_CHANGED" });
    const now = new Date();
    const expiresAt = new Date(now.getTime() + chatReportEvidenceDays * 86_400_000);
    requireReportCapacity(tx, communityId, target.memberId, now);
    retainPhoto(tx, target.id, expiresAt);
    return this.receipt(tx.insert(meetupPhotoReport).values({
      id: randomUUID(), communityId, photoId: target.id, reporterId: target.memberId, reportedId: target.uploaderId, audience,
      operationKey, fingerprint: requestFingerprint, meetupTitle: target.title, evidencePhotoId: target.id, reason, submittedAt: now, expiresAt,
    }).returning().get());
  }

  private receipt(row: typeof meetupPhotoReport.$inferSelect) {
    return reportReceipt({ ...row, feed: "meetup-photo", messageId: row.photoId });
  }

  private open(tx: Transaction, communityId: string, target: MeetupPhotoReportTarget) {
    return tx.select().from(meetupPhotoReport).where(and(eq(meetupPhotoReport.communityId, communityId), eq(meetupPhotoReport.photoId, target.id),
      eq(meetupPhotoReport.reporterId, target.memberId), eq(meetupPhotoReport.status, "open"),
    )).get();
  }

  private requireOtherUploader(target: MeetupPhotoReportTarget) {
    if (target.uploaderId === target.memberId) throw new BadRequestException({ code: "CHAT_REPORT_OWN_MESSAGE" });
  }
}
