import { expect, it } from "vitest";
import { button, container, interact, visit, first, mockApi } from "../journey-harness";

it("labels each current owner in the Members directory, beside You when the viewer owns the community", async () => {
  const ownerId = "10000000-0000-4000-8000-000000000001";
  const memberId = "10000000-0000-4000-8000-000000000002";
  const coOwnerId = "10000000-0000-4000-8000-000000000003";
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + first.id + "/members") {
      return Response.json({ viewerMembershipId: ownerId, members: [
        { membershipId: ownerId, displayName: "Alder", photoVersion: null, owner: true, badges: [] },
        { membershipId: memberId, displayName: "Birch", photoVersion: "0123456789abcdef", owner: false, badges: [{ feature: "available-to-call", label: "Available to call" }] },
        { membershipId: coOwnerId, displayName: "Cedar", photoVersion: null, owner: true, badges: [] },
      ] });
    }
    return Response.json({});
  });
  await visit("/c/sunday-table/members");
  const items = Array.from(container.querySelectorAll(".member-list > li"));
  expect(items.map((item) => item.textContent)).toEqual(["AAlder (You)Owner", "BirchAvailable to call", "CCedarOwner"]);
  const photo = items[1]?.querySelector(".avatar img");
  expect(photo?.getAttribute("src")).toBe("/api/communities/" + first.id + "/members/" + memberId + "/photo?v=0123456789abcdef");
  expect(items[0]?.querySelector(".avatar img")).toBeNull();
  const alder = items[0];
  expect(alder?.querySelector('.chip')?.textContent).toBe("Owner");
  expect(alder?.querySelector("a")?.textContent).toContain("Alder (You)");
  expect(alder?.querySelector("a .chip")).not.toBeNull();
  expect(items[1]?.querySelector(".chip")?.textContent).toBe("Available to call");
  expect(items[2]?.textContent).not.toContain("Available to call");
  expect(items[2]?.querySelector(".chip")?.textContent).toBe("Owner");
});

it("draws the badges the server sends, for a feature the page has never heard of", async () => {
  const memberId = "10000000-0000-4000-8000-000000000002";
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + first.id + "/members") {
      return Response.json({ viewerMembershipId: memberId, members: [
        { membershipId: memberId, displayName: "Birch", photoVersion: null, owner: false, badges: [{ feature: "something-new", label: "On a walk" }] },
      ] });
    }
    return Response.json({});
  });
  await visit("/c/sunday-table/members");
  expect(Array.from(container.querySelectorAll(".member-list .chip")).map((chip) => chip.textContent)).toEqual(["On a walk"]);
});

it("clears a block confirmation when navigating directly to another member", async () => {
  const birch = "10000000-0000-4000-8000-000000000002";
  const cedar = "10000000-0000-4000-8000-000000000003";
  const profiles = "/api/communities/" + first.id + "/members/";
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path.startsWith(profiles) && path.endsWith("/profile")) {
      return Response.json({ displayName: path.includes(birch) ? "Birch" : "Cedar", photoVersion: null,
        isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] } });
    }
    return Response.json({});
  });
  const app = await visit("/c/sunday-table/members/" + birch);
  await interact(() => button("Block")?.click());
  expect(container.textContent).toContain("Block Birch in Sunday Table?");
  await interact(() => { void app.navigate({ to: "/c/$slug/members/$membershipId", params: { slug: first.slug, membershipId: cedar } }); });
  expect(container.querySelector("h1")?.textContent).toBe("Cedar");
  expect(container.textContent).not.toContain("Confirm block");
});
