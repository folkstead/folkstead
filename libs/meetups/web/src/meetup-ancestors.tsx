import { Link } from "@tanstack/react-router";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import type { PageAncestor } from "@folkstead/ui/page-title";

export function meetupAncestors(slug: string, parent?: MeetupDetail): PageAncestor[] {
  const ancestors: PageAncestor[] = [{
    label: "Meetups",
    link: <Link to="/c/$slug/meetups" params={{ slug }} search={{ view: "upcoming" }} />,
  }];
  if (parent) ancestors.push({
    label: parent.title,
    phoneLabel: "Meetup",
    link: <Link to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: parent.id }} />,
  });
  return ancestors;
}
