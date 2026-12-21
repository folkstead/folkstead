export function smsDraftUrl(platform: "ios" | "android", message: string) {
  return (platform === "ios" ? "sms:&body=" : "sms:?body=") + encodeURIComponent(message);
}
