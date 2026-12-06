import { Link } from "@tanstack/react-router";
import type { Community } from "../../../../libs/contracts/src/community";
import { Button } from "../../../../libs/ui/src/controls";
import { CommunityMark, communityLogo, Intro } from "./communities";

export function WelcomePage({ community }: { community: Community }) {
  const params = { slug: community.slug };
  return (
    <>
      <Intro label="Your community" title={community.name}>{community.purpose}</Intro>
      <div className="layout">
        <section className="panel form-stack">
          <div>
            <h2>Welcome, {community.membership.displayName}.</h2>
            <p>Your name and profile here belong to this community.</p>
          </div>
          <div className="row">
            <Button asChild><Link to="/c/$slug/conversations" params={params}>Go to conversations</Link></Button>
            {community.membership.role === "owner" && <Button variant="secondary" asChild>
              <Link to="/c/$slug/invitations" params={params}>Invite someone</Link>
            </Button>}
          </div>
        </section>
        <aside className="preview">
          <CommunityMark name={community.name} logo={communityLogo(community)} />
          <h2>Our guidelines</h2>
          <p className="reading-text">{community.guidelines}</p>
        </aside>
      </div>
    </>
  );
}
