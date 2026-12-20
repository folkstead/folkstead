import type { NotificationDetail } from "@folkstead/contracts/notifications";

export const notificationDetailLabels = { full: "Full", names: "Names", private: "Private" } satisfies Record<NotificationDetail, string>;
export const notificationDetailDescriptions = {
  full: "Community, sender, and a message preview.",
  names: "Community and sender only.",
  private: "Only “Folkstead” and “New activity”.",
} satisfies Record<NotificationDetail, string>;

export function NotificationSample({ name, detail, whenUnmuted = false }: { name: string; detail: NotificationDetail; whenUnmuted?: boolean }) {
  const title = detail === "private" ? "Folkstead" : name;
  const body = detail === "private" ? "New activity" : detail === "names" ? "New message from Sam" : "Sam: Running ten minutes late.";
  return <div className="notification-sample">
    <p className="meta">{whenUnmuted ? "Sample when unmuted" : "Sample notification"}</p>
    <div className="notification-sample-message"><strong>{title}</strong><span>{body}</span></div>
  </div>;
}
