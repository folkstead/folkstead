import { Link } from "@tanstack/react-router";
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

export function CommunityAdminPage({ community }: { community: Community }) {
  return <>
    <PageHeader title="Admin">Manage settings for {community.name}.</PageHeader>
    <div className="stack">
      {adminSections.map(({ title, to, description }) => <section key={to} className="panel">
        <h2><Link to={to} params={{ slug: community.slug }}>{title}</Link></h2>
        <p className="hint">{description}</p>
      </section>)}
    </div>
  </>;
}

export function AdminSection({ slug, children }: { slug: string; children: ReactNode }) {
  return <>
    <Link className="back-link" to="/c/$slug/admin" params={{ slug }}>Back to Admin</Link>
    {children}
  </>;
}

export function PrivacyAndAccessPage({ slug }: { slug: string }) {
  return <>
    <PageHeader title="Privacy & Access" />
    <div className="stack">
      <section className="panel stack-tight">
        <h2>Joining the Community</h2>
        <p>Membership is invite-only. People with a valid invitation and a verified email address matching the invitation can read the community name, purpose, and guidelines before they join.</p>
        <p><Link to="/c/$slug/admin/members-and-invitations" params={{ slug }}>Members &amp; Invitations</Link></p>
      </section>
      <section className="panel stack-tight">
        <h2>Community Visibility</h2>
        <p>Only active members can see community content and member profiles.</p>
        <p>Suspending a membership blocks that person’s access and hides their shared profile. Restoring access resumes any sharing choices that are still saved and permitted.</p>
        <p><Link to="/c/$slug/admin/members-and-invitations" params={{ slug }}>Manage Member Access</Link></p>
      </section>
      <section className="panel stack-tight">
        <h2>Profile Dates</h2>
        <p>Dates are private by default, including from community owners. Members can choose to share individual dates when the field allows it.</p>
        <p>Saving Only Me or archiving a field clears its existing sharing choices and keeps saved dates private. If you allow sharing again, members can choose to share that date again.</p>
        <p><Link to="/c/$slug/admin/profile-fields" params={{ slug }}>Profile Fields</Link></p>
      </section>
    </div>
  </>;
}
