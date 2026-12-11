import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Community } from "../../../../../libs/contracts/src/community";
import type { ProfileDateMode } from "../../../../../libs/contracts/src/profile-dates";
import { Intro } from "../../routes/communities";
import { dateModeLabels } from "../profile-dates/profile-date-settings-controls";

const adminSections = [
  { title: "Community Details", to: "/c/$slug/admin/community-details", description: "Edit your community’s name, purpose, guidelines, and logo." },
  { title: "Appearance", to: "/c/$slug/admin/appearance", description: "Preview and choose a color theme for your community." },
  { title: "Privacy & Access", to: "/c/$slug/admin/privacy-and-access", description: "See who can join and what members can share." },
  { title: "Members & Invitations", to: "/c/$slug/admin/members-and-invitations", description: "Manage member access, invite people to join, and review outstanding invitations." },
  { title: "Profile Fields", to: "/c/$slug/admin/profile-fields", description: "Choose which dates members can add to their profiles and how they’re organized." },
] as const;

export function CommunityAdminPage({ community }: { community: Community }) {
  return <>
    <Intro title="Admin">Manage settings for {community.name}.</Intro>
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

const dateModeDescriptions: Record<ProfileDateMode, string> = {
  off: "Members can view or delete their own saved dates. Saved dates stay private.",
  "private-only": "Members can add and edit their own dates. Only the member who saved a date can see it.",
  "member-controlled": "Dates are private by default, including from community owners. Members can choose whether to share each date within this community.",
};

export function PrivacyAndAccessPage({ slug, dateMode }: { slug: string; dateMode: ProfileDateMode }) {
  return <>
    <Intro title="Privacy & Access" />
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
        <p className="hint">Current mode <strong>{dateModeLabels[dateMode]}</strong></p>
        <p>{dateModeDescriptions[dateMode]}</p>
        <p>Saving Off or Private Only clears existing sharing choices. If you enable sharing again, members must choose what to share.</p>
        <p><Link to="/c/$slug/admin/profile-fields" params={{ slug }} hash="profile-dates-mode">Profile Fields</Link></p>
      </section>
    </div>
  </>;
}
