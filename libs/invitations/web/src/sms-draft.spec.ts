import { expect, it } from "vitest";
import { smsDraftUrl } from "./sms-draft";

it("puts the full Unicode message and join URL in the correct SMS body for each platform", () => {
  const message = "Join Café + Friends\n\nhttps://folkstead.app/invitations/example?from=a%2Bb&preview=1";
  const encoded = "Join%20Caf%C3%A9%20%2B%20Friends%0A%0Ahttps%3A%2F%2Ffolkstead.app%2Finvitations%2Fexample%3Ffrom%3Da%252Bb%26preview%3D1";
  expect(smsDraftUrl("ios", message)).toBe("sms:&body=" + encoded);
  expect(smsDraftUrl("android", message)).toBe("sms:?body=" + encoded);
});
