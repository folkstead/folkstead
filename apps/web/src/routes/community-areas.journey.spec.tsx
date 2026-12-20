import { beforeEach, describe, expect, it, vi } from "vitest";
import { communityAreas } from "@folkstead/contracts/areas";
import type { AreaId } from "@folkstead/contracts/areas";
import { button, container, first, interact, mockApi, noUnread, priorities, visitAreas } from "../journey-harness";
import type { Handler } from "../journey-harness";

/*
 * The tabs and Home are drawn from a list of areas. These specs turn each area off in turn with a test list, since no
 * area but Members has a real switch yet.
 */

const without = (...off: AreaId[]) => communityAreas.filter(({ id }) => !off.includes(id));
const labels = ["Home", "Meetups", "Chat", "Discussions", "Members", "Profile", "Admin"];
const member = { membership: { displayName: "North", role: "member" } };

const streams: string[] = [];

class FakeStream extends EventTarget {
  constructor(readonly url: string) {
    super();
    streams.push(url);
  }
  close() {}
}

beforeEach(() => {
  streams.length = 0;
  vi.stubGlobal("EventSource", FakeStream);
});

const texts = (selector: string) => Array.from(container.querySelectorAll(selector)).map((item) => item.textContent?.trim());
const desktopTabs = () => texts('nav[aria-label="Community"] a');
const phoneTabs = () => texts('nav[aria-label="Community mobile"] > a');
const moreTabs = () => texts("#community-more a");
const withHelp = (tabs: string[]) => [...tabs, "Help"];

function mockCommunity(unread?: Handler, extra: Handler = () => Response.json({})) {
  return mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path === "/api/communities/" + first.id + "/profile-view") return Response.json({
      membershipId: "10000000-0000-4000-8000-000000000002",
      profile: { displayName: first.membership.displayName, isViewer: true, photoVersion: null, owner: true, badges: [], fields: [], layout: { sections: [] } },
    });
    return extra(path, options);
  }, unread);
}

describe("the tab bars", () => {
  it("show every tab to an owner, with the first four in the phone bar and the rest under More", async () => {
    mockCommunity();
    await visitAreas(communityAreas, "/c/sunday-table/home");
    expect(desktopTabs()).toEqual(withHelp(labels));
    expect(phoneTabs()).toEqual(labels.slice(0, 4));
    await interact(() => button("More")?.click());
    expect(moreTabs()).toEqual(withHelp(labels.slice(4)));
    expect(Array.from(container.querySelectorAll("#community-more a"), (link) => link.querySelector("svg[aria-hidden='true']") !== null)).toEqual(withHelp(labels.slice(4)).map(() => true));
  });

  it.each([["Meetups", "meetups"], ["Chat", "chat"], ["Discussions", "discussions"], ["Members", "members"]] as const)("have no %s tab, anywhere, when that area is off", async (label, area) => {
    mockCommunity();
    await visitAreas(without(area), "/c/sunday-table/home");
    const remaining = labels.filter((name) => name !== label);
    expect(desktopTabs()).toEqual(withHelp(remaining));
    expect(phoneTabs()).toEqual(remaining.slice(0, 4));
    await interact(() => button("More")?.click());
    expect(moreTabs()).toEqual(withHelp(remaining.slice(4)));
  });

  it("give a member no Admin tab", async () => {
    mockCommunity();
    await visitAreas(communityAreas, "/c/sunday-table/home", member);
    expect(desktopTabs()).toEqual(withHelp(labels.slice(0, -1)));
    await interact(() => button("More")?.click());
    expect(moreTabs()).toEqual(withHelp(labels.slice(4, -1)));
  });

  describe("with the owner's order", () => {
    const tabOrder = ["profile", "members", "chat"];
    const arranged = ["Home", "Profile", "Members", "Chat", "Meetups", "Discussions", "Admin"];

    it("follow it in both bars, with Home first and Admin last", async () => {
      mockCommunity();
      await visitAreas(communityAreas, "/c/sunday-table/home", { tabOrder });
      expect(desktopTabs()).toEqual(withHelp(arranged));
      expect(phoneTabs()).toEqual(["Home", "Profile", "Members", "Chat"]);
      await interact(() => button("More")?.click());
      expect(moreTabs()).toEqual(["Meetups", "Discussions", "Admin", "Help"]);
    });

    it("show a member the same order with no Admin", async () => {
      mockCommunity();
      await visitAreas(communityAreas, "/c/sunday-table/home", { ...member, tabOrder });
      expect(desktopTabs()).toEqual(withHelp(arranged.slice(0, -1)));
      await interact(() => button("More")?.click());
      expect(moreTabs()).toEqual(["Meetups", "Discussions", "Help"]);
    });

    it("keep Home first and Admin last even when the order names them", async () => {
      mockCommunity();
      await visitAreas(communityAreas, "/c/sunday-table/home", { tabOrder: ["admin", "chat", "home"] });
      expect(desktopTabs()).toEqual(["Home", "Chat", "Meetups", "Discussions", "Members", "Profile", "Admin", "Help"]);
    });

    it("show the Profile icon on the phone bar", async () => {
      mockCommunity();
      await visitAreas(communityAreas, "/c/sunday-table/home", { tabOrder });
      const profile = Array.from(container.querySelectorAll('nav[aria-label="Community mobile"] > a')).find((tab) => tab.textContent?.trim() === "Profile");
      expect(profile?.querySelector("svg")).not.toBeNull();
    });
  });

  it("keep Help under More when every community tab fits in the phone bar", async () => {
    mockCommunity();
    await visitAreas(without("discussions", "members", "profile", "admin"), "/c/sunday-table/home");
    expect(desktopTabs()).toEqual(["Home", "Meetups", "Chat", "Help"]);
    expect(phoneTabs()).toEqual(["Home", "Meetups", "Chat"]);
    await interact(() => button("More")?.click());
    expect(moreTabs()).toEqual(["Help"]);
  });

  it("open More as a sheet that marks the page, closes on navigation and Escape, and gives focus back", async () => {
    mockCommunity();
    const app = await visitAreas(communityAreas, "/c/sunday-table/profile/view");
    const sheet = () => container.querySelector<HTMLDialogElement>("dialog#community-more");
    const openMore = () => interact(() => button("More")?.click());
    await openMore();
    expect(sheet()?.open).toBe(true);
    expect(sheet()?.querySelector("h2")?.textContent).toBe("More");
    expect(texts('#community-more a[aria-current="page"]')).toEqual(["Profile"]);
    await interact(() => { sheet()?.dispatchEvent(new Event("cancel", { cancelable: true })); });
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(button("More"));
    await openMore();
    const help = Array.from(container.querySelectorAll<HTMLAnchorElement>("#community-more a")).at(-1);
    await interact(() => help?.click());
    expect(app.state.location.pathname).toBe("/c/sunday-table/help");
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(button("More"));
    // Going back leaves no sheet, and going forward to the page it was opened on does not bring it back.
    await openMore();
    await interact(() => app.history.back());
    expect(sheet()).toBeNull();
    await interact(() => app.history.forward());
    expect(app.state.location.pathname).toBe("/c/sunday-table/help");
    expect(sheet()).toBeNull();
  });

  it("mark Home and Profile on their own pages, and More when Profile is in the sheet", async () => {
    mockCommunity();
    const app = await visitAreas(communityAreas, "/c/sunday-table/home");
    const marked = (selector: string) => texts(selector + '[data-status="active"]');
    expect(marked('nav[aria-label="Community"] a')).toEqual(["Home"]);
    expect(button("More")?.getAttribute("data-status")).toBeNull();
    await interact(() => app.history.push("/c/sunday-table/profile/view"));
    expect(marked('nav[aria-label="Community"] a')).toEqual(["Profile"]);
    expect(button("More")?.getAttribute("data-status")).toBe("active");
    await interact(() => app.history.push("/c/sunday-table/profile"));
    expect(marked('nav[aria-label="Community"] a')).toEqual([]);
    expect(button("More")?.getAttribute("data-status")).toBeNull();
    await interact(() => app.history.push("/c/sunday-table/meetups"));
    expect(button("More")?.getAttribute("data-status")).toBeNull();
  });

  it("show the unread count on the Chat tab in both bars and describe it", async () => {
    mockCommunity(() => Response.json({ announcements: 2, community: 3 }));
    await visitAreas(communityAreas, "/c/sunday-table/home");
    for (const selector of ['nav[aria-label="Community"]', 'nav[aria-label="Community mobile"]']) {
      const chat = container.querySelector(selector + ' a[href="/c/sunday-table/chat"]');
      expect(chat?.querySelector(".unread-count")?.textContent).toBe("5");
      expect(document.getElementById(chat?.getAttribute("aria-describedby") ?? "")?.textContent).toBe("5 unread in Chat");
    }
    expect(container.querySelectorAll(".unread-count")).toHaveLength(2);
  });

  it("describe nothing when nothing is unread", async () => {
    mockCommunity();
    await visitAreas(communityAreas, "/c/sunday-table/home");
    expect(container.querySelector('nav a[href="/c/sunday-table/chat"]')?.hasAttribute("aria-describedby")).toBe(false);
    expect(Array.from(container.querySelectorAll(".sr-only")).some((item) => item.textContent?.includes("unread in"))).toBe(false);
  });
});

describe("the work an area starts", () => {
  const unreadRequests = (fetcher: ReturnType<typeof mockCommunity>) => fetcher.mock.calls.filter(([path]) => /\/chat\/unread$|\/direct-messages\//.test(path));

  it("makes no Chat request and opens no Chat stream with Chat off", async () => {
    const fetcher = mockCommunity();
    await visitAreas(without("chat"), "/c/sunday-table/home");
    expect(unreadRequests(fetcher)).toEqual([]);
    expect(streams).toEqual(["/api/communities/" + first.id + "/events"]);
  });

  it("asks for the Chat unread count and the direct-message inbox, and opens the arrival stream, with Chat on", async () => {
    const fetcher = mockCommunity();
    await visitAreas(communityAreas, "/c/sunday-table/home");
    expect(unreadRequests(fetcher).map(([path]) => path)).toEqual([
      "/api/communities/" + first.id + "/chat/unread",
      "/api/communities/" + first.id + "/direct-messages/summary",
    ]);
    expect(streams).toEqual(["/api/communities/" + first.id + "/chat-arrivals", "/api/communities/" + first.id + "/events"]);
  });
});

describe("Home", () => {
  const meetupsEntry = { id: "meetups", data: priorities([]) };
  const chatEntry = { id: "chat", data: { ...noUnread, community: 1 } };
  const homeRequests = (fetcher: ReturnType<typeof mockCommunity>) => fetcher.mock.calls.filter(([path]) => path.endsWith("/home"));
  const present = (selector: string) => container.querySelector(selector) !== null;
  const cards = {
    meetups: ["#community-home-next"],
    chat: ["#community-home-unread"],
  };

  function mockHome(entries: unknown[]) {
    return mockCommunity(undefined, (path) => path.endsWith("/home") ? Response.json({ areas: entries, recentActivity: [] }) : Response.json({}));
  }

  it("draws every card with every area on", async () => {
    const fetcher = mockHome([meetupsEntry, chatEntry]);
    await visitAreas(communityAreas, "/c/sunday-table/home");
    expect([...cards.meetups, ...cards.chat].every(present)).toBe(true);
    expect(container.textContent).not.toContain("Go to Discussions");
    expect(container.textContent).toContain("Invite someone");
    expect(homeRequests(fetcher)).toHaveLength(1);
  });

  it("leaves out the Meetups cards, and still draws the others, with Meetups off", async () => {
    const fetcher = mockHome([chatEntry]);
    await visitAreas(without("meetups"), "/c/sunday-table/home");
    expect(cards.meetups.some(present)).toBe(false);
    expect(present(".community-home-updates")).toBe(false);
    expect(cards.chat.every(present)).toBe(true);
    expect(container.textContent).not.toContain("Go to Discussions");
    expect(homeRequests(fetcher)).toHaveLength(1);
  });

  it("leaves out the Chat card, and still draws the others, with Chat off", async () => {
    const fetcher = mockHome([meetupsEntry]);
    await visitAreas(without("chat"), "/c/sunday-table/home");
    expect(present(cards.chat[0] ?? "")).toBe(false);
    expect(cards.meetups.every(present)).toBe(true);
    expect(container.textContent).not.toContain("Go to Discussions");
    expect(homeRequests(fetcher)).toHaveLength(1);
  });

  it("leaves out Go to Discussions, and keeps the other cards and Invite someone, with Discussions off", async () => {
    mockHome([meetupsEntry, chatEntry]);
    await visitAreas(without("discussions"), "/c/sunday-table/home");
    expect(container.textContent).not.toContain("Go to Discussions");
    expect(container.textContent).toContain("Invite someone");
    expect([...cards.meetups, ...cards.chat].every(present)).toBe(true);
  });

  it("links to About and omits Invite someone for members", async () => {
    mockHome([meetupsEntry, chatEntry]);
    await visitAreas(without("discussions"), "/c/sunday-table/home", member);
    expect(container.querySelector("a.home-about")?.getAttribute("href")).toBe("/c/sunday-table/about");
    expect(container.textContent).not.toContain(first.purpose);
    expect(container.textContent).not.toContain(first.guidelines);
    expect(container.textContent).not.toContain("Invite someone");
  });

  it("requests Home data and omits feature sections when their areas are off", async () => {
    const fetcher = mockHome([]);
    await visitAreas(without("meetups", "chat"), "/c/sunday-table/home");
    expect(homeRequests(fetcher)).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent).toBe("Home");
    expect([...cards.meetups, ...cards.chat].some(present)).toBe(false);
    expect(container.textContent).not.toContain("Go to Discussions");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("answers an unreadable response with every data card's error, and no card without data", async () => {
    mockCommunity(undefined, (path) => path.endsWith("/home") ? new Response("not json", { status: 200 }) : Response.json({}));
    await visitAreas(communityAreas, "/c/sunday-table/home");
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(3);
    expect(container.textContent).toContain("We couldn’t load quick invites.");
    expect(container.textContent).not.toContain("Go to Discussions");
  });
});
