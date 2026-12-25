import { createRoute, notFound, redirect, useRouter } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { useCallback, useEffect, useRef } from "react";
import { z } from "zod";
import { hasFeature } from "@folkstead/contracts/features";
import { accountStorageKey, areaPages, idSearch, onDemand, RouteFailure } from "#platform/web";
import type { CommunityParent, OnDemand, OwnRouter } from "#platform/web";
import { quickInviteRoutes } from "./quick-invite-routes";
import type { MeetupView } from "./resource";
import type { MeetupMessageAction } from "./meetup-welcome";

/** Meetups' pages, downloaded when a member first opens Meetups. A community with Meetups off never downloads them. */
export const meetupsPages = onDemand(() => import("./meetups-pages"));

/** The time polls' pages, downloaded when a member first opens a poll. A community with Find a Time off never downloads them. */
const pollPages = onDemand(() => import("./poll-pages"));
const ideaPages = onDemand(() => import("./activity-ideas-pages"));

/** A poll's pages: Meetups on, and Find a Time too. Off is an unavailable page before anything downloads or is requested. */
async function openPolls(community: { features: readonly string[] }) {
  if (!hasFeature(community, "find-a-time")) notFound({ throw: true });
  return areaPages(community, "meetups", pollPages);
}

const meetupViewStaleMs = 30_000;
const meetupViewCacheMs = 5 * 60_000;

export function meetupRoutes(community: CommunityParent, messageAction?: OnDemand<MeetupMessageAction>) {
  const meetups = createRoute({
    getParentRoute: () => community,
    path: "/meetups",
    validateSearch: (search: Record<string, unknown>): { view?: MeetupView } =>
      search.view === "past" || search.view === "upcoming" ? { view: search.view } : {},
    loaderDeps: ({ search }) => ({ view: search.view ?? "upcoming" }),
    // Views seen or preloaded recently show at once when switching between them. The cache lasts only while
    // the page stays open: leaving it (to a Meetup, another page or community, or signing out) clears it.
    staleTime: meetupViewStaleMs,
    preloadStaleTime: meetupViewStaleMs,
    gcTime: meetupViewCacheMs,
    preloadGcTime: meetupViewCacheMs,
    loader: async ({ context, deps, abortController }) =>
      (await areaPages(context.community, "meetups", meetupsPages)).loadMeetups(context.community.id, deps.view, abortController.signal, hasFeature(context.community, "find-a-time")),
    component: function Meetups() {
      const { MeetupList } = meetupsPages.loaded();
      const router = useRouter();
      const clearViews = useCallback(() => router.clearCache({ filter: (match) => match.routeId === meetups.id }), [router]);
      useEffect(() => clearViews, [clearViews]);
      const view = meetups.useSearch<OwnRouter<typeof meetups>>().view ?? "upcoming";
      // After a live update neither view's loaded data is current: the other is dropped now, and this one once it is left.
      const followed = useRef(false);
      const onFollowed = useCallback(() => {
        followed.current = true;
        clearViews();
      }, [clearViews]);
      useEffect(() => {
        if (followed.current) clearViews();
        followed.current = false;
      }, [clearViews, view]);
      const { page, ballots } = meetups.useLoaderData<OwnRouter<typeof meetups>>();
      const { community } = meetups.useRouteContext<OwnRouter<typeof meetups>>();
      return <MeetupList key={community.id} community={community} initial={page} ballots={ballots} view={view} onFollowed={onFollowed} />;
    },
    errorComponent: function MeetupsFailure(props: ErrorComponentProps) {
      const { reset } = props;
      const router = useRouter();
      // The list's own failure needs Meetups' pages; when they never arrived, the shared page offers the retry.
      const MeetupListFailure = meetupsPages.peek()?.MeetupListFailure;
      if (MeetupListFailure === undefined) return <RouteFailure {...props} />;
      return <MeetupListFailure community={meetups.useRouteContext<OwnRouter<typeof meetups>>().community} view={meetups.useSearch<OwnRouter<typeof meetups>>().view ?? "upcoming"} retry={() => {
        reset();
        void router.invalidate();
      }} />;
    },
  });

  const newMeetup = createRoute({
    getParentRoute: () => community,
    path: "/meetups/new",
    validateSearch: (search: Record<string, unknown>): { from?: string; idea?: string } =>
      idSearch(search.idea) ? { idea: search.idea } : idSearch(search.from) ? { from: search.from } : {},
    loaderDeps: ({ search }) => ({
      from: idSearch(search.from) ? search.from : undefined,
      idea: idSearch(search.idea) ? search.idea : undefined,
    }),
    loader: async ({ context, deps, abortController }) => {
      const current = context.community;
      const pages = await areaPages(current, "meetups", meetupsPages);
      const times = pages.loadSuggestedTimes(current.id, abortController.signal);
      if (!deps.idea) {
        const [source, suggestedTimes] = await Promise.all([pages.loadMeetupSource(current.id, deps.from, abortController.signal), times]);
        return { source, suggestedTimes };
      }
      const { loadIdea } = await ideaPages.load();
      const idea = await loadIdea(current.id, deps.idea, abortController.signal);
      if (idea.meetupId) redirect({ throw: true, to: "/c/$slug/meetups/$meetupId", params: { slug: current.slug, meetupId: idea.meetupId } });
      if (!idea.canConvert) notFound({ throw: true });
      return { idea, suggestedTimes: await times };
    },
    component: function NewMeetup() {
      const { MeetupForm } = meetupsPages.loaded();
      const { source, idea, suggestedTimes } = newMeetup.useLoaderData<OwnRouter<typeof newMeetup>>();
      const current = newMeetup.useRouteContext<OwnRouter<typeof newMeetup>>().community;
      return <MeetupForm key={current.id + ":" + (idea?.id ?? source?.id ?? "new")} community={current}
        {...(source ? { source } : {})} {...(idea ? { idea } : {})} suggestedTimes={suggestedTimes} />;
    },
  });

  const ideas = createRoute({
    getParentRoute: () => community,
    path: "/meetups/ideas",
    loader: async ({ context, abortController }) =>
      (await areaPages(context.community, "meetups", ideaPages)).loadIdeas(context.community.id, abortController.signal),
    component: function Ideas() {
      const { ActivityIdeas } = ideaPages.loaded();
      const current = ideas.useRouteContext<OwnRouter<typeof ideas>>().community;
      return <ActivityIdeas key={current.id} community={current} initial={ideas.useLoaderData<OwnRouter<typeof ideas>>()} />;
    },
  });

  const newIdea = createRoute({
    getParentRoute: () => community,
    path: "/meetups/ideas/new",
    loader: async ({ context }) => { await areaPages(context.community, "meetups", ideaPages); },
    component: function NewIdea() {
      const { SuggestActivity } = ideaPages.loaded();
      const current = newIdea.useRouteContext<OwnRouter<typeof newIdea>>().community;
      return <SuggestActivity key={current.id} community={current} />;
    },
  });

  const ideaDetails = createRoute({
    getParentRoute: () => community,
    path: "/meetups/ideas/$ideaId",
    loader: async ({ context, params, abortController }) => {
      if (!idSearch(params.ideaId)) notFound({ throw: true });
      return (await areaPages(context.community, "meetups", ideaPages)).loadIdea(context.community.id, params.ideaId, abortController.signal);
    },
    component: function Idea() {
      const { ActivityIdeaDetails } = ideaPages.loaded();
      const initial = ideaDetails.useLoaderData<OwnRouter<typeof ideaDetails>>();
      return <ActivityIdeaDetails key={initial.id} community={ideaDetails.useRouteContext<OwnRouter<typeof ideaDetails>>().community} initial={initial} />;
    },
  });

  const findATime = createRoute({
    getParentRoute: () => community,
    path: "/meetups/find-a-time",
    loader: async ({ context }) => {
      await openPolls(context.community);
    },
    component: function FindATime() {
      const { BallotForm } = pollPages.loaded();
      const { community: current } = findATime.useRouteContext<OwnRouter<typeof findATime>>();
      return <BallotForm key={current.id} community={current} />;
    },
  });

  const ballot = createRoute({
    getParentRoute: () => community,
    path: "/meetups/ballots/$ballotId",
    loader: async ({ context, params, abortController }) => {
      if (!idSearch(params.ballotId)) notFound({ throw: true });
      return (await openPolls(context.community)).loadBallot(context.community.id, params.ballotId, abortController.signal);
    },
    component: function Ballot() {
      const { BallotDetails } = pollPages.loaded();
      const initial = ballot.useLoaderData<OwnRouter<typeof ballot>>();
      return <BallotDetails key={initial.id} community={ballot.useRouteContext<OwnRouter<typeof ballot>>().community} initial={initial} />;
    },
  });

  const meetup = createRoute({
    getParentRoute: () => community,
    path: "/meetups/$meetupId",
    loader: async ({ context, params, abortController }) => {
      const date = await (await areaPages(context.community, "meetups", meetupsPages))
        .loadMeetup(context.community.id, params.meetupId, abortController.signal);
      if (date.id !== params.meetupId) redirect({ throw: true, replace: true, to: "/c/$slug/meetups/$meetupId", params: { ...params, meetupId: date.id } });
      return date;
    },
    component: function Meetup() {
      const { MeetupDetails } = meetupsPages.loaded();
      const initial = meetup.useLoaderData<OwnRouter<typeof meetup>>();
      const { community: current, session } = meetup.useRouteContext<OwnRouter<typeof meetup>>();
      // A reply or a change gives a series date its own address. The open page moves there as it is, with its focus and answer.
      const moved = useRef<{ key: string; to: string }>();
      const key = moved.current?.to === initial.id ? moved.current.key : initial.id;
      return <MeetupDetails key={key} community={current} initial={initial} account={accountStorageKey(session)} messageAction={messageAction}
        onMoved={(to) => { moved.current = { key, to }; }} />;
    },
  });

  const seriesDates = createRoute({
    getParentRoute: () => community,
    path: "/meetups/series/$seriesId",
    loader: async ({ context, params, abortController }) => {
      if (!idSearch(params.seriesId)) notFound({ throw: true });
      return (await areaPages(context.community, "meetups", meetupsPages)).loadSeriesDates(context.community.id, params.seriesId, abortController.signal);
    },
    component: function SeriesDates() {
      const { MeetupSeriesDates } = meetupsPages.loaded();
      const { community: current } = seriesDates.useRouteContext<OwnRouter<typeof seriesDates>>();
      const { seriesId } = seriesDates.useParams<OwnRouter<typeof seriesDates>>();
      return <MeetupSeriesDates key={current.id + "/" + seriesId} community={current} seriesId={seriesId}
        initial={seriesDates.useLoaderData<OwnRouter<typeof seriesDates>>()} />;
    },
  });

  const editMeetup = createRoute({
    getParentRoute: () => community,
    path: "/meetups/$meetupId/edit",
    // A time a member suggested, to start the form from. Nothing is saved until the organizer saves.
    validateSearch: (search: Record<string, unknown>): { start?: string } => {
      const start = z.iso.datetime().safeParse(search.start);
      return start.success ? { start: start.data } : {};
    },
    loader: async ({ context, params, abortController }) =>
      (await areaPages(context.community, "meetups", meetupsPages)).loadMeetup(context.community.id, params.meetupId, abortController.signal),
    component: function Edit() {
      const { EditMeetup } = meetupsPages.loaded();
      const initial = editMeetup.useLoaderData<OwnRouter<typeof editMeetup>>();
      const { start } = editMeetup.useSearch<OwnRouter<typeof editMeetup>>();
      return <EditMeetup key={initial.id + (start ?? "")} community={editMeetup.useRouteContext<OwnRouter<typeof editMeetup>>().community} initial={initial}
        {...(start ? { suggestedStart: start } : {})} />;
    },
  });

  return [meetups, newMeetup, ideas, newIdea, ideaDetails, findATime, ballot, meetup, editMeetup, seriesDates, ...quickInviteRoutes(community, messageAction)] as const;
}
