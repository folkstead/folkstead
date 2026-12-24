import { act } from "react";
import { expect, it, vi } from "vitest";
import { currentTimeZoneName } from "@folkstead/contracts/community";
import { container, visit, interact, element, write, submit, button, first, second, mockApi } from "../journey-harness";

async function fillDetailsAndChooseTheme() {
  await interact(() => {
    write("[name=name]", first.name);
    write("[name=purpose]", first.purpose);
    write("[name=displayName]", first.membership.displayName);
  });
  await interact(() => button("Continue")?.click());
  expect(document.activeElement?.textContent).toBe("Make it feel like your place.");
  const clay = element('input[value="clay"]', HTMLInputElement);
  clay.focus();
  await interact(() => clay.click());
  expect(clay.checked).toBe(true);
}

async function fillGuidelines() {
  await interact(() => button("Continue")?.click());
  await interact(() => write("[name=guidelines]", first.guidelines));
}

async function fillCreation() {
  await fillDetailsAndChooseTheme();
  await fillGuidelines();
}

it("offers the guided create flow from an empty communities list", async () => {
  mockApi(() => Response.json([]));
  await visit("/communities");
  expect(container.querySelector("h1")?.textContent).toBe("Your Communities");
  expect(container.querySelector('a[href="/communities/new"]')?.textContent ?? "").toMatch(/create a community/i);
});

const overviewPath = "/api/me/communities/overview";
const dashboardPath = "/api/me/communities/dashboard";
const listPath = "/api/me/communities";
const emptyWeek = { hasCommunities: true, upcoming: [], needsReply: [], unreadAnnouncements: [], unreadCommunityChat: [] };
const sameName = { ...second, membership: { ...second.membership, displayName: first.membership.displayName } };
const weekMeetup = (n: number, startAt: string) => ({
  id: "5f0f2bd5-8f0e-4a41-9d7c-6c1b7d2c3a1" + n, title: "Garden swap " + n, startAt, communityId: first.id, communityName: first.name,
  communitySlug: first.slug, communityTheme: "clay", communityHasLogo: false,
});
const failed = () => new Response(null, { status: 500 });

/** Serves the page's four reads. `overview` and `week` can fail, and a spec can change `answers` between reads. */
function servePage(answers: { list?: unknown; overview?: unknown; week?: unknown; setupOpen?: boolean }) {
  const fetcher = vi.fn((path: string) => {
    const answer = path === "/api/session" ? { id: "north", email: "north@example.test" }
      : path === listPath ? answers.list ?? [first, sameName]
        : path === overviewPath ? answers.overview
          : path === dashboardPath ? answers.week
            : path === "/api/account/setup" ? { complete: !answers.setupOpen, steps: [] } : undefined;
    return Promise.resolve(answer === undefined ? failed() : Response.json(answer));
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

const communityRows = () => Array.from(container.querySelectorAll<HTMLAnchorElement>(".community-rows a"));
const rowLines = () => communityRows().map((row) => Array.from(row.querySelectorAll(".meta"), ({ textContent }) => textContent));
const sentence = () => container.querySelector(".week-summary")?.textContent?.replaceAll("\u00a0", " ");
const refocus = async () => {
  await interact(() => window.dispatchEvent(new Event("focus")));
  await act(() => Promise.resolve());
};

it("shows what waits in each community, or else its purpose, and one link a row", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 12, 9, 0));
  try {
    const local = (...args: [number, number, number, number, number]) => new Date(...args).toISOString();
    servePage({
      overview: [
        { communityId: first.id, unread: 120, needsReply: 1, nextStartAt: local(2026, 11, 15, 7, 0) },
        { communityId: second.id, unread: 0, needsReply: 0, nextStartAt: null },
      ],
      week: {
        ...emptyWeek, needsReply: [weekMeetup(1, local(2026, 11, 13, 10, 0))], needsReplyTotal: 1, unreadCommunityChat: [
          { communityId: first.id, communityName: first.name, communitySlug: first.slug, communityTheme: "clay", communityHasLogo: false },
        ],
        upcoming: [{
          ...weekMeetup(2, local(2026, 11, 15, 7, 0)), viewerIsOrganizer: true, ownAnswer: null,
          reply: { claim: "a".repeat(64), mode: "in-person", proposalRevision: 1, replyVersion: 0, canRsvp: true, namesOn: true },
        }, weekMeetup(3, local(2026, 11, 16, 7, 0))], upcomingTotal: 2,
      },
    });
    await visit("/communities");
    expect(Array.from(container.querySelectorAll("h1"), ({ textContent }) => textContent)).toEqual(["Your Communities"]);
    expect(container.querySelector("h1")?.hasAttribute("data-behind-headline")).toBe(false);
    expect(container.querySelector(".intro .reading-text")?.textContent).toBe("Choose a community to open.");
    expect(sentence()).toBe("1 proposal needs your reply \u00b7 2 meetups coming up \u00b7 unread in 1 community");
    expect(Array.from(container.querySelectorAll(".your-week li .item-title"), ({ textContent }) => textContent)).toEqual(["Garden swap 1", "Garden swap 2"]);
    expect(Array.from(container.querySelectorAll(".your-week li a .chip"), ({ textContent }) => textContent)).toEqual(["Reply", "Organizing"]);
    expect(Array.from(container.querySelectorAll("main a"), (link) => link.getAttribute("href")).filter((href) => href === "/communities/dashboard")).toHaveLength(1);
    expect(communityRows().map((row) => [row.getAttribute("href"), row.getAttribute("aria-label")])).toEqual([
      ["/c/sunday-table/home", "Open Sunday Table, 120 unread"], ["/c/morning-grove/home", null],
    ]);
    expect(communityRows().map((row) => row.querySelector(".item-title")?.textContent)).toEqual(["Open Sunday Table", "Open Morning Grove"]);
    expect(rowLines()).toEqual([["1 proposal needs your reply \u00b7 Next: Tuesday, 7:00 AM"], ["Share food."]]);
    expect(communityRows().map((row) => row.querySelector(".unread-count")?.textContent ?? null)).toEqual(["99+", null]);
    expect(communityRows().map((row) => row.getAttribute("aria-describedby")?.split(" ").map((id) => document.getElementById(id)?.textContent))).toEqual(rowLines());
    expect(container.querySelector("main .community-rows + a")?.getAttribute("href")).toBe("/communities/new");
    expect(container.querySelector(".page-header-actions")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("says the member's name on every row when their names differ, and on none when they match", async () => {
  const answers = { list: [first, second], overview: [], week: emptyWeek };
  servePage(answers);
  await visit("/communities");
  expect(rowLines().map((lines) => lines.at(-1))).toEqual(["Your name here is North at the table.", "Your name here is North in the grove."]);
  answers.list = [first, sameName];
  await refocus();
  expect(container.textContent).not.toContain("Your name here");
  expect(communityRows()).toHaveLength(2);
});

it("never says the member is caught up when the week failed, and keeps the counts it knows", async () => {
  const quiet = { communityId: first.id, unread: 0, needsReply: 0, nextStartAt: "2040-01-15T10:00:00.000Z" };
  const answers: Parameters<typeof servePage>[0] = { overview: [quiet] };
  servePage(answers);
  await visit("/communities");
  expect(rowLines()[0]?.[0]).toContain("Next: ");
  expect(container.querySelector(".your-week [role=alert]")).not.toBeNull();
  expect(sentence()).toBeUndefined();
  answers.overview = [{ ...quiet, unread: 3, needsReply: 2 }];
  await refocus();
  expect(sentence()).toBe("2 proposals need your reply \u00b7 unread in 1 community");
  answers.week = emptyWeek;
  await refocus();
  expect(sentence()).toBe("You\u2019re all caught up.");
});

it("shows purposes and working links when the overview and the week fail, and tries again", async () => {
  const answers: Parameters<typeof servePage>[0] = { setupOpen: true };
  servePage(answers);
  await visit("/communities");
  expect(sentence()).toBeUndefined();
  expect(rowLines()).toEqual([["Share food."], ["Share food."]]);
  expect(communityRows().map((row) => row.getAttribute("href"))).toEqual(["/c/sunday-table/home", "/c/morning-grove/home"]);
  expect(container.querySelector("main .stack a")?.getAttribute("href")).toBe("/account/setup");
  expect(container.querySelector(".your-week [role=alert]")?.textContent).toContain("We couldn\u2019t load your week.");
  answers.week = emptyWeek;
  answers.overview = [{ communityId: first.id, unread: 2, needsReply: 3, nextStartAt: null }];
  await interact(() => button("Try again")?.click());
  await act(() => Promise.resolve());
  expect(container.querySelector(".your-week")?.textContent).toContain("No upcoming meetups in your communities.");
  expect(rowLines()[0]).toEqual(["3 proposals need your reply"]);
  // A later refresh without them keeps what is known while the communities are the same, and drops it when they change.
  answers.week = answers.overview = undefined;
  await refocus();
  expect(rowLines()[0]).toEqual(["3 proposals need your reply"]);
  answers.list = [first];
  await refocus();
  expect(rowLines()).toEqual([["Share food."]]);
  expect(container.querySelector(".your-week [role=alert]")).not.toBeNull();
});

it("explains the first-run state with the one Create a community action beside it", async () => {
  mockApi(() => Response.json([]));
  await visit("/communities");
  expect(container.querySelector(".page-header-actions")).toBeNull();
  expect(container.querySelector(".settings-list")).toBeNull();
  expect(container.querySelector(".your-week")).toBeNull();
  expect(container.querySelector(".intro .reading-text")).toBeNull();
  expect(container.querySelector(".empty h2")?.textContent).toBe("No communities yet");
  const links = Array.from(container.querySelectorAll("main a")).filter((link) => link.textContent === "Create a community");
  expect(links).toHaveLength(1);
  expect(links[0]?.closest(".empty")).not.toBeNull();
});

it("reports a blank community name in plain words", async () => {
  mockApi(() => new Response(null, { status: 404 }));
  await visit("/communities/new");
  await interact(() => button("Continue")?.click());
  expect(container.querySelector("#create-name-error")?.textContent).toBe("Enter a community name.");
  expect(container.querySelector("#create-name-error")?.textContent).not.toMatch(/too small|expected/i);
  expect(document.activeElement).toBe(element("#create-name", HTMLInputElement));
  expect(container.querySelector('[role="status"]')?.textContent).toBe("3 fields need attention");
});

it("offers editable suggested guidelines without replacing a draft", async () => {
  mockApi(() => new Response(null, { status: 404 }));
  await visit("/communities/new");
  await fillDetailsAndChooseTheme();
  await interact(() => button("Continue")?.click());
  const guidelines = element("[name=guidelines]", HTMLTextAreaElement);
  await interact(() => button("Start from suggested guidelines")?.click());
  expect(guidelines.value).not.toBe("");
  expect(document.activeElement).toBe(guidelines);
  await interact(() => write("[name=guidelines]", first.guidelines));
  expect(button("Start from suggested guidelines")?.disabled).toBe(true);
  await interact(() => button("Back")?.click());
  await interact(() => button("Continue")?.click());
  expect(element("[name=guidelines]", HTMLTextAreaElement).value).toBe(first.guidelines);
});

it("keeps a creation draft and blocks duplicate submissions while a request is pending", async () => {
  const response = Promise.withResolvers<Response>();
  const fetcher = mockApi((path) => {
    if (path === "/api/communities") return response.promise;
    return new Response(null, { status: 404 });
  });
  await visit("/communities/new");
  await fillCreation();
  await interact(() => {
    submit();
    submit();
  });
  expect(button("Create community")?.disabled).toBe(true);
  const creationCalls = fetcher.mock.calls.filter(([path]) => path === "/api/communities");
  expect(creationCalls).toHaveLength(1);
  expect(creationCalls[0]?.[1]?.body).toBe(JSON.stringify({
    name: first.name, purpose: first.purpose, displayName: first.membership.displayName,
    guidelines: first.guidelines, theme: "clay", timeZone: currentTimeZoneName(new Intl.DateTimeFormat().resolvedOptions().timeZone),
  }));
  await interact(() => response.resolve(Response.json({ code: "INVALID_INPUT", fieldErrors: { name: ["Choose a different name."] } }, { status: 400 })));
  expect(element("[name=name]", HTMLInputElement).value).toBe(first.name);
  expect(element("[name=name]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  expect(container.querySelector("#create-name-error")?.textContent).toBe("Choose a different name.");
  expect(document.activeElement).toBe(element("#create-name", HTMLInputElement));
  await interact(() => button("Continue")?.click());
  expect(element('input[value="clay"]', HTMLInputElement).checked).toBe(true);
  await interact(() => button("Continue")?.click());
  expect(element("[name=guidelines]", HTMLTextAreaElement).value).toBe(first.guidelines);
});

it("creates a community under the current name of the device time zone", async () => {
  const options = new Intl.DateTimeFormat().resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ ...options, timeZone: "Asia/Calcutta" });
  const community = { ...first, timeZone: "Asia/Kolkata" };
  const fetcher = mockApi((path) => {
    if (path === "/api/communities") return Response.json(community, { status: 201 });
    if (path === "/api/communities/" + first.slug) return Response.json(community);
    return Response.json([]);
  });

  await visit("/communities/new");
  await fillCreation();
  await interact(submit);

  const creation = fetcher.mock.calls.find(([path]) => path === "/api/communities");
  expect(creation?.[1]?.body).toBe(JSON.stringify({
    name: first.name, purpose: first.purpose, displayName: first.membership.displayName,
    guidelines: first.guidelines, theme: "clay", timeZone: "Asia/Kolkata",
  }));
  expect(container.querySelector("h1")?.textContent).toBe("Members & Invitations");
});

it("retries a failed logo separately from creating the community", async () => {
  let uploads = 0;
  const fetcher = mockApi((path) => {
    if (path === "/api/communities") return Response.json(first);
    if (path === "/api/communities/" + first.id + "/logo") {
      uploads++;
      return new Response(null, { status: uploads === 1 ? 500 : 204 });
    }
    if (path === "/api/communities/" + first.slug) return Response.json({ ...first, hasLogo: true });
    return Response.json([]);
  });
  await visit("/communities/new");
  await fillDetailsAndChooseTheme();
  const logo = element('input[type="file"]', HTMLInputElement);
  const file = new File(["image"], "logo.png", { type: "image/png" });
  Object.defineProperty(logo, "files", { value: [file] });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-logo");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  await interact(() => logo.dispatchEvent(new Event("change", { bubbles: true })));
  await fillGuidelines();
  await interact(submit);
  expect(container.querySelector('[role="alert"]')?.textContent ?? "").toMatch(/couldn't upload/i);
  await interact(() => button("Retry logo upload")?.click());
  expect(fetcher.mock.calls.filter(([path]) => path === "/api/communities")).toHaveLength(1);
  expect(uploads).toBe(2);
  expect(container.querySelector("h1")?.textContent).toBe("Members & Invitations");
  expect(container.querySelector('img[src="/api/communities/' + first.id + '/logo"]')).not.toBeNull();
});

it("reuses a creation key when the response is lost and changes it for an edited draft", async () => {
  const requests: Array<string | null> = [];
  mockApi((url, options) => {
    if (url === "/api/communities") {
      requests.push(new Headers(options?.headers).get("idempotency-key"));
      throw new TypeError("Connection lost");
    }
    throw new Error("Unexpected API path " + url);
  });
  await visit("/communities/new");
  await fillCreation();
  await interact(submit);
  await interact(submit);
  await interact(() => write("[name=guidelines]", "Edited draft"));
  await interact(submit);
  expect(requests).toHaveLength(3);
  expect(requests[0]).toMatch(/^[a-f0-9-]{36}$/);
  expect(requests[1]).toBe(requests[0]);
  expect(requests[2]).not.toBe(requests[1]);
});
