import { Link } from "@tanstack/react-router";
import { staffChatReportItemSchema, staffChatReportListSchema } from "@folkstead/contracts/chat-reports";
import type { StaffChatReportItem, StaffChatReportList } from "@folkstead/contracts/chat-reports";
import { PageHeader } from "@folkstead/ui/controls";
import { api, routeResourceError } from "#platform/web";
import { ReportDetailView, ReportList, staffOutcomes } from "#community-admin/web";

/*
 * The staff reports pages and what their routes load. The router downloads this module when staff first open one of
 * these pages, so members never download it.
 */

export function loadStaffReports(signal: AbortSignal) {
  return api("/api/staff/chat-reports", staffChatReportListSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

export function loadStaffReport(reportId: string, signal: AbortSignal) {
  return api("/api/staff/chat-reports/" + encodeURIComponent(reportId), staffChatReportItemSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

const staffNote = "Staff can see reported messages only, and each view is logged.";

/** Platform staff review the reports about a community's only owner. They reach nothing else in the community. */
export function StaffReportsPage({ initial }: { initial: StaffChatReportList }) {
  return <>
    <PageHeader plain title="Staff Reports" back={{ label: "Your Communities", link: <Link to="/communities" /> }}>{staffNote}</PageHeader>
    <ReportList initial={initial}
      loadMore={(cursor) => api("/api/staff/chat-reports?cursor=" + encodeURIComponent(cursor), staffChatReportListSchema)}
      link={(report, content) => <Link to="/staff/reports/$reportId" params={{ reportId: report.id }}>{content}</Link>} />
  </>;
}

export function StaffReportPage({ initial }: { initial: StaffChatReportItem }) {
  return <>
    <PageHeader plain title="Report Details" back={{ label: "Staff Reports", link: <Link to="/staff/reports" /> }} />
    <ReportDetailView key={initial.id} initial={initial} path={"/api/staff/chat-reports/" + encodeURIComponent(initial.id)}
      schema={staffChatReportItemSchema} outcomes={staffOutcomes} messageLink={() => null}
      guidance={<p>{staffNote}</p>} />
  </>;
}
