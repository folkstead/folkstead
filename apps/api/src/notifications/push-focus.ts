interface FocusEntry { revision: number; path: string | null; expiresAt: number }

/** A heartbeat belongs to one tab of one registered browser. Focus is deliberately lost on a restart. */
export class PushFocus {
  private readonly devices = new Map<string, Map<string, FocusEntry>>();

  update(deviceId: string, tabId: string, revision: number, path: string | null, now = Date.now()) {
    const tabs = this.devices.get(deviceId) ?? new Map<string, FocusEntry>();
    if ((tabs.get(tabId)?.revision ?? -1) >= revision) return;
    if (!tabs.has(tabId) && tabs.size >= 20) return;
    tabs.set(tabId, { revision, path, expiresAt: now + 20_000 });
    this.devices.set(deviceId, tabs);
  }

  focused(deviceId: string, path: string, now: Date) {
    const tabs = this.devices.get(deviceId);
    return tabs !== undefined && [...tabs.values()].some((tab) => tab.path === path && tab.expiresAt > now.getTime());
  }

  prune(now: Date) {
    for (const [id, tabs] of this.devices) {
      for (const [tabId, tab] of tabs) if (tab.expiresAt <= now.getTime()) tabs.delete(tabId);
      if (tabs.size === 0) this.devices.delete(id);
    }
  }
}
