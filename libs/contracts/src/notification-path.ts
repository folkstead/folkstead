const uuid = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const notificationId = new RegExp(`^${uuid}$`);
const directPath = new RegExp(`^/c/[a-z0-9]+(?:-[a-z0-9]+)*/chat/messages/${uuid}$`);

const quickInvitePath = new RegExp(`^/c/[a-z0-9]+(?:-[a-z0-9]+)*/meetups/quick-invites/${uuid}$`);

export function isQuickInviteNotificationPath(value: unknown): value is string {
  return typeof value === "string" && quickInvitePath.exec(value)?.[0] === value;
}

export function isNotificationPath(value: unknown): value is string {
  return isDirectNotificationPath(value) || isQuickInviteNotificationPath(value);
}

export function isNotificationId(value: unknown): value is string {
  return typeof value === "string" && notificationId.exec(value)?.[0] === value;
}

export function isDirectNotificationPath(value: unknown): value is string {
  return typeof value === "string" && directPath.exec(value)?.[0] === value;
}
