import { expect, it } from "vitest";
import { container, visit, first, mockApi } from "../journey-harness";

it("labels each current owner in the Members directory, beside You when the viewer owns the community", async () => {
  const ownerId = "10000000-0000-4000-8000-000000000001";
  const memberId = "10000000-0000-4000-8000-000000000002";
  const coOwnerId = "10000000-0000-4000-8000-000000000003";
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + first.id + "/members") {
      return Response.json({ viewerMembershipId: ownerId, members: [
        { membershipId: ownerId, displayName: "Alder", photoVersion: null, owner: true },
        { membershipId: memberId, displayName: "Birch", photoVersion: "0123456789abcdef", owner: false },
        { membershipId: coOwnerId, displayName: "Cedar", photoVersion: null, owner: true },
      ] });
    }
    return Response.json({});
  });
  await visit("/c/sunday-table/members");
  const items = Array.from(container.querySelectorAll(".member-list > li"));
  expect(items.map((item) => item.textContent)).toEqual(["AAlder (You)Owner", "Birch", "CCedarOwner"]);
  const photo = items[1]?.querySelector(".avatar img");
  expect(photo?.getAttribute("src")).toBe("/api/communities/" + first.id + "/members/" + memberId + "/photo?v=0123456789abcdef");
  expect(items[0]?.querySelector(".avatar img")).toBeNull();
  const alder = items[0];
  expect(alder?.querySelector('.chip')?.textContent).toBe("Owner");
  expect(alder?.querySelector("a")?.textContent).toContain("Alder (You)");
  expect(alder?.querySelector("a .chip")).not.toBeNull();
  expect(items[1]?.querySelector(".chip")).toBeNull();
  expect(items[2]?.querySelector(".chip")?.textContent).toBe("Owner");
});
