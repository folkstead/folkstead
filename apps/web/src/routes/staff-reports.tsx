import { Link } from "@tanstack/react-router";
import { staffChatReportItemSchema, staffChatReportListSchema } from "../../../../libs/contracts/src/chat-report";
import type { StaffChatReportItem, StaffChatReportList } from "../../../../libs/contracts/src/chat-report";
import { BackLink, PageHeader } from "../../../../libs/ui/src/controls";
import { api } from "../api";
import { ReportDetailView, ReportList, staffOutcomes } from "../features/chat/report-review";

const staffNote = "Staff can see reported messages only, and each view is logged.";

/** Platform staff review the reports about a community's only owner. They reach nothing else in the community. */
export function StaffReportsPage({ initial }: { initial: StaffChatReportList }) {
  return <>
    <PageHeader title="Staff Reports">{staffNote}</PageHeader>
    <ReportList initial={initial}
      loadMore={(cursor) => api("/api/staff/chat-reports?cursor=" + encodeURIComponent(cursor), staffChatReportListSchema)}
      link={(report, content) => <Link to="/staff/reports/$reportId" params={{ reportId: report.id }}>{content}</Link>} />
  </>;
}

export function StaffReportPage({ initial }: { initial: StaffChatReportItem }) {
  return <>
    <BackLink><Link to="/staff/reports">Back to Staff Reports</Link></BackLink>
    <PageHeader title="Report Details" />
    <ReportDetailView key={initial.id} initial={initial} path={"/api/staff/chat-reports/" + encodeURIComponent(initial.id)}
      schema={staffChatReportItemSchema} outcomes={staffOutcomes} messageLink={() => null}
      guidance={<p className="hint">{staffNote}</p>} />
  </>;
}
