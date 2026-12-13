import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { generatedInvitationSchema } from "#invitations/contracts";
import { openTestApp } from "../testing/test-app.js";

// The app's /api middleware sets this header and the app provides the mail service, so these run on the whole app; the
// invitation specs in invitations-api run on Invitations and Communities alone.
it("tells clients not to cache a generated invitation link and mails an issued one from the app's mail service", async () => {
  const app = await openTestApp();
  try {
    await app.register("invite-owner@example.test");
    const cookie = await app.signIn("invite-owner@example.test");
    const created = await app.request("/api/communities", {
      cookie, headers: { "idempotency-key": randomUUID() },
      json: { name: "Invitation cache", purpose: "Talk together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(created.status).toBe(201);
    const { id } = communitySchema.parse(await created.json());
    const generated = await app.request(`/api/communities/${id}/invitations/generate`, { cookie, json: { email: "guest@example.test" } });
    expect(generated.status).toBe(201);
    expect(generated.headers.get("cache-control")).toBe("no-store");
    expect(new URL(generatedInvitationSchema.parse(await generated.json()).url).pathname).toMatch(/^\/invitations\/[A-Za-z0-9_-]{43}$/);
    const issued = await app.request(`/api/communities/${id}/invitations`, { cookie, json: { email: "other-guest@example.test" } });
    expect(issued.status).toBe(201);
    const mail = app.inbox.messages.findLast((message) => message.to === "other-guest@example.test");
    expect(mail?.subject).toBe("Your Folkstead invitation");
    expect(mail?.text.trim()).toMatch(/^http:\/\/127\.0\.0\.1:5173\/invitations\/[A-Za-z0-9_-]{43}$/);
  } finally {
    await app.close();
  }
});
