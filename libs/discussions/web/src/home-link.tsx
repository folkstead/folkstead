import { Link } from "@tanstack/react-router";
import type { Community } from "@folkstead/contracts/community";
import { Button } from "@folkstead/ui/controls";

/** Home's "Go to Discussions" action. It needs no data, so Home gives it the community and nothing else. */
export function DiscussionsLink({ community }: { community: Community }) {
  return <Button asChild variant="secondary"><Link to="/c/$slug/conversations" params={{ slug: community.slug }}>Go to Discussions</Link></Button>;
}
