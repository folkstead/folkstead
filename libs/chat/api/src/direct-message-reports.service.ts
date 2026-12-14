import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { chatReportBackupDays, chatReportEvidenceDays } from "#chat/contracts";
import type { ChatReportPreview, ChatReportReceipt, CreateChatReport } from "#chat/contracts";
import {
  purgeExpiredChatReports, reportAudience, reportReceipt, requireReportCapacity, requireUnusedReportOperation,
} from "./chat-report-records.js";
import type { ReportDatabase } from "./chat-report-records.js";
import { livePhoto, retainPhoto } from "./chat-photo-records.js";
import { fingerprint, pollEvidence } from "#messaging/api";
import type { Database } from "#platform/api";
import { directMessageFor, directMessageReport, directParticipant, directPhotosShown, missingDirectMessage } from "#direct-messages/api";
import { APP_CONFIG, DATABASE } from "#platform/api";
import type { Participant } from "#direct-messages/api";

const day = 86_400_000;

// Reporting a direct message follows the shared-feed reporting rules. The evidence is that one message's text and
// photo, and the report keeps no link to the rest of the conversation for reviewers. The reported message is read with
// Direct Messages' own access rule, which needs only the database, so Chat runs without the Direct Messages module.
interface ReportConfig {
  staffEmails: readonly string[];
}

@Injectable()
export class DirectMessageReportsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: ReportConfig,
  ) {}

  preview(accountId: string, communityId: string, conversationId: string, messageId: string): ChatReportPreview {
    return this.db.transaction((tx) => {
      const participant = directParticipant(tx, accountId, communityId, conversationId);
      const target = this.target(tx, participant, messageId);
      if (target.removedAt) throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
      return {
        audience: reportAudience(tx, this.config.staffEmails.length > 0, communityId, target.authorId),
        messageVersion: target.version,
        hasOpenReport: this.openReport(tx, participant, messageId) !== undefined,
        evidenceDays: chatReportEvidenceDays,
        backupDays: chatReportBackupDays,
      };
    });
  }

  submit(accountId: string, communityId: string, conversationId: string, messageId: string, operationKey: string, input: CreateChatReport): ChatReportReceipt {
    purgeExpiredChatReports(this.db);
    const reason = input.reason || null;
    const requestFingerprint = fingerprint({ feed: "direct", conversationId, messageId, expectedMessageVersion: input.expectedMessageVersion, expectedAudience: input.expectedAudience, reason });
    return this.db.transaction((tx) => {
      const participant = directParticipant(tx, accountId, communityId, conversationId);
      const { member } = participant;
      // A retry after a lost response returns the original report, even once it has been resolved.
      const original = tx.select().from(directMessageReport).where(and(
        eq(directMessageReport.communityId, communityId), eq(directMessageReport.reporterId, member.id), eq(directMessageReport.operationKey, operationKey),
      )).get();
      if (original) {
        if (original.fingerprint !== requestFingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
        return reportReceipt({ ...original, feed: "direct" });
      }
      requireUnusedReportOperation(tx, communityId, member.id, operationKey);
      const target = this.target(tx, participant, messageId);
      const open = this.openReport(tx, participant, messageId);
      if (open) return reportReceipt({ ...open, feed: "direct" });
      if (target.removedAt || target.version !== input.expectedMessageVersion) throw new ConflictException({ code: "CHAT_VERSION_CONFLICT" });
      // The audience is fixed here, from the roles now, and is what the reporter was shown.
      const audience = reportAudience(tx, this.config.staffEmails.length > 0, communityId, target.authorId);
      if (input.expectedAudience !== undefined && input.expectedAudience !== audience) {
        throw new ConflictException({ code: "CHAT_REPORT_AUDIENCE_CHANGED" });
      }
      if (audience === "unavailable") throw new ConflictException({ code: "CHAT_REPORT_NO_REVIEWER" });
      const now = new Date();
      requireReportCapacity(tx, communityId, member.id, now);
      // The report keeps the photo the reporter can see for its evidence window, even if the message is removed meanwhile.
      const photo = directPhotosShown(participant) ? livePhoto(tx, communityId, messageId) : undefined;
      const expiresAt = new Date(now.getTime() + chatReportEvidenceDays * day);
      if (photo) retainPhoto(tx, photo.id, expiresAt);
      const created = tx.insert(directMessageReport).values({
        id: randomUUID(), communityId, conversationId: participant.conversation.id, messageId, messageVersion: target.version, reporterId: member.id,
        reportedId: target.authorId, audience, operationKey, fingerprint: requestFingerprint, evidenceText: pollEvidence(target.body, target.poll),
        evidencePhotoId: photo?.id ?? null, reason, submittedAt: now, expiresAt,
      }).returning().get();
      return reportReceipt({ ...created, feed: "direct" });
    }, { behavior: "immediate" });
  }

  // Only a message the other participant sent can be reported.
  private target(tx: ReportDatabase, participant: Participant, messageId: string) {
    const message = directMessageFor(tx, participant, messageId);
    if (!message) throw missingDirectMessage();
    if (message.authorId === participant.member.id) throw new BadRequestException({ code: "CHAT_REPORT_OWN_MESSAGE" });
    return message;
  }

  private openReport(tx: ReportDatabase, { member, conversation }: Participant, messageId: string) {
    return tx.select().from(directMessageReport).where(and(
      eq(directMessageReport.communityId, conversation.communityId), eq(directMessageReport.conversationId, conversation.id),
      eq(directMessageReport.messageId, messageId), eq(directMessageReport.reporterId, member.id), eq(directMessageReport.status, "open"),
    )).get();
  }
}
