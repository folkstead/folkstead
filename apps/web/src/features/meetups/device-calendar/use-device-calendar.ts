import { App } from "@capacitor/app";
import { useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useRef, useState } from "react";
import type { Community } from "../../../../../../libs/contracts/src/community";
import type { MeetupDetail } from "../../../../../../libs/contracts/src/meetup";
import { isNative, urls } from "../../../native";
import { NoticeContext } from "../../../state";
import { calendarLinkExists, calendarSyncFor, meetupSnapshot } from "./calendar-sync";
import { pluginCalendar } from "./plugin-calendar";

/** Brings phone calendar events up to date when the app opens or returns to the foreground. Signed out, it does nothing. */
export function useCalendarSyncOnOpen(account: string | undefined) {
  useEffect(() => {
    if (!isNative || account === undefined) return;
    const sync = () => void calendarSyncFor(account).syncAll();
    sync();
    const resume = App.addListener("resume", sync);
    return () => void resume.then((handle) => handle.remove());
  }, [account]);
}

type AddState = "idle" | "explaining" | "adding" | "denied" | "failed";

/** The phone calendar state for one Meetup page: whether it is linked, and the member-driven add flow. */
export function useDeviceCalendar(
  account: string,
  community: Pick<Community, "id" | "slug">,
  meetup: Pick<MeetupDetail, "id" | "title" | "startAt" | "durationMinutes" | "status">,
  unavailable: boolean,
  refresh: () => Promise<void>,
) {
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const [linked, setLinked] = useState(() => isNative && calendarLinkExists(account, community.id, meetup.id));
  const [state, setState] = useState<AddState>("idle");
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const refreshRef = useRef(refresh);
  const { id, title, startAt, durationMinutes, status } = meetup;
  useEffect(() => {
    refreshRef.current = refresh;
  });
  useEffect(() => {
    if (state === "explaining") continueButton.current?.focus();
  }, [state]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // Syncs this Meetup's event, then re-reads whether it is still linked. Runs on load and when the loaded Meetup changes.
  useEffect(() => {
    if (!isNative) return;
    void calendarSyncFor(account).syncMeetup(meetupSnapshot(community.id, { id, title, startAt, durationMinutes, status })).then(() => {
      if (mounted.current) setLinked(calendarLinkExists(account, community.id, id));
    });
  }, [account, community.id, id, title, startAt, durationMinutes, status]);
  // On resume this page's copy may be old, so never sync from it: refresh the page (a change syncs above), and let syncAll load fresh state.
  useEffect(() => {
    if (!isNative) return;
    const resume = App.addListener("resume", () => {
      void refreshRef.current();
      void calendarSyncFor(account).syncAll().then(() => {
        if (mounted.current) setLinked(calendarLinkExists(account, community.id, id));
      });
    });
    return () => void resume.then((handle) => handle.remove());
  }, [account, community.id, id]);
  useEffect(() => {
    if (!isNative || !unavailable) return;
    void calendarSyncFor(account).syncAll().then(() => {
      if (mounted.current) setLinked(calendarLinkExists(account, community.id, id));
    });
  }, [account, community.id, id, unavailable]);

  async function add() {
    const location = router.buildLocation({ to: "/c/$slug/meetups/$meetupId", params: { slug: community.slug, meetupId: id } });
    const url = new URL(urls.share(location.href)).href;
    try {
      await calendarSyncFor(account).add(community.id, { id, title, startAt, durationMinutes }, url);
      if (!mounted.current) return;
      setLinked(true);
      setState("idle");
      notice("Added to your phone’s calendar.");
    } catch {
      if (mounted.current) setState("failed");
    }
  }

  async function run(request: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setState("adding");
    try {
      let access = await pluginCalendar.access();
      if (access !== "granted" && !request) {
        setState("explaining");
        return;
      }
      if (access !== "granted") access = await pluginCalendar.requestAccess();
      if (!mounted.current) return;
      if (access !== "granted") setState("denied");
      else await add();
    } catch {
      if (mounted.current) setState("failed");
    } finally {
      inFlight.current = false;
    }
  }

  return {
    linked,
    state,
    addButton,
    continueButton,
    start: () => void run(false),
    continueAdd: () => void run(true),
    dismiss: () => {
      setState("idle");
      addButton.current?.focus();
    },
  };
}
