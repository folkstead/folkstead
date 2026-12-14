import { useEffect, useState } from "react";
import { communityPath } from "#platform/web";

export function quickInvitePath(communityId: string, inviteId?: string) {
  return communityPath(communityId) + "/meetups/quick-invites" + (inviteId ? "/" + encodeURIComponent(inviteId) : "");
}

export function quickInviteLocation({ mode, place, address }: { mode: string; place: string; address: string }) {
  return mode === "online" ? "Online" : [place, address].filter(Boolean).join(" · ");
}

/** Keeps an open page or Chat card current at its next start time, including after a suspended tab resumes. */
export function useInviteTime(starts: readonly { startAt: string }[]) {
  const [observed, setObserved] = useState(Date.now);
  const now = Math.max(observed, Date.now());
  const next = Math.min(...starts.map(({ startAt }) => Date.parse(startAt)).filter((time) => time > now));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const check = () => setObserved(Date.now());
    const timer = window.setTimeout(check, Math.max(0, next - Date.now()));
    window.addEventListener("focus", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
    };
  }, [next]);
  return now;
}
