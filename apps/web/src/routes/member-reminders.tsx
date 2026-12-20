import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import type { RefObject } from "react";
import type { MemberReminder } from "@folkstead/contracts/member-reminders";
import { Button, InlineError, SectionHeading } from "@folkstead/ui/controls";
import { AccountSettingsLink, accessDenied, apiAction, communityPath, useAction } from "#platform/web";

const titles = { "profile-photo": "Add a profile photo", "usual-times": "Review your usual times" };

export function MemberReminders({ communityId, slug, reminders, fallback, onDismissed, onDenied }: {
  communityId: string;
  slug: string;
  reminders: readonly MemberReminder[];
  fallback: RefObject<HTMLDivElement>;
  onDismissed: (id: string) => void;
  onDenied: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  if (!reminders.length) return null;
  return <section className="panel stack" aria-labelledby="home-member-reminders">
    <SectionHeading><h2 id="home-member-reminders" ref={heading} tabIndex={-1}>Reminders for You</h2></SectionHeading>
    <ul className="item-rows">
      {reminders.map((reminder) => <ReminderRow key={reminder.id} reminder={reminder} communityId={communityId} slug={slug}
        onDenied={onDenied} onDismissed={(id, restoreFocus) => {
          if (restoreFocus) {
            const next = reminders.length === 1 ? fallback.current?.querySelector<HTMLElement>(".home-greeting") : heading.current;
            next?.focus({ preventScroll: true });
          }
          onDismissed(id);
        }} />)}
    </ul>
  </section>;
}

function ReminderRow({ reminder, communityId, slug, onDismissed, onDenied }: {
  reminder: MemberReminder;
  communityId: string;
  slug: string;
  onDismissed: (id: string, restoreFocus: boolean) => void;
  onDenied: () => void;
}) {
  const dismiss = useRef<HTMLButtonElement>(null);
  const action = useAction();
  const title = titles[reminder.kind];
  const destination = reminder.kind === "profile-photo" ? (
    <Link to="/c/$slug/profile" params={{ slug }}>Edit profile</Link>
  ) : <AccountSettingsLink to="/account/usual-times">Open usual times</AccountSettingsLink>;
  return <li className="stack-tight">
    <h3>{title}</h3>
    <div className="row">
      <Button variant="secondary" asChild>{destination}</Button>
      <Button ref={dismiss} type="button" variant="quiet" aria-label={`Dismiss reminder to ${title.toLowerCase()}`}
        pending={action.pending} onClick={() => {
          const restoreFocus = document.activeElement === dismiss.current;
          void action.run(async (current) => {
            try {
              await apiAction(communityPath(communityId) + "/members/me/reminders/" + encodeURIComponent(reminder.id), { method: "DELETE" });
              if (current()) onDismissed(reminder.id, restoreFocus && (document.activeElement === dismiss.current || document.activeElement === document.body));
            } catch (error) {
              if (current() && accessDenied(error)) onDenied();
              throw error;
            }
          }, "We couldn’t dismiss this reminder. Try again.");
        }}>Dismiss</Button>
    </div>
    <InlineError>{action.status.message}</InlineError>
  </li>;
}
