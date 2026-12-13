import type { Community } from "@folkstead/contracts/community";
import { communityPath } from "./api";
import { urls } from "./native";

// How a community shows itself wherever it is named: its mark, a preview card, and its logo address.

export function CommunityMark({ name, logo }: { name: string; logo?: string | undefined }) {
  return logo
    ? <img className="mark" src={logo} alt="" />
    : <span className="mark" aria-hidden="true">{Array.from(name.trim())[0] ?? "F"}</span>;
}

export function CommunityPreview({ name, purpose, theme, logo }: {
  name: string;
  purpose: string;
  theme?: Community["theme"] | undefined;
  logo?: string | undefined;
}) {
  return (
    <aside className="preview" data-theme={theme}>
      <CommunityMark name={name} logo={logo} />
      <span className="chip">Invite-only membership</span>
      <h2 className="preview-title">{name || "Your community"}</h2>
      <p className="reading-text">{purpose || "Your community purpose will appear here."}</p>
    </aside>
  );
}

export function communityLogo(community: Pick<Community, "id" | "hasLogo" | "logoVersion">) {
  if (!community.hasLogo) return undefined;
  const path = communityPath(community.id) + "/logo";
  return urls.api(community.logoVersion ? path + "?v=" + encodeURIComponent(community.logoVersion) : path);
}

/** Where a member's photo is read in a community; undefined while they have none. The version changes with each new photo. */
export function memberPhoto(communityId: string, membershipId: string, photoVersion: string | null | undefined) {
  if (!photoVersion) return undefined;
  return urls.api(communityPath(communityId) + "/members/" + encodeURIComponent(membershipId) + "/photo?v=" + encodeURIComponent(photoVersion));
}
