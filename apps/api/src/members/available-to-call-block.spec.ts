import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { addMember, blockBetween, createCommunity, createPerson, directoryBadges, mondayAfternoon, optInToCall, profileBadges } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

// Blocks live in Direct Messages, so Members and Profile Dates cannot set one up; this runs on the whole app.
let app: TestApp;
afterEach(() => vi.useRealTimers());
beforeAll(async () => { app = await openTestApp(); });
afterAll(async () => app?.close());

it("hides the badge from both members of a block in the directory and on profiles, not from a third member", async () => {
  const owner = await createPerson(app, "atcb-owner@example.test");
  const people = new Map<string, Awaited<ReturnType<typeof createPerson>>>();
  for (const name of ["ann", "ben", "cat"]) people.set(name, await createPerson(app, "atcb-" + name + "@example.test"));
  const person = (name: string) => people.get(name) ?? owner;
  const communityId = await createCommunity(app, owner, "Badge blocks", { "available-to-call": "on" });
  const ids = new Map<string, string>();
  for (const name of ["ann", "ben", "cat"]) {
    const id = addMember(app, communityId, person(name), name);
    ids.set(name, id);
    optInToCall(app, communityId, id, person(name).accountId);
  }
  const id = (name: string) => ids.get(name) ?? "";
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });

  const shown = async (viewer: string, subject: string) => [
    (await directoryBadges(app, communityId, person(viewer))).get(id(subject))?.includes("available-to-call"),
    (await profileBadges(app, communityId, person(viewer), id(subject)))?.includes("available-to-call"),
  ];
  expect(await shown("ann", "ben")).toEqual([true, true]);

  blockBetween(app, communityId, id("ann"), id("ben"), id("ben"));

  expect(await shown("ann", "ben")).toEqual([false, false]);
  expect(await shown("ben", "ann")).toEqual([false, false]);
  expect([...await shown("ann", "ann"), ...await shown("ben", "ben")]).toEqual([true, true, true, true]);
  expect([...await shown("cat", "ann"), ...await shown("cat", "ben")]).toEqual([true, true, true, true]);
});
