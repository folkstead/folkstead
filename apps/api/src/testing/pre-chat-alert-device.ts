import { pushDevice } from "../db/schema/notifications.js";

/** Device columns available to the two history import migrations. */
export const preChatAlertDeviceColumns = {
  id: pushDevice.id, accountId: pushDevice.accountId, sessionId: pushDevice.sessionId, endpoint: pushDevice.endpoint,
  p256dh: pushDevice.p256dh, auth: pushDevice.auth, expiresAt: pushDevice.expiresAt, timeZone: pushDevice.timeZone,
  quietFrom: pushDevice.quietFrom, quietUntil: pushDevice.quietUntil, pausedUntil: pushDevice.pausedUntil,
  timingRevision: pushDevice.timingRevision, directMessages: pushDevice.directMessages, quickInvites: pushDevice.quickInvites,
};
