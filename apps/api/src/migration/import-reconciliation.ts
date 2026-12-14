import { chatHistoryReport } from "./chat-history-reconciliation.js";
import type { countChatHistory } from "./chat-history-reconciliation.js";
import type { prepareChatHistory } from "./prepare-chat-history.js";
import type { ReferenceKind, SyntheticCommunity, SyntheticReference } from "./synthetic-fixtures.js";
import type { MeetupDestinationCounts, prepareMeetupHistory } from "./import-meetups.js";
import type { PreparedProfiles } from "./prepare-profiles.js";
import { profileReport } from "./profile-reconciliation.js";
import type { ProfileDestinationCounts } from "./write-profiles.js";
import type { PreparedProtectedHistory } from "./prepare-protected-history.js";
import { emptyProtectedDestination } from "./write-protected-history.js";
import type { ProtectedDestination } from "./write-protected-history.js";

type SourceKind = ReferenceKind | "members" | "passwords" | "googleLinks" | "terms" | "meetups" | "meetupSeries";

type Reason = "invalid-community" | "target-slug-exists" | "missing-operator" | "multiple-operators" | "invalid-operator"
  | "invalid-member" | "duplicate-member-id" | "username-collision" | "email-collision" | "google-subject-collision"
  | "display-name-collision" | "invalid-reference" | "duplicate-reference" | "dangling-member-reference"
  | "destination-write-failed" | "destination-mismatch" | "undated-meetup" | "incomplete-meetup" | "duplicate-meetup-id"
  | "unmapped-meetup-organizer" | "unmapped-reply-meetup" | "unmapped-reply-member" | "invalid-meetup-reply" | "duplicate-meetup-reply"
  | "invalid-meetup-series" | "duplicate-meetup-series" | "invalid-series-occurrence" | "unresolved-joining-details";

export interface ImportIssue {
  reason: Reason;
  source?: { kind: SourceKind; id: number } | { kind: "meetupReplies"; id: number; memberId: number };
}

function disposition(mapped: number, omitted: number, unresolved: number) {
  return { source: mapped + omitted + unresolved, mapped, omitted, unresolved };
}

function sourceCounts(source: SyntheticCommunity, mapped: number, invalidReferences: ReadonlySet<SyntheticReference> | undefined) {
  const entries = (kind: ReferenceKind, omit: boolean) => {
    const rows = source.references.filter((reference) => reference.kind === kind);
    const omitted = omit ? rows.filter((reference) => !invalidReferences?.has(reference)).length : 0;
    return disposition(0, omitted, rows.length - omitted);
  };
  return {
    members: disposition(mapped, 0, source.members.length - mapped),
    passwords: disposition(0, source.members.filter((member) => member.hasPassword).length, 0),
    googleLinks: disposition(0, source.members.filter((member) => member.googleSubject !== null).length, 0),
    terms: disposition(0, source.members.filter((member) => member.acceptedTerms).length, 0),
    sessions: entries("sessions", true),
    accessLinks: entries("accessLinks", true),
    weeklySchedules: entries("weeklySchedules", false),
    datedSchedules: entries("datedSchedules", false),
    scheduleExceptions: entries("scheduleExceptions", false),
  };
}

interface DestinationCounts {
  communities: number;
  accounts: number;
  memberships: number;
  mappings: number;
  credentials: number;
  sessions: number;
}

interface ReconciledDestination {
  communityId: string;
  counts: DestinationCounts;
}

interface ImportEvidence {
  checked?: ReconciledDestination;
  history?: ReturnType<typeof prepareMeetupHistory> | undefined;
  checkedMeetups?: MeetupDestinationCounts | undefined;
  chat?: ReturnType<typeof prepareChatHistory> | undefined;
  checkedChat?: ReturnType<typeof countChatHistory> | undefined;
  preparedProtection?: PreparedProtectedHistory | undefined;
  checkedProtection?: ProtectedDestination | undefined;
  invalidReferences?: ReadonlySet<SyntheticReference>;
  profiles?: PreparedProfiles | undefined;
  checkedProfiles?: ProfileDestinationCounts | undefined;
}

const emptyDestination: DestinationCounts = { communities: 0, accounts: 0, memberships: 0, mappings: 0, credentials: 0, sessions: 0 };
const emptyMeetups: MeetupDestinationCounts = { meetups: 0, meetupMappings: 0, meetupReplies: 0, meetupAttendanceNoticesDue: 0 };

export function importReport(outcome: "committed" | "dry-run" | "refused", source: SyntheticCommunity, issues: ImportIssue[], evidence: ImportEvidence = {}) {
  const { checked, invalidReferences, history, checkedMeetups, chat, checkedChat,
    profiles, checkedProfiles, preparedProtection, checkedProtection } = evidence;
  const chatReport = source.chatHistory && chat && chatHistoryReport(outcome, source.chatHistory, chat, checkedChat);
  const profile = profiles && profileReport(outcome, profiles, checkedProfiles);
  const series = source.meetupHistory?.series;
  const noMeetups = series ? { ...emptyMeetups, meetupSeries: 0, meetupSeriesMappings: 0,
    meetupSeriesRules: 0, meetupSeriesCancellations: 0 } : emptyMeetups;
  const acceptedMeetups = outcome === "refused" ? noMeetups : checkedMeetups ?? noMeetups;
  const meetupCounts = source.meetupHistory && history ? {
    meetups: disposition(acceptedMeetups.meetups, history.omittedMeetups,
      source.meetupHistory.meetups.length - acceptedMeetups.meetups - history.omittedMeetups),
    meetupReplies: disposition(acceptedMeetups.meetupReplies, history.omittedReplies,
      source.meetupHistory.replies.length - acceptedMeetups.meetupReplies - history.omittedReplies),
  } : {};
  const seriesCounts = series ? {
    meetupSeries: disposition(acceptedMeetups.meetupSeries ?? 0, 0, series.length - (acceptedMeetups.meetupSeries ?? 0)),
    meetupSeriesRules: disposition(acceptedMeetups.meetupSeriesRules ?? 0, 0,
      series.reduce((total, row) => total + row.rules.length + 1, 0) - (acceptedMeetups.meetupSeriesRules ?? 0)),
    meetupSeriesCancellations: disposition(acceptedMeetups.meetupSeriesCancellations ?? 0, 0,
      series.reduce((total, row) => total + row.cancellations.length, 0) - (acceptedMeetups.meetupSeriesCancellations ?? 0)),
  } : {};
  const acceptedProtection = outcome === "refused" ? emptyProtectedDestination : checkedProtection ?? emptyProtectedDestination;
  const protectionCounts = preparedProtection && (() => {
    const counts = (kind: keyof typeof preparedProtection.totals) => disposition(
      acceptedProtection[kind], preparedProtection.omitted[kind],
      preparedProtection.totals[kind] - acceptedProtection[kind] - preparedProtection.omitted[kind],
    );
    return {
      messagePhotos: counts("messagePhotos"),
      meetupLinks: counts("meetupLinks"),
      attendanceNotices: { ...counts("attendanceNotices"), redacted: acceptedProtection.redactedAttendanceNotices },
    };
  })();
  return {
    outcome,
    counts: { ...sourceCounts(source, outcome === "refused" ? 0 : checked?.counts.mappings ?? 0, invalidReferences),
      ...meetupCounts, ...seriesCounts, ...chatReport?.counts, ...profile?.counts, ...protectionCounts },
    issues: [...issues, ...(history?.issues ?? []), ...(chatReport?.issues ?? []), ...(profile?.issues ?? []), ...(preparedProtection?.issues ?? [])],
    ...(outcome === "committed" && checked ? { communityId: checked.communityId } : {}),
    checkedDestination: { ...(checked?.counts ?? emptyDestination), ...(history && (checkedMeetups ?? noMeetups)),
      ...chatReport?.checkedDestination, ...profile?.checkedDestination,
      ...(preparedProtection && (checkedProtection ?? emptyProtectedDestination)) },
    destination: { ...(outcome === "committed" && checked ? checked.counts : emptyDestination),
      ...(history && (outcome === "committed" ? acceptedMeetups : noMeetups)), ...chatReport?.destination, ...profile?.destination,
      ...(preparedProtection && (outcome === "committed" ? acceptedProtection : emptyProtectedDestination)) },
  };
}
