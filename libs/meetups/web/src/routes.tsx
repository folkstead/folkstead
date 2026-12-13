import { createRoute, notFound, useRouter } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { meetupDetailSchema, meetupPageSchema } from "@folkstead/contracts/meetup";
import { meetupBallotDetailSchema, meetupBallotListSchema } from "#meetups/contracts";
import { api, idSearch, routeResourceError } from "#platform/web";
import type { CommunityParent, OwnRouter } from "#platform/web";
import { BallotDetails } from "./ballot-details";
import { BallotForm } from "./ballot-form";
import { MeetupDetails } from "./meetup-details";
import { EditMeetup, MeetupForm } from "./meetup-form";
import { MeetupList, MeetupListFailure } from "./meetup-list";
import { meetupCompleted } from "./meetup-time";
import { ballotPath, meetupListPath, meetupPath } from "./resource";
import type { MeetupView } from "./resource";

const meetupViewStaleMs = 30_000;
const meetupViewCacheMs = 5 * 60_000;

export function meetupRoutes(community: CommunityParent) {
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
    loader: async ({ context, deps, abortController }) => {
      // Open ballots load beside the list, but a failed ballot load must not blank the Meetups.
      const [page, ballots] = await Promise.all([
        api(meetupListPath(context.community.id, deps.view), meetupPageSchema, { signal: abortController.signal }).catch(routeResourceError),
        deps.view === "upcoming"
          ? api(ballotPath(context.community.id), meetupBallotListSchema, { signal: abortController.signal }).catch(() => null)
          : null,
      ]);
      return { page, ballots };
    },
    component: function Meetups() {
      const router = useRouter();
      useEffect(() => () => router.clearCache({ filter: (match) => match.routeId === meetups.id }), [router]);
      const view = meetups.useSearch<OwnRouter<typeof meetups>>().view ?? "upcoming";
      const { page, ballots } = meetups.useLoaderData<OwnRouter<typeof meetups>>();
      return <MeetupList community={meetups.useRouteContext<OwnRouter<typeof meetups>>().community} initial={page} ballots={ballots} view={view} />;
    },
    errorComponent: function MeetupsFailure({ reset }: ErrorComponentProps) {
      const router = useRouter();
      return <MeetupListFailure community={meetups.useRouteContext<OwnRouter<typeof meetups>>().community} view={meetups.useSearch<OwnRouter<typeof meetups>>().view ?? "upcoming"} retry={() => {
        reset();
        void router.invalidate();
      }} />;
    },
  });

  const newMeetup = createRoute({
    getParentRoute: () => community,
    path: "/meetups/new",
    validateSearch: (search: Record<string, unknown>): { from?: string } =>
      idSearch(search.from) ? { from: search.from } : {},
    loaderDeps: ({ search }) => ({ from: idSearch(search.from) ? search.from : undefined }),
    loader: async ({ context, deps, abortController }) => {
      if (!deps.from) return undefined;
      const source = await api(
        meetupPath(context.community.id, deps.from), meetupDetailSchema, { signal: abortController.signal },
      ).catch(routeResourceError);
      if (!meetupCompleted(source)) notFound({ throw: true });
      return source;
    },
    component: function NewMeetup() {
      const source = newMeetup.useLoaderData<OwnRouter<typeof newMeetup>>();
      return <MeetupForm key={source?.id ?? "new"} community={newMeetup.useRouteContext<OwnRouter<typeof newMeetup>>().community} {...(source ? { source } : {})} />;
    },
  });

  const findATime = createRoute({
    getParentRoute: () => community,
    path: "/meetups/find-a-time",
    component: function FindATime() {
      return <BallotForm community={findATime.useRouteContext<OwnRouter<typeof findATime>>().community} />;
    },
  });

  const ballot = createRoute({
    getParentRoute: () => community,
    path: "/meetups/ballots/$ballotId",
    loader: ({ context, params, abortController }) => {
      if (!idSearch(params.ballotId)) notFound({ throw: true });
      return api(ballotPath(context.community.id, params.ballotId), meetupBallotDetailSchema, { signal: abortController.signal }).catch(routeResourceError);
    },
    component: function Ballot() {
      const initial = ballot.useLoaderData<OwnRouter<typeof ballot>>();
      return <BallotDetails key={initial.id} community={ballot.useRouteContext<OwnRouter<typeof ballot>>().community} initial={initial} />;
    },
  });

  const meetup = createRoute({
    getParentRoute: () => community,
    path: "/meetups/$meetupId",
    loader: ({ context, params, abortController }) => api(
      meetupPath(context.community.id, params.meetupId), meetupDetailSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Meetup() {
      const initial = meetup.useLoaderData<OwnRouter<typeof meetup>>();
      const { community: current, email } = meetup.useRouteContext<OwnRouter<typeof meetup>>();
      return <MeetupDetails key={initial.id} community={current} initial={initial} account={email} />;
    },
  });

  const editMeetup = createRoute({
    getParentRoute: () => community,
    path: "/meetups/$meetupId/edit",
    loader: ({ context, params, abortController }) => api(
      meetupPath(context.community.id, params.meetupId), meetupDetailSchema, { signal: abortController.signal },
    ).catch(routeResourceError),
    component: function Edit() {
      const initial = editMeetup.useLoaderData<OwnRouter<typeof editMeetup>>();
      return <EditMeetup key={initial.id} community={editMeetup.useRouteContext<OwnRouter<typeof editMeetup>>().community} initial={initial} />;
    },
  });

  return [meetups, newMeetup, findATime, ballot, meetup, editMeetup] as const;
}
