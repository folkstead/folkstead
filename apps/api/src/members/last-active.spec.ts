import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { memberAccessListSchema } from "#members/contracts";
import { community, membership } from "#platform/api/schema";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";

it("records only explicit, session-bound activity on the current membership's local date", async () => {
  const app = await openTestApp();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-14T07:59:55Z"));
  try {
    const owner = await createPerson(app, "last-active-owner@example.test");
    const member = await createPerson(app, "last-active-member@example.test");
    const west = await createCommunity(app, owner, "Last Active West");
    const east = await createCommunity(app, owner, "Last Active East");
    app.db.update(community).set({ timeZone: "America/Los_Angeles" }).where(eq(community.id, west)).run();
    const westMembership = addMember(app, west, member, "West Neighbor");
    const eastMembership = addMember(app, east, member, "East Neighbor");
    const url = (id: string, tail: string) => `/api/communities/${id}/members${tail}`;
    async function access(id: string) {
      const response = await app.request(url(id, "/access"), { cookie: owner.cookie });
      expect(response.headers.get("cache-control")).toContain("no-store");
      return memberAccessListSchema.parse(await response.json()).members;
    }
    async function claim(slug: string, cookie: string) {
      const response = await app.request("/api/communities/" + slug, { cookie });
      expect(response.status).toBe(200);
      return z.object({ activityClaim: z.string() }).parse(await response.json()).activityClaim;
    }
    const report = (id: string, activityClaim: string, cookie?: string) =>
      app.request(url(id, "/me/activity"), { ...(cookie ? { cookie } : {}), json: { activityClaim } });
    const westClaim = await claim("last-active-west", member.cookie);
    expect((await app.request(url(west, ""), { cookie: member.cookie })).status).toBe(200);
    expect((await access(west)).find((row) => row.membershipId === westMembership)?.lastActiveOn).toBeNull();
    expect((await report(west, westClaim)).status).toBe(401);
    expect((await report(east, westClaim, member.cookie)).status).toBe(409);
    expect((await report(west, westClaim, owner.cookie)).status).toBe(409);
    const otherSession = await app.signIn("last-active-member@example.test");
    expect((await report(west, westClaim, otherSession)).status).toBe(409);
    expect((await access(west)).find((row) => row.membershipId === westMembership)?.lastActiveOn).toBeNull();
    expect((await report(west, westClaim, member.cookie)).status).toBe(204);
    expect((await access(west)).find((row) => row.membershipId === westMembership)).toEqual({
      membershipId: westMembership, displayName: "West Neighbor", role: "member", status: "active", accessVersion: 0,
      lastActiveOn: "2026-12-13", setupStatus: "pending", usualTimesSet: false, notificationsStatus: "unknown",
    });
    expect((await access(east)).find((row) => row.membershipId === eastMembership)?.lastActiveOn).toBeNull();
    const eastClaim = await claim("last-active-east", otherSession);
    expect((await report(east, eastClaim, otherSession)).status).toBe(204);
    expect((await access(east)).find((row) => row.membershipId === eastMembership)?.lastActiveOn).toBe("2026-12-14");
    expect((await access(west)).find((row) => row.membershipId === westMembership)?.lastActiveOn).toBe("2026-12-13");

    vi.setSystemTime(new Date("2026-12-14T08:00:05Z"));
    await app.restart();
    expect((await access(west)).find((row) => row.membershipId === westMembership)?.lastActiveOn).toBe("2026-12-13");
    expect((await report(west, westClaim, member.cookie)).status).toBe(204);
    expect((await access(west)).find((row) => row.membershipId === westMembership)?.lastActiveOn).toBe("2026-12-14");
    expect((await access(east)).find((row) => row.membershipId === eastMembership)?.lastActiveOn).toBe("2026-12-14");

    for (const tail of ["", "/choices", `/${westMembership}/profile`]) {
      for (const cookie of [owner.cookie, member.cookie]) {
        const profileOrDirectory = await app.request(url(west, tail), { cookie });
        expect(profileOrDirectory.status).toBe(200);
        expect(await profileOrDirectory.text()).not.toContain("lastActive");
      }
    }
    expect((await app.request(url(west, "/access"), { cookie: member.cookie })).status).toBe(404);
    const changeAccess = (tail: string, json: object) => app.request(url(west, `/${westMembership}${tail}`), {
      cookie: owner.cookie, method: "PATCH", json,
    });
    const appointed = await changeAccess("/role", { role: "admin", expectedAccessVersion: 0 });
    expect(appointed.status).toBe(200);
    expect(await appointed.json()).not.toHaveProperty("lastActiveOn");
    expect((await app.request(url(west, "/access"), { cookie: member.cookie })).status).toBe(200);
    expect((await app.request(url(east, "/access"), { cookie: member.cookie })).status).toBe(404);
    expect((await changeAccess("/role", { role: "member", expectedAccessVersion: 1 })).status).toBe(200);
    expect((await app.request(url(west, "/access"), { cookie: member.cookie })).status).toBe(404);
    expect((await changeAccess("/access", { status: "suspended", expectedAccessVersion: 2 })).status).toBe(200);
    vi.setSystemTime(new Date("2026-12-15T08:00:05Z"));
    expect((await app.request(url(west, "/access"), { cookie: member.cookie })).status).toBe(404);
    expect((await report(west, westClaim, member.cookie)).status).toBe(404);
    expect((await access(west)).find((row) => row.membershipId === westMembership)?.lastActiveOn).toBe("2026-12-14");

    const removed = await app.request(url(west, `/${westMembership}`), {
      cookie: owner.cookie, method: "DELETE", json: { reason: "member-request", expectedAccessVersion: 3 },
    });
    expect(removed.status).toBe(204);
    expect((await access(west)).some((row) => row.membershipId === westMembership)).toBe(false);
    expect(app.db.select({ status: membership.status, lastActiveOn: membership.lastActiveOn })
      .from(membership).where(eq(membership.id, westMembership)).get()).toEqual({ status: "revoked", lastActiveOn: null });
    expect((await access(east)).find((row) => row.membershipId === eastMembership)?.lastActiveOn).toBe("2026-12-14");
  } finally {
    vi.useRealTimers();
    await app.close();
  }
});
