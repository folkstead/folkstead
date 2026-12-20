import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { featureAvailabilityLabels, featureAvailabilitySchema, featureLockReasons, featureRecords, planRecords } from "@folkstead/contracts/features";
import type { FeatureAvailability } from "@folkstead/contracts/features";
import { staffCommunityDetailSchema, staffCommunityListSchema } from "@folkstead/contracts/staff-communities";
import type { StaffCommunityChange, StaffCommunityDetail, StaffCommunityList } from "@folkstead/contracts/staff-communities";
import { Field, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { SettingsSaveBar, useSettingsSave } from "#community-admin/web";
import { api, routeResourceError } from "#platform/web";

/*
 * The staff communities pages and what their routes load. The router downloads this module when staff first open one
 * of these pages, so members never download it.
 */

export function loadStaffCommunities(signal: AbortSignal) {
  return api("/api/staff/communities", staffCommunityListSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

export function loadStaffCommunity(communityId: string, signal: AbortSignal) {
  return api("/api/staff/communities/" + encodeURIComponent(communityId), staffCommunityDetailSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}

const staffNote = "Staff set each community’s plan and which features it can use. Each change is recorded. Staff see nothing else in the community.";

const planTitle = (id: string) => planRecords.find((plan) => plan.id === id)?.title ?? id;
const featureTitle = (id: string) => featureRecords.find((record) => record.id === id)?.title ?? id;
function availabilityLabel(value: string) {
  const parsed = featureAvailabilitySchema.safeParse(value);
  return parsed.success ? featureAvailabilityLabels[parsed.data] : value;
}

/** Platform staff choose each community's plan and features. They reach nothing else in the community. */
export function StaffCommunitiesPage({ initial }: { initial: StaffCommunityList }) {
  return <>
    <PageHeader plain title="Staff Communities" back={{ label: "Your Communities", link: <Link to="/communities" /> }}>{staffNote}</PageHeader>
    {initial.communities.length === 0 ? <p className="panel">No communities yet.</p> : <nav className="panel settings-list" aria-label="Communities">
      <ul className="item-rows">
        {initial.communities.map((community) => <li key={community.id}>
          <Link to="/staff/communities/$communityId" params={{ communityId: community.id }}>
            <span className="item-title">{community.name}</span>
            <span className="hint">{planTitle(community.plan)}{community.overrides > 0 && ` · ${community.overrides} ${community.overrides === 1 ? "feature" : "features"} changed`}</span>
          </Link>
        </li>)}
      </ul>
    </nav>}
  </>;
}

function describe(change: StaffCommunityChange) {
  if (change.kind === "plan") return `Plan changed from ${planTitle(change.from)} to ${planTitle(change.to)}.`;
  const subject = change.featureId === null ? "A feature" : featureTitle(change.featureId);
  return `${subject} changed from ${availabilityLabel(change.from)} to ${availabilityLabel(change.to)}.`;
}

const changeTime = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

interface Draft { expected: { plan: string; availability: Record<string, FeatureAvailability> }; plan: string; availability: Record<string, FeatureAvailability> }

export function StaffCommunityPage({ detail }: { detail: StaffCommunityDetail }) {
  const [draft, setDraft] = useState<Draft>();
  const saved = { plan: detail.plan, availability: Object.fromEntries(detail.features.map(({ id, availability }) => [id, availability])) };
  const plan = draft?.plan ?? saved.plan;
  const availability = draft?.availability ?? saved.availability;
  const action = useSettingsSave(
    "/api/staff/communities/" + detail.id + "/access", detail.name + " saved.", () => setDraft(undefined), staffCommunityDetailSchema,
  );
  const changed = !!draft && (draft.plan !== draft.expected.plan || detail.features.some(({ id }) => draft.availability[id] !== draft.expected.availability[id]));
  const edit = (next: { plan?: string; availability?: Record<string, FeatureAvailability> }) => setDraft({
    expected: draft?.expected ?? saved, plan: next.plan ?? plan, availability: next.availability ?? availability,
  });
  const plans = planRecords.some(({ id }) => id === plan) ? planRecords : [...planRecords, { id: plan, title: plan }];
  return <>
    <PageHeader plain eyebrow="Staff Community" title={detail.name} back={{ label: "Staff Communities", link: <Link to="/staff/communities" /> }}>{staffNote}</PageHeader>
    <form className="form-stack max-w-xl" aria-busy={action.pending} data-release-editing={changed || action.pending || undefined} onSubmit={(event) => {
      event.preventDefault();
      if (draft && changed) action.save({ plan: draft.plan, availability: draft.availability, expected: draft.expected });
    }}>
      <Field as="select" label="Plan" controlProps={{ name: "plan", value: plan, disabled: action.pending, onChange: (event) => edit({ plan: event.target.value }),
        children: plans.map((option) => <option key={option.id} value={option.id}>{option.title}</option>) }} />
      <fieldset className="theme-field" disabled={action.pending}>
        <legend>Features</legend>
        <div className="stack">
          {detail.features.map(({ id, locked }) => <Field key={id} as="select" label={featureTitle(id)}
            hint={locked ? `Locked: ${featureLockReasons[locked]}.` : "Available to this community."}
            controlProps={{
              name: id, value: availability[id] ?? "follow",
              children: featureAvailabilitySchema.options.map((option) => <option key={option} value={option}>{featureAvailabilityLabels[option]}</option>),
              onChange: (event) => {
                const next = featureAvailabilitySchema.safeParse(event.target.value);
                if (next.success) edit({ availability: { ...availability, [id]: next.data } });
              },
            }} />)}
        </div>
      </fieldset>
      <SettingsSaveBar action={action} changed={changed} />
    </form>
    <section className="stack" aria-labelledby="staff-community-changes">
      <SectionHeading><h2 id="staff-community-changes">Recent Changes</h2></SectionHeading>
      {detail.changes.length === 0 ? <p className="hint">No changes yet.</p> : <ul className="stack-tight">
        {detail.changes.map((change) => <li key={change.id}>
          <p>{describe(change)}</p>
          <p className="meta"><time dateTime={change.at}>{changeTime(change.at)}</time> · {change.by}</p>
        </li>)}
      </ul>}
    </section>
  </>;
}
