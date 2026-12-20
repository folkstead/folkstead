import { describe, expect, it, vi } from "vitest";
import { container, visit, interact, element, write, submit, button, first, type Handler, mockApi, sharedTopic } from "../../journey-harness";

it("presents the topic list as Discussions with community context and clear browse and post actions", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    return Response.json({ items: [{
      id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Choosing a garden day", body: "How about Saturday?",
      authorDisplayName: "Another member", mentions: [], mentionsYou: false, photo: null, createdAt: "2026-12-12T00:00:00Z", replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z",
    }], nextCursor: null, photosEnabled: false });
  });
  await visit("/c/sunday-table/conversations");
  expect(container.querySelector("h1")?.textContent).toBe("Discussions");
  expect(container.querySelector(".eyebrow")?.textContent).toBe("Sunday Table");
  expect(container.textContent).toContain("Ask a question, share an idea, or decide something together.");
  expect(container.textContent).not.toContain("Share food.");
  expect(Array.from(container.querySelectorAll("main h2"), (heading) => heading.textContent)).toEqual(["Recent Discussions", "Start a Discussion"]);
  expect(container.querySelector("article h3")?.textContent).toBe("Choosing a garden day");
  expect(container.querySelector("article h3 a")?.getAttribute("href")).toBe("/c/sunday-table/conversations/cf4da075-af79-4923-8ec8-8e91b53ea70b");
  const links = (name: string) => Array.from(container.querySelectorAll("a")).filter((link) => link.textContent === name);
  expect(links("Start a discussion")).toHaveLength(1);
  expect(links("Browse discussions")).toHaveLength(1);
  expect(links("Start a discussion")[0]?.closest(".page-header-actions")).not.toBeNull();
  expect(container.querySelector(".tray")).toBeNull();
  expect(container.querySelector<HTMLTimeElement>(".discussion-row time")?.dateTime).toBe("2026-12-12T00:00:00Z");
  expect(container.querySelector(".discussion-form-heading")?.contains(links("Browse discussions")[0] ?? null)).toBe(true);
  expect(container.textContent).not.toContain("Welcome, North at the table.");
});

it("links the empty state to the desktop form before the first discussion", async () => {
  mockApi((path) => path === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ items: [], nextCursor: null, photosEnabled: false }));
  await visit("/c/sunday-table/conversations");
  const links = (name: string) => Array.from(container.querySelectorAll("a")).filter((link) => link.textContent === name);
  expect(links("Start a discussion")).toHaveLength(1);
  expect(links("Start a discussion")[0]?.closest(".empty")).not.toBeNull();
  expect(links("Start a discussion")[0]?.getAttribute("href")).toBe("#start-discussion");
  expect(links("Browse discussions")).toHaveLength(0);
  expect(container.querySelector(".empty h2")?.textContent).toBe("No discussions yet");
});

const topicRow = {
  id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Choosing a garden day", body: "How about Saturday?",
  authorDisplayName: "Another member", mentions: [], mentionsYou: false, photo: null, createdAt: "2026-12-12T00:00:00Z", replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z",
};

it("confirms a posted discussion in the toast and moves focus to the list heading", async () => {
  const posts: Array<RequestInit | undefined> = [];
  let items: typeof topicRow[] = [];
  mockApi((path, options) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (options?.method === "POST") {
      posts.push(options);
      items = [topicRow];
      return Response.json(topicRow, { status: 201 });
    }
    return Response.json({ items, nextCursor: null, photosEnabled: false });
  });
  await visit("/c/sunday-table/conversations");
  await interact(() => { write("[name=title]", topicRow.title); write("[name=body]", topicRow.body); });
  await interact(submit);
  expect(posts).toHaveLength(1);
  expect(element(".toast", HTMLElement).textContent).toBe("Discussion posted.");
  expect(container.querySelector("article h3")?.textContent).toBe(topicRow.title);
  expect(document.activeElement).toBe(element("#recent-discussions", HTMLElement));
});

it("shows a form error under the form and a load-more error under the list", async () => {
  mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path.includes("?cursor=")) return new Response(null, { status: 500 });
    return Response.json({ items: [topicRow], nextCursor: topicRow.id, photosEnabled: false });
  });
  await visit("/c/sunday-table/conversations");
  await interact(submit);
  const formPanel = element("#start-discussion", HTMLElement).closest(".panel");
  expect(Array.from(formPanel?.querySelectorAll('[role="alert"]') ?? [], (alert) => alert.textContent)).toContain("Complete the highlighted fields.");
  expect(element("#recent-discussions", HTMLElement).closest(".panel")?.querySelector('[role="alert"]')).toBeNull();
  await interact(() => button("Load more discussions")?.click());
  const list = element("#recent-discussions", HTMLElement).closest(".panel");
  expect(list?.querySelector('[role="alert"]')).not.toBeNull();
  expect(list?.contains(button("Load more discussions") ?? null)).toBe(true);
});

it("refreshes teammates' conversations, resets loaded pages, and preserves the draft", async () => {
  const path = "/api/communities/" + first.id + "/threads";
  const list = {
    authorDisplayName: "Another member", mentions: [], mentionsYou: false, photo: null, body: "Hello from the table.", createdAt: "2026-12-12T00:00:00Z", replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z",
  };
  const original = { ...list, id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Original topic" };
  const older = { ...list, id: "67c23dde-cf67-4470-80de-1365f81917c2", title: "Earlier topic" };
  const fresh = { ...list, id: "5aab443a-48f3-4e50-adf5-f6dfce9c1000", title: "Updated topic" };
  let latest = original;
  const inFlight = Promise.withResolvers<Response>();
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === path + "?cursor=" + original.id) return Response.json({ items: [older], nextCursor: older.id, photosEnabled: false });
    if (url === path + "?cursor=" + older.id) return inFlight.promise;
    if (url === path + "?cursor=" + fresh.id) return Response.json({ items: [original, older], nextCursor: null, photosEnabled: false });
    return Response.json({ items: [latest], nextCursor: latest.id, photosEnabled: false });
  });
  const app = await visit("/c/sunday-table/conversations");
  await interact(() => button("Load more discussions")?.click());
  expect(container.textContent).toContain(older.title);
  await interact(() => write("[name=title]", "Preserved draft"));
  await interact(() => button("Load more discussions")?.click());
  latest = fresh;
  await interact(() => { void app.invalidate(); });
  expect(container.textContent).toContain(fresh.title);
  expect(container.textContent).not.toContain(older.title);
  expect(container.textContent).toContain("Showing the latest discussions");
  expect(element("[name=title]", HTMLInputElement).value).toBe("Preserved draft");
  await interact(() => inFlight.resolve(Response.json({ items: [older], nextCursor: null, photosEnabled: false })));
  expect(container.textContent).not.toContain(older.title);
  await interact(() => button("Load more discussions")?.click());
  expect(Array.from(container.querySelectorAll("article h3"), (item) => item.textContent)).toEqual([fresh.title, original.title, older.title]);
});

describe("discussion activity", () => {
  const listPath = "/api/communities/" + first.id + "/threads";
  const base = { authorDisplayName: "Another member", mentions: [], mentionsYou: false, photo: null, body: "Hello from the table.", createdAt: "2026-12-12T00:00:00Z" };
  const alpha = { ...base, id: "cf4da075-af79-4923-8ec8-8e91b53ea70b", title: "Alpha topic", replyCount: 0, lastActivityAt: "2026-12-12T00:00:00Z" };
  const beta = { ...base, id: "67c23dde-cf67-4470-80de-1365f81917c2", title: "Beta topic", replyCount: 0, lastActivityAt: "2026-12-11T00:00:00Z" };
  const repliedBeta = { ...beta, replyCount: 1, lastActivityAt: "2026-12-13T00:00:00Z" };
  const busyBeta = { ...beta, replyCount: 3, lastActivityAt: "2026-12-13T00:00:00Z" };
  const titles = () => Array.from(container.querySelectorAll("article h3"), (item) => item.textContent);
  const status = () => Array.from(container.querySelectorAll('[role="status"]'), (item) => item.textContent).join("|");

  function serve(pages: () => Response | Promise<Response>) {
    return mockApi((url) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      return pages();
    });
  }

  it("describes replies and recent activity on each row", async () => {
    serve(() => Response.json({ items: [busyBeta, repliedBeta, alpha], nextCursor: null, photosEnabled: false }));
    await visit("/c/sunday-table/conversations");
    const metas = Array.from(container.querySelectorAll("article .meta"), (item) => item.textContent ?? "");
    expect(metas[0]).toMatch(/^Another member · 3 replies · Last reply /);
    expect(metas[1]).toMatch(/^Another member · 1 reply · Last reply /);
    expect(metas[2]).toMatch(/^Another member · No replies yet · Started /);
    expect(container.querySelector("article time")?.getAttribute("dateTime")).toBe(busyBeta.lastActivityAt);
    expect(container.querySelector("article h3")?.nextElementSibling?.classList.contains("meta")).toBe(true);
    expect(container.querySelector(".discussion-list .hint")?.textContent).toBe("Latest activity first.");
  });

  it("re-sorts on Refresh, keeps the draft and the focus on the button, and announces the change", async () => {
    let items = [alpha, beta];
    const fetcher = serve(() => Response.json({ items, nextCursor: null, photosEnabled: false }));
    await visit("/c/sunday-table/conversations");
    expect(titles()).toEqual(["Alpha topic", "Beta topic"]);
    await interact(() => write("[name=title]", "Draft in progress"));
    const refresh = button("Refresh");
    refresh?.focus();
    items = [repliedBeta, alpha];
    await interact(() => refresh?.click());
    expect(titles()).toEqual(["Beta topic", "Alpha topic"]);
    expect(element("[name=title]", HTMLInputElement).value).toBe("Draft in progress");
    expect(document.activeElement).toBe(button("Refresh"));
    expect(button("Refresh")?.hasAttribute("disabled")).toBe(false);
    expect(status()).toContain("Discussions updated.");
    await interact(() => button("Refresh")?.click());
    expect(status()).toContain("No new activity.");
    expect(fetcher.mock.calls.filter(([url]) => url === listPath)).toHaveLength(3);
  });

  it("blocks repeat refreshes without disabling the focused controls", async () => {
    const pending = Promise.withResolvers<Response>();
    let calls = 0;
    serve(() => (++calls === 1 ? Response.json({ items: [alpha], nextCursor: alpha.id, photosEnabled: false }) : pending.promise));
    await visit("/c/sunday-table/conversations");
    const refresh = button("Refresh");
    refresh?.focus();
    await interact(() => refresh?.click());
    expect(refresh?.getAttribute("aria-busy")).toBe("true");
    expect(refresh?.getAttribute("aria-disabled")).toBe("true");
    expect(refresh?.hasAttribute("disabled")).toBe(false);
    expect(button("Load more discussions")?.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(refresh);
    await interact(() => refresh?.click());
    await interact(() => button("Load more discussions")?.click());
    expect(calls).toBe(2);
    await interact(() => pending.resolve(Response.json({ items: [alpha], nextCursor: alpha.id, photosEnabled: false })));
    expect(button("Refresh")?.hasAttribute("aria-busy")).toBe(false);
    expect(button("Load more discussions")?.getAttribute("aria-disabled")).toBe("false");
  });

  it("keeps a focused topic link on its topic when the list reorders", async () => {
    let items = [alpha, beta];
    serve(() => Response.json({ items, nextCursor: null, photosEnabled: false }));
    await visit("/c/sunday-table/conversations");
    const link = Array.from(container.querySelectorAll("article h3 a")).find((item) => item.textContent === "Beta topic");
    if (!(link instanceof HTMLElement)) throw new Error("Missing topic link");
    link.focus();
    items = [repliedBeta, alpha];
    await interact(() => button("Refresh")?.click());
    expect(titles()).toEqual(["Beta topic", "Alpha topic"]);
    expect(document.activeElement?.textContent).toBe("Beta topic");
    expect(document.activeElement?.tagName).toBe("A");
  });

  it("moves focus to the list heading when the focused topic leaves the list", async () => {
    let items = [alpha, beta];
    serve(() => Response.json({ items, nextCursor: null, photosEnabled: false }));
    await visit("/c/sunday-table/conversations");
    const link = Array.from(container.querySelectorAll("article h3 a")).find((item) => item.textContent === "Beta topic");
    if (!(link instanceof HTMLElement)) throw new Error("Missing topic link");
    link.focus();
    items = [alpha];
    await interact(() => button("Refresh")?.click());
    expect(document.activeElement).toBe(element("#recent-discussions", HTMLElement));
  });

  it("moves focus to the form when the refreshed list becomes empty", async () => {
    let items = [alpha];
    serve(() => Response.json({ items, nextCursor: null, photosEnabled: false }));
    await visit("/c/sunday-table/conversations");
    element("article h3 a", HTMLElement).focus();
    items = [];
    await interact(() => button("Refresh")?.click());
    expect(document.activeElement).toBe(element("#start-discussion", HTMLElement));
  });

  it("refreshes when the window regains focus, keeping older pages when nothing changed", async () => {
    let items = [alpha];
    mockApi((url) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      if (url === listPath + "?cursor=" + alpha.id) return Response.json({ items: [beta], nextCursor: null, photosEnabled: false });
      return Response.json({ items, nextCursor: alpha.id, photosEnabled: false });
    });
    await visit("/c/sunday-table/conversations");
    await interact(() => button("Load more discussions")?.click());
    expect(titles()).toEqual(["Alpha topic", "Beta topic"]);
    await interact(() => { window.dispatchEvent(new Event("focus")); });
    expect(titles()).toEqual(["Alpha topic", "Beta topic"]);
    expect(status()).not.toContain("No new activity.");
    expect(container.textContent).not.toContain("Showing the latest discussions");
    items = [{ ...alpha, replyCount: 1, lastActivityAt: "2026-12-14T00:00:00Z" }];
    await interact(() => { window.dispatchEvent(new Event("focus")); });
    expect(titles()).toEqual(["Alpha topic"]);
    expect(element(".discussion-list .hint[role=status]", HTMLElement).textContent).toBe("Showing the latest discussions. Load older discussions again.");
    expect(status()).toContain("Discussions updated.");
  });

  it("shows an inline error and keeps the list when a refresh fails", async () => {
    let fail = false;
    serve(() => fail ? new Response(null, { status: 500 }) : Response.json({ items: [alpha], nextCursor: null, photosEnabled: false }));
    await visit("/c/sunday-table/conversations");
    fail = true;
    await interact(() => button("Refresh")?.click());
    expect(element(".discussion-list [role=alert]", HTMLElement).textContent).toBe("We couldn’t refresh discussions. Try again.");
    expect(titles()).toEqual(["Alpha topic"]);
  });

  it("revalidates the route when a refresh is denied", async () => {
    let denied = false;
    const fetcher = serve(() => {
      if (denied) {
        denied = false;
        return new Response(null, { status: 404 });
      }
      return Response.json({ items: [alpha], nextCursor: null, photosEnabled: false });
    });
    await visit("/c/sunday-table/conversations");
    denied = true;
    await interact(() => button("Refresh")?.click());
    expect(fetcher.mock.calls.filter(([url]) => url === listPath).length).toBeGreaterThanOrEqual(3);
    expect(titles()).toEqual(["Alpha topic"]);
  });
});

it("confirms a reply in the toast and returns focus to the reply field", async () => {
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id;
  let replies: Array<{ id: string; body: string; authorDisplayName: string; mentions: unknown[]; mentionsYou: boolean; photo: null; createdAt: string }> = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base) return Response.json(sharedTopic);
    if (url === base + "/replies" && options?.method === "POST") {
      replies = [{ id: "b5916d35-6b75-42d8-8ce1-4093199c12d9", body: "Thanks", authorDisplayName: "North", mentions: [], mentionsYou: false, photo: null, createdAt: sharedTopic.createdAt }];
      return Response.json(replies[0], { status: 201 });
    }
    return Response.json({ items: replies, nextCursor: null, photosEnabled: false });
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => write("[name=body]", "Thanks"));
  await interact(submit);
  expect(element(".toast", HTMLElement).textContent).toBe("Reply posted.");
  expect(container.textContent).toContain("Thanks");
  expect(document.activeElement).toBe(element("[name=body]", HTMLTextAreaElement));
  expect(container.querySelector(".reply-list")).not.toBeNull();
});

const outcomeReplies = Array.from({ length: 4 }, (_, index) => ({
  id: "00000000-0000-4000-8000-00000000000" + (index + 1), body: "Reply number " + (index + 1),
  authorDisplayName: index === 3 ? "Guest" : "Neighbor " + (index + 1), mentions: [], mentionsYou: false, photo: null, createdAt: sharedTopic.createdAt,
}));

function mockOutcomeThread(options: { canSetOutcome: boolean; outcome?: typeof outcomeReplies[number]; put?: Handler; replies?: Handler }) {
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id;
  const detail = { ...sharedTopic, canSetOutcome: options.canSetOutcome, outcome: options.outcome ?? null };
  const fetcher = mockApi((url, init) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base) return Response.json(detail);
    if (url === base + "/outcome") return options.put?.(url, init) ?? new Response(null, { status: 500 });
    if (options.replies && url.startsWith(base + "/replies?cursor=")) return options.replies(url, init);
    return Response.json({ items: outcomeReplies.slice(0, 2), nextCursor: outcomeReplies[1]?.id, photosEnabled: false });
  });
  return { base, fetcher };
}

it("shows the outcome to a member without controls", async () => {
  const target = outcomeReplies[1];
  if (!target) throw new Error("Missing fixture");
  mockOutcomeThread({ canSetOutcome: false, outcome: target });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  const section = element("section[aria-labelledby=outcome-heading]", HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Outcome");
  expect(section.textContent).toContain(target.authorDisplayName);
  expect(section.textContent).toContain(target.body);
  expect(button("View in replies")).toBeDefined();
  expect(button("Clear outcome")).toBeUndefined();
  expect(button("Mark as outcome")).toBeUndefined();
  expect(button("Make this the outcome")).toBeUndefined();
  expect(element("#reply-" + target.id + " .chip", HTMLElement).textContent).toBe("Outcome");
  expect(container.querySelector("[name=body]")).not.toBeNull();
});

it("lets the topic author mark, replace, and clear the outcome", async () => {
  const [one, two] = outcomeReplies;
  if (!one || !two) throw new Error("Missing fixture");
  let current: typeof one | null = null;
  const bodies: unknown[] = [];
  mockOutcomeThread({
    canSetOutcome: true,
    put: (_url, init) => {
      const parsed: unknown = JSON.parse(typeof init?.body === "string" ? init.body : "null");
      bodies.push(parsed);
      const replyId = typeof parsed === "object" && parsed !== null && "replyId" in parsed ? parsed.replyId : null;
      current = replyId === one.id ? one : replyId === two.id ? two : null;
      return Response.json({ ...sharedTopic, canSetOutcome: true, outcome: current });
    },
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  expect(container.querySelector("section[aria-labelledby=outcome-heading]")).toBeNull();
  const mark = Array.from(container.querySelectorAll("button")).filter((candidate) => candidate.textContent === "Mark as outcome");
  expect(mark).toHaveLength(2);
  await interact(() => mark[0]?.click());
  expect(bodies).toEqual([{ replyId: one.id }]);
  expect(element(".toast", HTMLElement).textContent).toBe("Outcome marked.");
  expect(document.activeElement).toBe(element("#reply-" + one.id, HTMLElement));
  expect(element("section[aria-labelledby=outcome-heading]", HTMLElement).textContent).toContain(one.authorDisplayName);
  await interact(() => button("Make this the outcome")?.click());
  expect(bodies[1]).toEqual({ replyId: two.id });
  expect(element(".toast", HTMLElement).textContent).toBe("Outcome replaced.");
  expect(document.activeElement).toBe(element("#reply-" + two.id, HTMLElement));
  await interact(() => button("Clear outcome")?.click());
  expect(bodies[2]).toEqual({ replyId: null });
  expect(element(".toast", HTMLElement).textContent).toBe("Outcome cleared.");
  expect(container.querySelector("section[aria-labelledby=outcome-heading]")).toBeNull();
  expect(document.activeElement).toBe(element("#replies-heading", HTMLElement));
});

it("keeps the label and shows an inline error when saving the outcome fails", async () => {
  mockOutcomeThread({ canSetOutcome: true, put: () => new Response(null, { status: 500 }) });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => button("Mark as outcome")?.click());
  expect(element("li [role=alert]", HTMLElement).textContent).toBe("We couldn’t save the outcome. Try again.");
  expect(Array.from(container.querySelectorAll("button")).filter((candidate) => candidate.textContent === "Mark as outcome")).toHaveLength(2);
  expect(container.querySelector("section[aria-labelledby=outcome-heading]")).toBeNull();
});

it("loads older replies to reach the outcome reply and focuses it", async () => {
  const [one, two, three, four] = outcomeReplies;
  if (!one || !two || !three || !four) throw new Error("Missing fixture");
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const base = "/api/communities/" + first.id + "/threads/" + sharedTopic.id + "/replies";
  mockOutcomeThread({
    canSetOutcome: false, outcome: four,
    replies: (url) => url === base + "?cursor=" + two.id
      ? Response.json({ items: [three], nextCursor: three.id, photosEnabled: false })
      : Response.json({ items: [four], nextCursor: null, photosEnabled: false }),
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  expect(container.querySelector("#reply-" + four.id)).toBeNull();
  await interact(() => button("View in replies")?.click());
  expect(Array.from(container.querySelectorAll(".reply-list > li"), (item) => item.id)).toEqual([one, two, three, four].map((item) => "reply-" + item.id));
  expect(document.activeElement).toBe(element("#reply-" + four.id, HTMLElement));
  expect(element("#reply-" + four.id, HTMLElement).hasAttribute("data-highlighted")).toBe(true);
  expect(scroll).toHaveBeenCalledWith({ block: "center" });
  expect(button("Load more replies")).toBeUndefined();
});

it("jumps to an outcome reply that is already loaded without fetching", async () => {
  const target = outcomeReplies[1];
  if (!target) throw new Error("Missing fixture");
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const fetcher = mockOutcomeThread({
    canSetOutcome: false, outcome: target,
    replies: () => { throw new Error("Unexpected page fetch"); },
  }).fetcher;
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  const calls = fetcher.mock.calls.length;
  await interact(() => button("View in replies")?.click());
  expect(fetcher.mock.calls).toHaveLength(calls);
  expect(document.activeElement).toBe(element("#reply-" + target.id, HTMLElement));
  expect(element("#reply-" + target.id, HTMLElement).hasAttribute("data-highlighted")).toBe(true);
  expect(scroll).toHaveBeenCalledWith({ block: "center" });
});

it("blocks loading more replies while jumping and jumping while loading more", async () => {
  const [, two, , four] = outcomeReplies;
  if (!two || !four) throw new Error("Missing fixture");
  Element.prototype.scrollIntoView = vi.fn();
  const pending = Promise.withResolvers<Response>();
  mockOutcomeThread({ canSetOutcome: false, outcome: four, replies: () => pending.promise });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => button("View in replies")?.click());
  expect(button("Load more replies")?.disabled).toBe(true);
  expect(button("View in replies")?.disabled).toBe(true);
  expect(element("section.form-stack", HTMLElement).getAttribute("aria-busy")).toBe("true");
  await interact(() => pending.resolve(Response.json({ items: [four], nextCursor: null, photosEnabled: false })));
  expect(button("View in replies")?.disabled).toBe(false);
});

it("clears a stale jump error after the outcome changes", async () => {
  const [one, , , four] = outcomeReplies;
  if (!one || !four) throw new Error("Missing fixture");
  mockOutcomeThread({
    canSetOutcome: true, outcome: four,
    replies: () => new Response(null, { status: 500 }),
    put: () => Response.json({ ...sharedTopic, canSetOutcome: true, outcome: one }),
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => button("View in replies")?.click());
  expect(container.textContent).toContain("We couldn’t load that reply. Try again.");
  await interact(() => button("Make this the outcome")?.click());
  expect(container.textContent).not.toContain("We couldn’t load that reply. Try again.");
});

it("reports a failed jump inline and lets the member retry", async () => {
  const four = outcomeReplies[3];
  if (!four) throw new Error("Missing fixture");
  Element.prototype.scrollIntoView = vi.fn();
  let fail = true;
  mockOutcomeThread({
    canSetOutcome: false, outcome: four,
    replies: () => fail ? new Response(null, { status: 500 }) : Response.json({ items: [four], nextCursor: null, photosEnabled: false }),
  });
  await visit("/c/sunday-table/conversations/" + sharedTopic.id);
  await interact(() => button("View in replies")?.click());
  expect(element("section[aria-labelledby=outcome-heading] [role=alert]", HTMLElement).textContent).toBe("We couldn’t load that reply. Try again.");
  fail = false;
  await interact(() => button("View in replies")?.click());
  expect(container.querySelector("section[aria-labelledby=outcome-heading] [role=alert]")).toBeNull();
  expect(document.activeElement).toBe(element("#reply-" + four.id, HTMLElement));
});
