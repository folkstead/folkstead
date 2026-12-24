import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ComponentType } from "react";
import type { MeetupDetail, MeetupRsvp } from "@folkstead/contracts/meetup";
import { dashboardReplyDetailSchema } from "#communities/contracts";
import type { DashboardMeetup, DashboardReplyDetail } from "#communities/contracts";
import { accessDenied, api, ApiError, communityPath } from "#platform/web";
import type { OnDemand } from "#platform/web";
import { byStart } from "./your-week";

type Reply = Pick<MeetupDetail, "id" | "mode" | "proposalRevision" | "canRsvp" | "ownRsvp" | "ownAttendanceShown">;
interface Attempt { key: string; control: string; input: MeetupRsvp }
interface Target { communityId: string; claim: string; id: string; agenda: boolean }
interface Entry extends Target { attempt?: Attempt }
type VisitDetail = DashboardReplyDetail & { agenda: boolean };

interface ControlProps {
  community: { id: string; slug: string };
  meetup: Reply;
  namesOn: boolean;
  offersName: boolean;
  held: boolean;
  agendaTitle?: string | undefined;
  onDenied: () => Promise<void>;
  inline: {
    path: string;
    read: (refreshPage?: boolean) => Promise<Reply>;
    start: (attempt: Attempt) => void;
    settled: (attempt: Attempt, detached: boolean) => void;
    message: string;
    setMessage: (message: string) => void;
    proposalChanged?: (message: string, refreshPage: boolean) => void;
    retry: Attempt | undefined;
    editing: (open: boolean) => void;
  };
}
export type DashboardControl = OnDemand<ComponentType<ControlProps>>;

// The dashboard only lists materialized occurrences. Their ids are stable across edits.
const keyOf = ({ communityId, id }: Target | DashboardMeetup) => communityId + ":" + id;
const pathOf = ({ communityId, claim, id }: Target) => communityPath(communityId) + "/meetups/" + id + "/dashboard-reply/" + claim;

async function readReply(target: Target, signal: AbortSignal) {
  const detail = await api(pathOf(target), dashboardReplyDetailSchema, { signal, cache: "no-store" });
  const { row, ownRsvp } = detail;
  if (keyOf(row) !== keyOf(target) || row.reply.claim !== target.claim || !row.reply.canRsvp ||
    row.reply.replyVersion !== ownRsvp.version || row.ownAnswer !== ownRsvp.answer) throw new Error("Invalid dashboard reply");
  return detail;
}

function currentReply({ row, ownRsvp, ownAttendanceShown }: DashboardReplyDetail): Reply {
  return { id: row.id, mode: row.reply.mode, proposalRevision: row.reply.proposalRevision, canRsvp: row.reply.canRsvp, ownRsvp, ownAttendanceShown: ownAttendanceShown ?? false };
}

/** Only the ids and unresolved operations survive hiding. All rendered data belongs to the current visible visit. */
export function useDashboardReplies() {
  const entries = useRef(new Map<string, Entry>());
  const editing = useRef(new Map<string, Target>());
  const visit = useRef(new AbortController());
  const [messages, setMessages] = useState(new Map<string, string>());
  const [agendaMessage, setAgendaMessage] = useState("");
  const [details, setDetails] = useState(new Map<string, VisitDetail>());
  const [attempts, setAttempts] = useState(new Map<string, Attempt>());

  const hide = useCallback((forget = false) => {
    visit.current.abort();
    visit.current = new AbortController();
    editing.current.clear();
    if (forget) entries.current.clear();
    setMessages(new Map());
    setAgendaMessage("");
    setDetails(new Map());
    setAttempts(new Map());
  }, []);
  useLayoutEffect(() => {
    visit.current = new AbortController();
    return () => visit.current.abort();
  }, []);

  const recheck = useCallback(async (signal: AbortSignal) => {
    const targets = new Map<string, Entry>([...editing.current, ...entries.current]);
    const reads = await Promise.all([...targets].map(async ([key, target]) => {
      try {
        return { key, target, detail: await readReply(target, signal) };
      } catch (error) {
        if (!accessDenied(error) || (error instanceof ApiError && error.status === 401)) throw error;
        if (!signal.aborted) entries.current.delete(key);
        return { key, target, detail: undefined };
      }
    }));
    return (waiting: DashboardMeetup[]) => {
      const fresh = new Map<string, VisitDetail>();
      const retries = new Map<string, Attempt>();
      const denied = new Set<string>();
      for (const { key, target, detail } of reads) {
        if (!detail) {
          denied.add(key + target.claim);
          continue;
        }
        const { attempt } = target;
        // A response can settle the exact attempt while these private reads are in flight.
        if (attempt && entries.current.get(key)?.attempt === attempt && attempt.input.proposalRevision === detail.row.reply.proposalRevision &&
          attempt.input.expectedRsvpVersion === detail.ownRsvp.version) retries.set(key, attempt);
        else if (detail.ownRsvp.answer && !target.agenda) {
          entries.current.set(key, { communityId: target.communityId, id: target.id, claim: target.claim, agenda: false });
        }
        else entries.current.delete(key);
        if (detail.ownRsvp.answer || retries.has(key) || editing.current.has(key)) fresh.set(key, { ...detail, agenda: target.agenda });
      }
      setAttempts(retries);
      setDetails(fresh);
      return waiting.filter((row) => !denied.has(keyOf(row) + row.reply?.claim));
    };
  }, []);

  const rows = (waiting: DashboardMeetup[]) => {
    const all = new Map(waiting.map((row) => [keyOf(row), row]));
    for (const [key, detail] of details) if (!detail.agenda) all.set(key, detail.row);
    return [...all.values()].sort(byStart);
  };

  function actions(row: DashboardMeetup, Control: ComponentType<ControlProps> | undefined, held: boolean,
    refresh: () => void, denied: () => Promise<void>, agenda = false) {
    if (!Control || !row.reply?.canRsvp) return null;
    const { communityId, id, reply: { claim, mode, proposalRevision, namesOn, replyVersion } } = row;
    const target = { communityId, id, claim, agenda };
    const key = keyOf(target);
    const path = pathOf(target);
    const detail = details.get(key);
    const signal = visit.current.signal;
    return <div className={agenda ? "dashboard-agenda-reply" : "dashboard-reply"} role="group" aria-label={`Reply to ${row.title} in ${row.communityName}`}>
      <Control key={claim} community={{ id: communityId, slug: row.communitySlug }} held={held} agendaTitle={agenda ? row.title : undefined}
        meetup={detail ? currentReply(detail) : { id, mode, proposalRevision, canRsvp: true, ownAttendanceShown: false,
          ownRsvp: { answer: row.ownAnswer ?? null, version: replyVersion, participationMode: null, declineReason: null } }}
        namesOn={namesOn && detail?.ownAttendanceShown !== undefined}
        offersName={namesOn && !row.viewerIsOrganizer}
        onDenied={async () => {
          if (signal.aborted) return;
          entries.current.delete(key);
          await denied();
        }}
        inline={{
          path, retry: attempts.get(key), message: messages.get(path) ?? "",
          setMessage(message) {
            if (signal.aborted) return;
            if (agenda && !message) setAgendaMessage("");
            setMessages((previous) => {
              const next = new Map(previous);
              if (message) next.set(path, message);
              else next.delete(path);
              return next;
            });
          },
          ...(agenda && { proposalChanged(message: string, refreshPage: boolean) {
            if (signal.aborted) return;
            setAgendaMessage(message);
            if (refreshPage) refresh();
          } }),
          editing(open) {
            if (open) editing.current.set(key, target);
            else editing.current.delete(key);
          },
          start(attempt) {
            entries.current.set(key, { ...target, attempt });
            setAttempts((previous) => new Map(previous).set(key, attempt));
          },
          settled(attempt, detached) {
            if (signal.aborted || entries.current.get(key)?.attempt !== attempt) return;
            entries.current.set(key, target);
            setAttempts((previous) => { const next = new Map(previous); next.delete(key); return next; });
            if (detached) refresh();
          },
          async read(refreshPage = true) {
            const latest = await readReply(target, signal);
            signal.throwIfAborted();
            if (latest.ownRsvp.answer && !agenda) entries.current.set(key, target);
            else entries.current.delete(key);
            setDetails((previous) => new Map(previous).set(key, { ...latest, agenda }));
            if (refreshPage) refresh();
            return currentReply(latest);
          },
        }} />
    </div>;
  }
  return { hide, recheck, rows, actions, agendaMessage };
}
