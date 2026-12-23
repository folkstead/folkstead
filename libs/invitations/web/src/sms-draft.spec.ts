import { expect, it } from "vitest";
import { smsDraftUrl, textHandoffFor } from "./sms-draft";

const desktop = { phone: false, native: false, webShare: false, userAgent: "Mozilla/5.0 (Windows NT 10.0)", platform: "Win32", maxTouchPoints: 0 };

it("selects Web Share or the platform draft only on phone and native layouts", () => {
  expect(textHandoffFor({ ...desktop, webShare: true })).toBeUndefined();
  expect(textHandoffFor({ ...desktop, phone: true })).toBeUndefined();
  expect(textHandoffFor({ ...desktop, phone: true, webShare: true, userAgent: "Android" })).toBe("share");
  expect(textHandoffFor({ ...desktop, phone: true, userAgent: "Android" })).toBe("android");
  expect(textHandoffFor({ ...desktop, phone: true, userAgent: "iPhone" })).toBe("ios");
  expect(textHandoffFor({ ...desktop, phone: true, userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 })).toBe("ios");
  expect(textHandoffFor({ ...desktop, native: true })).toBe("native");
});

it("puts the full Unicode message and join URL in the correct SMS body for each platform", () => {
  const message = "Join Café + Friends\n\nhttps://folkstead.app/invitations/example?from=a%2Bb&preview=1";
  const encoded = "Join%20Caf%C3%A9%20%2B%20Friends%0A%0Ahttps%3A%2F%2Ffolkstead.app%2Finvitations%2Fexample%3Ffrom%3Da%252Bb%26preview%3D1";
  expect(smsDraftUrl("ios", message)).toBe("sms:&body=" + encoded);
  expect(smsDraftUrl("android", message)).toBe("sms:?body=" + encoded);
});
