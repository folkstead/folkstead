import { Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import type { Community } from "@folkstead/contracts/community";
import { requiredProfileSchema } from "@folkstead/contracts/profile-dates";
import type { SelfProfileDates } from "@folkstead/contracts/profile-dates";
import { Button, Notice } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { api, apiAction, communityPath, jsonPost } from "../../api";
import { accessDenied, useAction, useLoad } from "../../state";

const list = new Intl.ListFormat("en", { style: "long", type: "conjunction" });
const requiredPath = (communityId: string) => communityPath(communityId) + "/profile-dates/me/required";

/** The member's required fields that have no value yet, in layout order. Sharing plays no part. */
export function missingRequired(profile: SelfProfileDates) {
  const fields = new Map(profile.fields.map((field) => [field.id, field]));
  const ids = profile.layout.sections.flatMap((section) => [section.fieldIds, ...section.subsections.map(({ fieldIds }) => fieldIds)].flat());
  return ids.flatMap((id) => {
    const field = fields.get(id);
    if (!field?.required) return [];
    const done = field.type === "choice" ? field.selectedOptionIds.length > 0 : field.value !== null;
    return done ? [] : [{ id, name: field.name }];
  });
}

/** Edit Profile marks a required field in the hint every field already shows. */
export function requiredHint({ required, helpText }: { required: boolean; helpText: string }) {
  if (!required) return helpText;
  return helpText ? "Required. " + helpText : "Required";
}

/** What is still needed, shared by the profile prompts and the Home card. */
export function missingSummary(names: string[]) {
  return list.format(names);
}

/** The persistent prompt: it cannot be dismissed and goes away once every required field has a value. */
export function RequiredPrompt({ names, children }: { names: string[]; children?: ReactNode }) {
  if (names.length === 0) return null;
  return <Notice role="group" aria-label="Required profile fields">
    <p>Your community asks every member to complete {names.length === 1 ? "this detail" : "these details"}: {missingSummary(names)}.</p>
    {children}
  </Notice>;
}

function useRequired(community: Community, enabled = true) {
  const router = useRouter();
  return useLoad((signal) => api(requiredPath(community.id), requiredProfileSchema, { signal, cache: "no-store" }), {
    key: community.id, enabled,
    onError: async (error) => {
      if (!accessDenied(error)) return;
      try {
        await router.invalidate();
      } catch {
        // The prompt stays hidden if revalidation itself fails.
      }
    },
  });
}

/** On the member's own profile page: the prompt with a link to Edit Profile, whatever they did with the Home card. */
export function OwnProfileRequiredPrompt({ community, isViewer }: { community: Community; isViewer: boolean }): ReactNode {
  const { state } = useRequired(community, isViewer);
  if (!isViewer || state.status !== "ready") return null;
  return <RequiredPrompt names={state.data.missing.map(({ name }) => name)}>
    <div><Button asChild variant="secondary"><Link to="/c/$slug/profile" params={{ slug: community.slug }}>Edit Profile</Link></Button></div>
  </RequiredPrompt>;
}

/** On Home: a dismissible card. The server remembers the dismissal until a field the member hasn't completed becomes required. */
export function RequiredProfileCard({ community }: { community: Community }): ReactNode {
  const { state } = useRequired(community);
  const [hidden, setHidden] = useState<string>();
  const action = useAction();
  if (state.status !== "ready" || state.data.dismissed || state.data.missing.length === 0 || hidden === community.id) return null;
  const { missing } = state.data;
  function dismiss() {
    void action.run(async (isCurrent) => {
      await apiAction(requiredPath(community.id) + "/dismissal", { ...jsonPost({ fieldIds: missing.map(({ id }) => id) }), method: "PUT" });
      if (isCurrent()) setHidden(community.id);
    }, "We couldn’t save that. Try again.");
  }
  return <section className="panel stack-tight" aria-labelledby="community-home-required" aria-busy={action.pending}>
    <PanelHeading icon="info"><h2 id="community-home-required">Complete Your Profile</h2></PanelHeading>
    <p>{community.name} asks every member to add: {missingSummary(missing.map(({ name }) => name))}.</p>
    {action.status.message && <p role="alert" className="error">{action.status.message}</p>}
    <div className="row">
      <Button asChild><Link to="/c/$slug/profile" params={{ slug: community.slug }}>Edit Profile</Link></Button>
      <Button type="button" variant="quiet" pending={action.pending} onClick={dismiss}>Not now</Button>
    </div>
  </section>;
}
