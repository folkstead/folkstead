export function smsDraftUrl(platform: "ios" | "android", message: string) {
  return (platform === "ios" ? "sms:&body=" : "sms:?body=") + encodeURIComponent(message);
}

export function textHandoffFor({ phone, native, webShare, userAgent, platform, maxTouchPoints }: {
  phone: boolean;
  native: boolean;
  webShare: boolean;
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
}): "share" | "native" | "ios" | "android" | undefined {
  if (!phone && !native) return;
  if (webShare) return "share";
  if (native) return "native";
  if (/Android/i.test(userAgent)) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent)
    || (platform === "MacIntel" && maxTouchPoints > 1)) return "ios";
}
