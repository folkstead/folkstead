import { expect, it } from "vitest";
import { communityAreas } from "@folkstead/contracts/areas";
import { areaSignInReturns, areaWeb } from "./areas";

it.each(communityAreas.map(({ id }) => id))("has a registry entry for %s with the route of its tab", (id) => {
  const area = communityAreas.find((candidate) => candidate.id === id);
  expect(areaWeb[id].tab.to).toBe("/c/$slug/" + area?.contributes.tab?.path);
});

it("has a component for every Home card an area declares, and none it does not", async () => {
  for (const { id, contributes } of communityAreas) {
    const declared = (contributes.homeCards ?? []).map((card) => card.id).sort();
    const home = await areaWeb[id].home?.cards.load();
    expect(home?.ids.slice().sort() ?? []).toEqual(declared);
  }
});

it("has an unread watcher for every area that counts unread items, and for no other", async () => {
  for (const { id, contributes } of communityAreas) expect((await areaWeb[id].frame?.load())?.Unread !== undefined).toBe(contributes.unread === true);
});

it("reads Home's response only for the areas whose cards need data", () => {
  expect(communityAreas.filter(({ id }) => areaWeb[id].home?.data).map(({ id }) => id)).toEqual(["meetups", "chat"]);
});

it("lists the pages sign-in may return to from the areas", () => {
  expect(areaSignInReturns.some((page) => page.accepts("/c/sunday-table/meetups/new"))).toBe(true);
  expect(areaSignInReturns.some((page) => page.accepts("/communities"))).toBe(false);
});
