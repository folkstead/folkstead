/** "Good morning" from 5:00 AM, "Good afternoon" from noon, and "Good evening" from 5:00 PM to 5:00 AM, on the viewer's clock. */
export function greeting(timeZone: string, now: number): "Good morning" | "Good afternoon" | "Good evening" {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (hour >= 5 && hour < 12) return "Good morning";
  return hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
}
