import { Link } from "@tanstack/react-router";
import { communityPath } from "#platform/web";
import { meetupAncestors } from "./meetup-ancestors";

export function ideasPath(communityId: string, id?: string) {
  return communityPath(communityId) + "/activity-ideas" + (id ? "/" + encodeURIComponent(id) : "");
}

export function ideaAncestors(slug: string, includeIdeas = false) {
  const ancestors = meetupAncestors(slug);
  if (includeIdeas) ancestors.push({ label: "Activity Ideas", link: <Link to="/c/$slug/meetups/ideas" params={{ slug }} /> });
  return ancestors;
}
