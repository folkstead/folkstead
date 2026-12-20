import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { openTestApp } from "../testing/test-app.js";

// The app's /api middleware sets this header, so the check runs on the whole app; the unread specs in chat-api run on Chat alone.
it("tells clients not to cache the unread summary or the communities overview", async () => {
  const app = await openTestApp();
  try {
    await app.register("unread-cache@example.test");
    const cookie = await app.signIn("unread-cache@example.test");
    const created = await app.request("/api/communities", {
      cookie, headers: { "idempotency-key": randomUUID() },
      json: { name: "Unread cache", purpose: "Talk together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(created.status).toBe(201);
    const { id } = communitySchema.parse(await created.json());
    for (const path of [`/api/communities/${id}/chat/unread`, "/api/me/communities/overview"]) {
      const response = await app.request(path, { cookie });
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  } finally {
    await app.close();
  }
});
