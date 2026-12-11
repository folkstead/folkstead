import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { ReactNode } from "react";
import type { Community } from "../../../../../libs/contracts/src/community";
import { PageHeader } from "../../../../../libs/ui/src/controls";

const adminSections = [
  { title: "Community Details", to: "/c/$slug/admin/community-details", description: "Edit your community’s name, purpose, guidelines, and logo." },
  { title: "Appearance", to: "/c/$slug/admin/appearance", description: "Preview and choose a color theme for your community." },
  { title: "Privacy & Access", to: "/c/$slug/admin/privacy-and-access", description: "See who can join and what members can share." },
  { title: "Members & Invitations", to: "/c/$slug/admin/members-and-invitations", description: "Manage member access, invite people to join, and review outstanding invitations." },
  { title: "Profile Fields", to: "/c/$slug/admin/profile-fields", description: "Choose which dates members can add, organize them, and set the sharing options for each field." },
] as const;

function ChevronIcon({ direction = "forward" }: { direction?: "forward" | "back" }) {
  return <svg className={direction === "back" ? "chevron-back" : undefined} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>;
}

export function CommunityAdminPage({ community }: { community: Community }) {
  const id = useId();
  return <>
    <PageHeader eyebrow={community.name} title="Admin">Manage this community’s settings.</PageHeader>
    <nav className="panel admin-sections" aria-label="Admin sections">
      <ul className="item-rows">
        {adminSections.map(({ title, to, description }, index) => <li key={to}>
          <Link to={to} params={{ slug: community.slug }} aria-labelledby={id + "-title-" + index} aria-describedby={id + "-description-" + index}>
            <span className="item-title" id={id + "-title-" + index}>{title}</span>
            <span className="hint" id={id + "-description-" + index}>{description}</span>
            <ChevronIcon />
          </Link>
        </li>)}
      </ul>
    </nav>
  </>;
}

export function AdminSection({ slug, children }: { slug: string; children: ReactNode }) {
  return <>
    <Link className="back-link admin-back" to="/c/$slug/admin" params={{ slug }}><ChevronIcon direction="back" />Back to Admin</Link>
    {children}
  </>;
}

export function PrivacyAndAccessPage({ community }: { community: Community }) {
  const { slug } = community;
  return <>
    <PageHeader eyebrow={community.name} title="Privacy & Access" />
    <div className="stack">
      <section className="panel admin-prose">
        <h2>Joining the Community</h2>
        <p>Membership is invite-only. People with a valid invitation and a verified email address matching the invitation can read the community name, purpose, and guidelines before they join.</p>
        <p><Link to="/c/$slug/admin/members-and-invitations" params={{ slug }}>Members &amp; Invitations</Link></p>
      </section>
      <section className="panel admin-prose">
        <h2>Community Visibility</h2>
        <p>Only active members can see community content and member profiles.</p>
        <p>Suspending a membership blocks that person’s access and hides their shared profile. Restoring access resumes any sharing choices that are still saved and permitted. Dates other members shared with this person through Selected Members are withdrawn and must be shared again.</p>
        <p><Link to="/c/$slug/admin/members-and-invitations" params={{ slug }}>Manage Member Access</Link></p>
      </section>
      <section className="panel admin-prose">
        <h2>Profile Dates</h2>
        <p>Dates are private by default, including from community owners. Members can share an individual date with members they select or with all Community Members, when the field allows it. Only the member can see who they selected.</p>
        <p>Saving Only Me or archiving a field clears its existing sharing choices and keeps saved dates private. Removing an audience from a field clears the choices that used it. If you allow sharing again, members can choose to share that date again.</p>
        <p><Link to="/c/$slug/admin/profile-fields" params={{ slug }}>Profile Fields</Link></p>
      </section>
    </div>
  </>;
}
