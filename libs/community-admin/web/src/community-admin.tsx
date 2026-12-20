import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { ReactNode } from "react";
import type { CelebrationSettings } from "#profile-dates/contracts";
import { hasAdminPermission } from "@folkstead/contracts/community";
import type { ChatHistoryAccess, Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { ChevronIcon, Chip, PageHeader, SectionHeading, UnreadCount } from "@folkstead/ui/controls";
import { PageAncestorsContext } from "@folkstead/ui/page-title";
import type { PageAncestor } from "@folkstead/ui/page-title";
import { IconTile } from "@folkstead/ui/icons";
import { ChatHistoryForm, EmailPolicyForm, MilestoneCelebrationsForm } from "./community-settings";
import { NotificationLimit } from "./notification-limit";
import { DailyCheckInSettings } from "./daily-check-in-settings";

const adminGroups = [{ title: "Community Settings", rows: [
  { title: "Community Details", permission: "settings", icon: "info", to: "/c/$slug/admin/community-details", description: "Edit your community’s name, purpose, guidelines, and logo." },
  { title: "Community Pages", permission: "settings", icon: "scroll", to: "/c/$slug/admin/community-pages", description: "Write and order the pages members find in About." },
  { title: "Help Questions", permission: "settings", icon: "help", to: "/c/$slug/admin/help-questions", description: "Write questions and answers for your community’s Help page." },
  { title: "Appearance", permission: "settings", icon: "palette", to: "/c/$slug/admin/appearance", description: "Preview and choose a color theme for your community." },
  { title: "Features", permission: "settings", icon: "dashboard", to: "/c/$slug/admin/features", description: "Choose which features your community uses." },
  { title: "Navigation", permission: "settings", icon: "compass", to: "/c/$slug/admin/navigation", description: "Choose the order of your community’s tabs." },
  { title: "Privacy & Access", permission: "settings", icon: "shield", to: "/c/$slug/admin/privacy-and-access", description: "See who can join and what members can share." },
  { title: "Celebrations", permission: "settings", icon: "chat", to: "/c/$slug/admin/celebrations", description: "Choose which date Community Chat celebrates.", feature: "celebrations" },
] }, { title: "People and Moderation", rows: [
  { title: "Members & Invitations", icon: "users", to: "/c/$slug/admin/members-and-invitations", description: "Manage member access, invite people to join, and review outstanding invitations." },
  { title: "Profile Fields", permission: "profileFields", icon: "list", to: "/c/$slug/admin/profile-fields", description: "Choose which dates members can add, organize them, and set the sharing options for each field." },
  { title: "Reports", icon: "flag", to: "/c/$slug/admin/reports", description: "Review reports about messages in Chat." },
  { title: "Activity Log", permission: "activityLog", icon: "clock", to: "/c/$slug/admin/activity-log", description: "Review recent membership and moderation activity." },
] }] as const;

export function CommunityAdminPage({ community, openReports }: { community: Community; openReports: number }) {
  const id = useId();
  const owner = community.membership.role === "owner";
  const groups = adminGroups.map(({ title, rows }) => ({
    title,
    rows: rows.filter((section) => (
      (!("feature" in section) || hasFeature(community, section.feature))
      && (!("permission" in section) || hasAdminPermission(community.membership, section.permission))
    )),
  })).filter(({ rows }) => rows.length > 0);
  const mayAnnounce = hasFeature(community, "announcements") && hasAdminPermission(community.membership, "announcements");
  return <>
    <PageHeader plain eyebrow={community.name} title="Admin">{owner ? "Manage this community’s settings." : "You’re an admin for " + community.name + "."}</PageHeader>
    {!owner && <div className="row admin-role-summary">
      <Chip tone="accent">{community.membership.displayName} · Admin</Chip>
      {hasFeature(community, "meetups") && <p className="hint">You can edit or cancel any Meetup{mayAnnounce ? " and post announcements in Chat" : ""}.</p>}
      {!hasFeature(community, "meetups") && mayAnnounce && <p className="hint">You can post announcements in Chat.</p>}
    </div>}
    <nav className="stack" aria-label="Admin sections">
      {groups.map(({ title: group, rows }, groupIndex) => <section key={group} aria-labelledby={id + "-group-" + groupIndex}>
        <SectionHeading><h2 id={id + "-group-" + groupIndex}>{group}</h2></SectionHeading>
        <div className="panel settings-list">
          <ul className="item-rows">
            {rows.map(({ title, icon, to, description }) => <li key={to}>
              <Link to={to} params={{ slug: community.slug }} aria-labelledby={id + "-title-" + to} aria-describedby={id + "-description-" + to}>
                <IconTile name={icon} />
                <span className="item-title" id={id + "-title-" + to}>{title}{to.endsWith("/reports") && openReports > 0 && <>
                  <UnreadCount>{openReports > 99 ? "99+" : openReports}</UnreadCount><span className="sr-only">, {openReports} open</span></>}</span>
                <span className="hint" id={id + "-description-" + to}>{!owner && title === "Privacy & Access" ? "Review joining and sharing rules."
                  : !owner && title === "Members & Invitations" ? "Suspend or restore members, invite people, and revoke invitations."
                  : owner && title === "Members & Invitations" ? "Appoint admins, manage member access, and review invitations."
                  : description}</span>
                <ChevronIcon />
              </Link>
            </li>)}
          </ul>
        </div>
      </section>)}
    </nav>
  </>;
}

export function AdminSection({ slug, parent, children }: { slug: string; parent?: PageAncestor; children: ReactNode }) {
  const ancestors: PageAncestor[] = [{ label: "Admin", link: <Link to="/c/$slug/admin" params={{ slug }} /> }];
  if (parent) ancestors.push(parent);
  return <PageAncestorsContext.Provider value={ancestors}>{children}</PageAncestorsContext.Provider>;
}

export function CelebrationsPage({ community, celebrations }: { community: Community; celebrations: CelebrationSettings }) {
  return <>
    <PageHeader plain eyebrow={community.name} title="Celebrations">Choose which date Community Chat celebrates.</PageHeader>
    <MilestoneCelebrationsForm community={community} settings={celebrations} />
  </>;
}

export function PrivacyAndAccessPage({ community, chatHistory }: { community: Community; chatHistory: ChatHistoryAccess | undefined }) {
  const { slug } = community;
  return <>
    <PageHeader plain eyebrow={community.name} title="Privacy & Access" />
    <div className="stack privacy-access">
      {community.membership.role === "owner" && <NotificationLimit key={community.id} communityId={community.id} name={community.name} />}
      {community.membership.role === "owner" && <DailyCheckInSettings key={`check-ins-${community.id}`} communityId={community.id} />}
      <section className="admin-prose border-t border-border pt-4">
        <SectionHeading><h2>Joining the Community</h2></SectionHeading>
        <p>Membership is invite-only. People with a valid invitation can read the community name, purpose, and guidelines once they meet its joining requirements.</p>
        {community.membership.role === "owner" && community.emailPolicy && <EmailPolicyForm community={community} emailPolicy={community.emailPolicy} />}
        <p><Link to="/c/$slug/admin/members-and-invitations" params={{ slug }}>Members &amp; Invitations</Link></p>
      </section>
      <section className="admin-prose border-t border-border pt-4">
        <SectionHeading><h2>Community Visibility</h2></SectionHeading>
        <p>Only active members can see community content and member profiles.</p>
        <p>Suspending a membership blocks that person’s access and hides their shared profile. Restoring access resumes any sharing choices that are still saved and permitted. Dates other members shared with this person through Selected Members are withdrawn and must be shared again.</p>
        <p><Link to="/c/$slug/admin/members-and-invitations" params={{ slug }}>Manage Member Access</Link></p>
      </section>
      {chatHistory && <ChatHistoryForm community={community} chatHistory={chatHistory} />}
      <section className="admin-prose border-t border-border pt-4">
        <SectionHeading><h2>Direct Messages and Photos</h2></SectionHeading>
        <p>Choose whether members can send direct messages and photos under Features.</p>
        <p><Link to="/c/$slug/admin/features" params={{ slug }}>Features</Link></p>
      </section>
      <section className="admin-prose border-t border-border pt-4">
        <SectionHeading><h2>Profile Fields</h2></SectionHeading>
        <p>Dates are private by default, including from community owners. Members can share an individual date with members they select or with all Community Members, when the field allows it. Only the member can see who they selected.</p>
        <p>Saving Only Me or archiving a field clears its existing sharing choices and keeps saved dates private. Removing an audience from a date field clears the choices that used it. If you allow sharing again, members can choose to share that date again.</p>
        <p>Text, Link, and Choice fields, such as Volunteer interests, are Community Visible: a member’s details appear on their profile for Community Members only after they confirm, and they can save a draft first or leave the field blank.</p>
        {hasAdminPermission(community.membership, "profileFields") && <p><Link to="/c/$slug/admin/profile-fields" params={{ slug }}>Profile Fields</Link></p>}
      </section>
    </div>
  </>;
}
