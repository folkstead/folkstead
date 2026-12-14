import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { ChatReportListQuery, ResolveStaffChatReport, StaffChatReportItem, StaffChatReportList, StaffSession } from "#chat/contracts";
import { chatPhoto, findReport, isExpired, missingReport, projectReport, purgeExpiredChatReports, reportPage, resolveReport, staffReports } from "#chat/api";
import type { JoinedReport, ReportDatabase, ReportRecord } from "#chat/api";
import type { AppConfig } from "../config.js";
import type { Database } from "#platform/api";
import { staffAccessLog } from "../db/schema.js";
import { APP_CONFIG, DATABASE } from "#platform/api";
import { isStaff, requireStaff } from "./staff-account.js";
import { ChatPhotoFiles, photoNotFound } from "#chat/api";

function project(row: JoinedReport, now: Date): StaffChatReportItem {
  return { ...projectReport(row, now), communityId: row.report.communityId, communityName: row.communityName };
}

// Platform staff see the reports about a community's only owner, and nothing else in any community.
// Every call that reaches a report is logged in the same transaction as the read or write.
@Injectable()
export class StaffReportsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(ChatPhotoFiles) private readonly photoFiles: ChatPhotoFiles,
  ) {}

  session(accountId: string): StaffSession {
    return { staff: this.isStaff(this.db, accountId) };
  }

  list(accountId: string, query: ChatReportListQuery): StaffChatReportList {
    this.purge();
    return this.db.transaction((tx) => {
      this.requireStaff(tx, accountId);
      const now = new Date();
      const page = reportPage(tx, staffReports(), "staff", "staff", query);
      this.log(tx, accountId, null, "list", now);
      return { items: page.rows.map((row) => project(row, now)), nextCursor: page.nextCursor };
    });
  }

  detail(accountId: string, reportId: string): StaffChatReportItem {
    this.purge();
    return this.db.transaction((tx) => {
      this.requireStaff(tx, accountId);
      const found = findReport(tx, staffReports(), reportId);
      if (!found) throw missingReport();
      const now = new Date();
      this.log(tx, accountId, found.report, "view", now);
      return project(found, now);
    });
  }

  async evidencePhoto(accountId: string, reportId: string) {
    this.purge();
    const photo = this.db.transaction((tx) => {
      this.requireStaff(tx, accountId);
      const found = findReport(tx, staffReports(), reportId);
      if (!found?.report.evidencePhotoId || isExpired(found.report.expiresAt, new Date())) throw photoNotFound();
      this.log(tx, accountId, found.report, "view", new Date());
      return tx.select().from(chatPhoto).where(eq(chatPhoto.id, found.report.evidencePhotoId)).get();
    });
    if (!photo) throw photoNotFound();
    return this.photoFiles.read(photo.communityId, photo.storageKey);
  }

  resolve(accountId: string, reportId: string, operationKey: string, input: ResolveStaffChatReport): StaffChatReportItem {
    this.purge();
    return this.db.transaction((tx) => {
      this.requireStaff(tx, accountId);
      const found = findReport(tx, staffReports(), reportId);
      if (!found) throw missingReport();
      resolveReport(tx, found.report, input, operationKey, { staffAccountId: accountId });
      const now = new Date();
      this.log(tx, accountId, found.report, "resolve", now);
      const resolved = findReport(tx, staffReports(), reportId);
      if (!resolved) throw missingReport();
      return project(resolved, now);
    }, { behavior: "immediate" });
  }

  // Expired evidence goes with its photo file, once nothing else needs it.
  private purge() {
    purgeExpiredChatReports(this.db);
    void this.photoFiles.sweep();
  }

  private isStaff(db: Pick<ReportDatabase, "select">, accountId: string) {
    return isStaff(db, this.config, accountId);
  }

  private requireStaff(tx: ReportDatabase, accountId: string) {
    requireStaff(tx, this.config, accountId);
  }

  private log(tx: ReportDatabase, staffAccountId: string, report: ReportRecord | null, action: "list" | "view" | "resolve", createdAt: Date) {
    const direct = report?.feed === "direct";
    const meetupPhoto = report?.feed === "meetup-photo";
    tx.insert(staffAccessLog).values({
      id: randomUUID(), staffAccountId, reportId: report && !direct && !meetupPhoto ? report.id : null,
      directReportId: report && direct ? report.id : null, meetupPhotoReportId: report && meetupPhoto ? report.id : null, action, createdAt,
    }).run();
  }
}
