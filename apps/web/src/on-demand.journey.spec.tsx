import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { communityAreas } from "@folkstead/contracts/areas";
import type { AreaId } from "@folkstead/contracts/areas";
import type { OnDemand } from "#platform/web";
import { chatPages, messageMemberAction } from "#chat/web/shell";
import { discussionsPages } from "#discussions/web/shell";
import { meetupsPages } from "#meetups/web/shell";
import { requiredProfileCard } from "#profile-dates/web/shell";
import { availableToCallPart } from "#usual-times/web/shell";
import { areaWeb } from "./areas";
import { button, container, first, home, homePath, interact, mockApi, visit, visitAreas } from "./journey-harness";

/*
 * Areas' code downloads when it is first needed. The test setup has every area's modules in the module cache, so these
 * specs replace an area's `load` and `peek` with spies to make a download slow, fail, or watch whether it was asked for.
 */

/** The areas with one switched by a feature the test community does not have, so the area is listed but off. */
const switchedOff = (off: AreaId) => communityAreas.map((area) => area.id === off ? { ...area, feature: "off-in-this-test" } : area);

function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("The area has no such part.");
  return value;
}

/** The error a browser gives when it cannot fetch a module, naming the file. */
const failedDownload = (file: string) => new TypeError("Failed to fetch dynamically imported module: http://localhost/assets/" + file);

/** Makes a part behave as if it has not downloaded yet: its first download fails, and the next one arrives. */
async function failFirstDownload<M>(part: OnDemand<M>, file: string) {
  const arrived = await part.load();
  let downloaded = false;
  vi.spyOn(part, "peek").mockImplementation(() => downloaded ? arrived : undefined);
  return vi.spyOn(part, "load").mockRejectedValueOnce(failedDownload(file)).mockImplementation(() => {
    downloaded = true;
    return Promise.resolve(arrived);
  });
}

function mockCommunity(extra: (path: string) => Response = () => Response.json({})) {
  return mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : extra(path));
}

describe("an area that is off", () => {
  it("downloads none of the area's Home cards", async () => {
    const cards = present(areaWeb.meetups.home).cards;
    const load = vi.spyOn(cards, "load");
    const peek = vi.spyOn(cards, "peek");
    mockCommunity((path) => path === homePath ? Response.json({ areas: [], recentActivity: [] }) : Response.json({}));
    await visitAreas(switchedOff("meetups"), "/c/sunday-table/home");
    expect(container.querySelector("h1")?.textContent).toBe("Home");
    expect(load).not.toHaveBeenCalled();
    expect(peek).not.toHaveBeenCalled();
  });

  it("downloads nothing for the frame", async () => {
    const frame = present(areaWeb.chat.frame);
    const load = vi.spyOn(frame, "load");
    const peek = vi.spyOn(frame, "peek");
    mockCommunity((path) => path === homePath ? Response.json({ areas: [], recentActivity: [] }) : Response.json({}));
    await visitAreas(switchedOff("chat"), "/c/sunday-table/home");
    expect(container.querySelector("h1")?.textContent).toBe("Home");
    expect(load).not.toHaveBeenCalled();
    expect(peek).not.toHaveBeenCalled();
  });

  it("downloads none of Chat's frame parts, Home cards, or pages, and asks Chat for nothing, while Chat's own switch is off", async () => {
    const parts = [present(areaWeb.chat.frame), present(areaWeb.chat.home).cards, chatPages, messageMemberAction];
    const loads = parts.map((part) => vi.spyOn(part, "load"));
    const peeks = parts.map((part) => vi.spyOn(part, "peek"));
    const fetcher = mockApi((path) => {
      if (path === "/api/communities/" + first.slug) return Response.json({ ...first, features: first.features.filter((id) => id !== "chat") });
      return path === homePath ? Response.json({ areas: [{ id: "meetups", data: home().areas[0]?.data }], recentActivity: [] }) : Response.json({});
    });
    await visit("/c/sunday-table/home");
    expect(container.querySelector("h1")?.textContent).toBe("Home");
    for (const load of loads) expect(load).not.toHaveBeenCalled();
    for (const peek of peeks) expect(peek).not.toHaveBeenCalled();
    expect(fetcher.mock.calls.some(([path]) => /\/chat|direct-messages/.test(String(path)))).toBe(false);
  });

  it("is unlike an area that is on, whose frame parts the frame asks for", async () => {
    const peek = vi.spyOn(present(areaWeb.chat.frame), "peek");
    mockCommunity((path) => path === homePath ? Response.json({ areas: [], recentActivity: [] }) : Response.json({}));
    await visitAreas(communityAreas, "/c/sunday-table/home");
    expect(peek).toHaveBeenCalled();
  });
});

describe("a page whose code cannot download", () => {
  const discussions = () => Response.json({ items: [], nextCursor: null, photosEnabled: false });

  it("shows the retry page, and Try again downloads again and shows the page", async () => {
    const load = vi.spyOn(discussionsPages, "load").mockRejectedValueOnce(failedDownload("discussions-pages-a.js"));
    mockCommunity(discussions);
    await visit("/c/sunday-table/conversations");
    expect(container.querySelector("h1")?.textContent).toBe("We couldn’t load this page.");
    await interact(() => button("Try again")?.click());
    expect(load).toHaveBeenCalledTimes(2);
    expect(container.querySelector("h1")?.textContent).toBe("Discussions");
  });

  it("reloads the page when the same download fails again after a retry while online", async () => {
    vi.spyOn(discussionsPages, "load").mockRejectedValue(failedDownload("discussions-pages-b.js"));
    const reload = vi.fn();
    mockCommunity(discussions);
    await visit("/c/sunday-table/conversations");
    await interact(() => button("Try again")?.click());
    expect(container.querySelector("h1")?.textContent).toBe("We couldn’t load this page.");
    vi.stubGlobal("location", { ...window.location, reload });
    await interact(() => button("Try again")?.click());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("keeps trying again in place while offline", async () => {
    const load = vi.spyOn(discussionsPages, "load").mockRejectedValue(failedDownload("discussions-pages-c.js"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const reload = vi.fn();
    mockCommunity(discussions);
    await visit("/c/sunday-table/conversations");
    await interact(() => button("Try again")?.click());
    vi.stubGlobal("location", { ...window.location, reload });
    await interact(() => button("Try again")?.click());
    expect(reload).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(3);
    expect(container.querySelector("h1")?.textContent).toBe("We couldn’t load this page.");
  });

  it("shows the shared retry page in place of the Meetups list's own error when Meetups never arrived", async () => {
    vi.spyOn(meetupsPages, "peek").mockReturnValue(undefined);
    vi.spyOn(meetupsPages, "load").mockRejectedValueOnce(failedDownload("meetups-pages-a.js"));
    mockCommunity();
    await visit("/c/sunday-table/meetups");
    expect(container.querySelector("h1")?.textContent).toBe("We couldn’t load this page.");
  });
});

describe("Home's cards", () => {
  it("say that part of Home could not load, and Try again downloads them", async () => {
    const load = await failFirstDownload(present(areaWeb.meetups.home).cards, "meetups-home-a.js");
    mockCommunity((path) => path === homePath ? Response.json(home(undefined, { announcements: 0, community: 1 })) : Response.json({}));
    await visitAreas(communityAreas, "/c/sunday-table/home");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t load part of Home.");
    expect(container.querySelector("#community-home-next")).toBeNull();
    expect(container.querySelector("#community-home-unread")).not.toBeNull();
    await interact(() => button("Try again")?.click());
    expect(load).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("We couldn’t load part of Home.");
    expect(container.querySelector("#community-home-next")).not.toBeNull();
  });
});

describe("Home's required-profile card", () => {
  const requiredPath = "/api/communities/" + first.id + "/profile-dates/me/required";

  it("joins the message that part of Home could not load, and Try again downloads it", async () => {
    const load = await failFirstDownload(requiredProfileCard, "required-profile-a.js");
    const fetcher = mockCommunity((path) => path === homePath ? Response.json(home(undefined, { announcements: 0, community: 1 })) : Response.json({}));
    await visitAreas(communityAreas, "/c/sunday-table/home");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t load part of Home.");
    expect(fetcher.mock.calls.some(([path]) => path === requiredPath)).toBe(false);
    await interact(() => button("Try again")?.click());
    expect(load).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("We couldn’t load part of Home.");
    expect(fetcher.mock.calls.some(([path]) => path === requiredPath)).toBe(true);
  });
});

describe("a profile setting", () => {
  const communityApi = "/api/communities/" + first.id;
  const selfProfile = { revision: 1, membershipId: "10000000-0000-4000-8000-000000000002", displayName: "North at the table", photoVersion: null, fields: [], layout: { sections: [] }, inactiveEntries: [], celebration: null };

  function mockProfile(features: string[]) {
    return mockApi((path) => {
      if (path === "/api/communities/" + first.slug) return Response.json({ ...first, features });
      if (path === communityApi + "/profile-dates/me") return Response.json(selfProfile);
      if (path === communityApi + "/available-to-call/me") return Response.json({ on: true, hasUsualTimes: true });
      if (path === communityApi + "/member-since-sharing/me") return Response.json({ shown: true });
      if (path === communityApi + "/attendance-sharing/me") return Response.json({ shown: false });
      return new Response(null, { status: 404 });
    });
  }
  const headings = () => Array.from(container.querySelectorAll("h2")).map((heading) => heading.textContent);

  it("whose feature is off is never downloaded", async () => {
    const load = vi.spyOn(availableToCallPart, "load");
    mockProfile(["members-directory", "meetups", "attendee-names"]);
    await visit("/c/sunday-table/profile");
    expect(headings()).toContain("Privacy");
    expect(load).not.toHaveBeenCalled();
  });

  it("whose feature is on is downloaded and shown", async () => {
    const load = vi.spyOn(availableToCallPart, "load");
    mockProfile(["members-directory", "meetups", "attendee-names", "available-to-call"]);
    await visit("/c/sunday-table/profile");
    expect(load).toHaveBeenCalledTimes(1);
    expect(headings()).toContain("Available to Call");
  });
});

describe("a page whose code is still downloading", () => {
  it("keeps the previous page and shows the progress line after its delay", async () => {
    const pages = await meetupsPages.load();
    const download = Promise.withResolvers<typeof pages>();
    vi.spyOn(meetupsPages, "load").mockReturnValueOnce(download.promise);
    mockCommunity((path) => {
      if (path === homePath) return Response.json(home());
      if (path.includes("/meetups?view=upcoming")) return Response.json({ items: [], nextCursor: null, nextConfirmed: null, needsReply: [], changeNotices: [] });
      if (path.endsWith("/meetup-ballots")) return Response.json({ items: [] });
      return Response.json({});
    });
    const app = await visit("/c/sunday-table/home");
    await interact(() => {
      void app.navigate({ to: "/c/$slug/meetups", params: { slug: first.slug } });
    });
    expect(container.querySelector("h1")?.textContent).toBe("Home");
    await act(() => new Promise<void>((resolve) => { setTimeout(resolve, 200); }));
    expect(container.querySelector(".route-progress")).not.toBeNull();
    expect(container.querySelector("h1")?.textContent).toBe("Home");
    await interact(() => download.resolve(pages));
    expect(container.querySelector("h1")?.textContent).toBe("Meetups");
    expect(container.querySelector(".route-progress")).toBeNull();
  });
});
