const uuid = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const notificationId = new RegExp(`^${uuid}$`);
const directPath = new RegExp(`^/c/[a-z0-9]+(?:-[a-z0-9]+)*/chat/messages/${uuid}$`);
const feedPath = /^\/c\/[a-z0-9]+(?:-[a-z0-9]+)*\/chat(?:\/announcements)?$/;

const quickInvitePath = new RegExp(`^/c/[a-z0-9]+(?:-[a-z0-9]+)*/meetups/quick-invites/${uuid}$`);
const meetupPath = new RegExp(`^/c/[a-z0-9]+(?:-[a-z0-9]+)*/meetups/(?:ballots/)?${uuid}$`);

export function isMeetupNotificationPath(value: unknown): value is string {
  return typeof value === "string" && meetupPath.exec(value)?.[0] === value;
}

export function isQuickInviteNotificationPath(value: unknown): value is string {
  return typeof value === "string" && quickInvitePath.exec(value)?.[0] === value;
}

export function isNotificationPath(value: unknown): value is string {
  return isDirectNotificationPath(value) || isFeedNotificationPath(value) || isQuickInviteNotificationPath(value) || isMeetupNotificationPath(value);
}

export function isFeedNotificationPath(value: unknown): value is string {
  return typeof value === "string" && feedPath.exec(value)?.[0] === value;
}

export function isNotificationId(value: unknown): value is string {
  return typeof value === "string" && notificationId.exec(value)?.[0] === value;
}

export function isDirectNotificationPath(value: unknown): value is string {
  return typeof value === "string" && directPath.exec(value)?.[0] === value;
}

const communityHomePath = /^\/c\/[a-z0-9]+(?:-[a-z0-9]+)*\/home$/;

export function isCommunityHomeNotificationPath(value: unknown): value is string {
  return typeof value === "string" && communityHomePath.exec(value)?.[0] === value;
}
