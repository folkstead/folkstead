import type { pushDevice } from "../db/schema/notifications.js";

type DeviceTiming = Pick<typeof pushDevice.$inferSelect, "timeZone" | "quietFrom" | "quietUntil" | "pausedUntil">;

export function quietHoursAt(device: DeviceTiming, at: Date, timeZone = device.timeZone) {
  if (!device.quietFrom || !device.quietUntil || !timeZone) return false;
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(at);
  return device.quietFrom < device.quietUntil
    ? local >= device.quietFrom && local < device.quietUntil
    : local >= device.quietFrom || local < device.quietUntil;
}

export function timingSuppresses(device: DeviceTiming, at: Date) {
  return (device.pausedUntil !== null && at < device.pausedUntil) || quietHoursAt(device, at);
}

export function deviceTiming(device: DeviceTiming, now: Date) {
  return {
    quietHours: device.quietFrom && device.quietUntil ? { from: device.quietFrom, until: device.quietUntil } : null,
    pausedUntil: device.pausedUntil && now < device.pausedUntil ? device.pausedUntil.toISOString() : null,
  };
}
