import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { chatReportBackupDays, chatReportEvidenceDays } from "../../../../libs/contracts/src/chat-report.js";
import type { ChatReportPreview, ChatReportReceipt, CreateChatReport } from "../../../../libs/contracts/src/chat-report.js";
import {
  purgeExpiredChatReports, reportAudience, reportReceipt, requireReportCapacity, requireUnusedReportOperation,
} from "../chat/chat-report-records.js";
import type { ReportDatabase } from "../chat/chat-report-records.js";
import { fingerprint } from "../chat/chat.service.js";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { directMessageReport } from "../db/schema.js";
import { DirectMessagesService, missingDirectMessage } from "./direct-messages.service.js";
import type { Participant } from "./direct-messages.service.js";

const day = 86_400_000;

// Reporting a direct message follows the shared-feed reporting rules. The evidence is that one message's text,
// and the report keeps no link to the rest of the conversation for reviewers.
@Injectable()
export class DirectMessageReportsService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(DirectMessagesService) private readonly directMessages: DirectMessagesService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  preview(accountId: string, communityId: string, conversationId: string, messageId: string): ChatReportPreview {
    return this.db.transaction((tx) => {
      const participant = this.directMessages.participant(tx, accountId, communityId, conversationId);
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
    const requestFingerprint = fingerprint({ feed: "direct", conversationId, messageId, expectedMessageVersion: input.expectedMessageVersion, reason });
    return this.db.transaction((tx) => {
      const participant = this.directMessages.participant(tx, accountId, communityId, conversationId);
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
      if (audience === "unavailable") throw new ConflictException({ code: "CHAT_REPORT_NO_REVIEWER" });
      const now = new Date();
      requireReportCapacity(tx, communityId, member.id, now);
      const created = tx.insert(directMessageReport).values({
        id: randomUUID(), communityId, conversationId: participant.conversation.id, messageId, messageVersion: target.version, reporterId: member.id,
        reportedId: target.authorId, audience, operationKey, fingerprint: requestFingerprint, evidenceText: target.body, reason,
        submittedAt: now, expiresAt: new Date(now.getTime() + chatReportEvidenceDays * day),
      }).returning().get();
      return reportReceipt({ ...created, feed: "direct" });
    }, { behavior: "immediate" });
  }

  // Only a message the other participant sent can be reported.
  private target(tx: ReportDatabase, participant: Participant, messageId: string) {
    const message = this.directMessages.message(tx, participant, messageId);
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
