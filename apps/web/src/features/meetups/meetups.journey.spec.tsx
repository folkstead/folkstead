import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { meetupRsvpSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupRsvp } from "@folkstead/contracts/meetup";
import { signOutRequest, container, visit, interact, element, write, submit, button, first, second, mockApi, meetupId, meetupsBase, meetupApi, viewerZone, meetupFixture, select, listItem, emptyPage, ballotsBase, writeStart, startValue, chooseZone, rescheduled } from "../../journey-harness";

it("reports every Meetup problem on the first submit", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : new Response(null, { status: 404 }));
  await visit("/c/sunday-table/meetups/new");
  await interact(submit);
  const messages = Array.from(container.querySelectorAll("form .error[role=alert]"), (error) => error.textContent);
  expect(messages).toContain("Enter a title.");
  expect(messages).toContain("Enter a date.");
  expect(messages).toContain("Enter a start time.");
  expect(messages).toContain("Enter a physical location.");
  expect(messages.join(" ")).not.toMatch(/too small|expected/i);
  expect(document.activeElement).toBe(element("[name=title]", HTMLInputElement));
  // The same problems again: focus still goes back to the first.
  element("[name=location]", HTMLInputElement).focus();
  await interact(submit);
  expect(document.activeElement).toBe(element("[name=title]", HTMLInputElement));
});

it("shows a cancelled series date as cancelled even when it retains a Yes reply", async () => {
  const title = "Weekly recipe exchange";
  const confirmedId = "00000000-0000-4000-8000-000000000011";
  const cancelledId = "00000000-0000-4000-8000-000000000012";
  const dates = [
    listItem(confirmedId, title, { status: "confirmed", startAt: "2040-06-15T17:00:00.000Z" }),
    listItem(cancelledId, title, { status: "cancelled", startAt: "2040-06-22T17:00:00.000Z", ownAnswer: "yes" }),
  ];
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase + "/series/" + meetupId) return Response.json({ title, dates });
    return new Response(null, { status: 404 });
  });
  const path = "/c/" + first.slug + "/meetups";
  await visit(path + "/series/" + meetupId);
  const confirmed = element(`a[href="${path}/${confirmedId}"]`, HTMLAnchorElement);
  const cancelled = element(`a[href="${path}/${cancelledId}"]`, HTMLAnchorElement);
  expect(confirmed.getAttribute("aria-label")).toMatch(/Weekly recipe exchange, .*Jun 15, 2040.*Confirmed/);
  expect(confirmed.querySelector(".chip")).toBeNull();
  expect(cancelled.getAttribute("aria-label")).toMatch(/Weekly recipe exchange, .*Jun 22, 2040.*Cancelled/);
  expect(cancelled.querySelector('.chip[data-tone="danger"]')?.textContent).toBe("Cancelled");
  expect(cancelled.textContent).not.toContain("Going");
});

it("loads meetup views from the URL", async () => {
  const base = "/api/communities/" + first.id + "/meetups";
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === base + "?view=past") return Response.json({ items: [], nextCursor: null, nextConfirmed: null, needsReply: [], changeNotices: [] });
    return new Response(null, { status: 404 });
  });
  await visit("/c/sunday-table/meetups?view=past");
  expect(container.querySelector("h1")?.textContent).toBe("Meetups");
  expect(container.querySelector('a[aria-current="page"][href$="view=past"]')?.textContent).toBe("Past");
  const views = element('nav.segmented[aria-label="Meetup views"]', HTMLElement);
  expect(Array.from(views.querySelectorAll("a"), (link) => link.textContent)).toEqual(["Upcoming", "Past"]);
  expect(views.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(container.querySelector(".empty h2")?.textContent).toBe("No past meetups");
  expect(container.querySelector(".empty p")?.textContent).toBe("Meetups appear here after they end.");
  expect(fetcher.mock.calls.some(([url]) => url === base + "?view=past")).toBe(true);
});

it.each([
  "/c/sunday-table/meetups?view=past",
  "/c/sunday-table/meetups/new",
  "/c/sunday-table/meetups/new?from=32fefb6c-9f10-4216-ad72-e182c2e36d02",
  "/c/sunday-table/meetups/32fefb6c-9f10-4216-ad72-e182c2e36d02/edit",
  "/c/sunday-table/meetups/find-a-time",
  "/c/sunday-table/meetups/ballots/6f1e9d5c-3b7a-4c8e-9a2d-1b4f7c0e8a35",
])("keeps the protected meetup destination %s after sign-in", async (path) => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))));
  await visit(path);
  const signupLink = container.querySelector('a[href^="/sign-up?"]');
  expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBe(path);
});

const meetupUrl = "/c/" + first.slug + "/meetups/" + meetupId;

it("shows mode-specific fields and requires an explicit choice of repeated wall time", async () => {
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase && options?.method === "POST") return Response.json({ id: meetupId });
    if (url === meetupApi) return Response.json(meetupFixture);
    return new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new");
  expect(container.querySelector("[name=meetingUrl]")).toBeNull();
  await interact(() => button("Online")?.click());
  expect(container.querySelector("[name=location]")).toBeNull();
  await interact(() => {
    write("[name=title]", meetupFixture.title);
    write("[name=meetingUrl]", meetupFixture.meetingUrl);
    writeStart("2030-03-10T02:30");
  });
  await chooseZone("Los Angeles");
  await interact(submit);
  expect(container.textContent).toContain("This time does not exist on this date in this time zone. Choose another time.");
  expect(element("[name=date]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  expect(element("[name=time]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  await interact(() => writeStart("2030-11-03T01:30"));
  await interact(submit);
  const choice = element("[name=utcOffsetMinutes]", HTMLSelectElement);
  expect(choice.getAttribute("aria-invalid")).toBe("true");
  expect(Array.from(choice.options, (option) => option.textContent)).toEqual(["Choose a time", "Earlier (UTC−07:00)", "Later (UTC−08:00)"]);
  expect(fetcher.mock.calls.filter(([url, options]) => url === meetupsBase && options?.method === "POST")).toHaveLength(0);
  await interact(() => select("utcOffsetMinutes", "-480"));
  await interact(submit);
  expect(fetcher.mock.calls.find(([url]) => url === meetupsBase)?.[1]?.body).toContain('"utcOffsetMinutes":-480');
  expect(container.querySelector("h1")?.textContent).toBe(meetupFixture.title);
});

it("preserves a stale edit and reapplies only changed fields after review", async () => {
  let detail = meetupFixture;
  const patches: Array<RequestInit["body"] | undefined> = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi && options?.method === "PATCH") {
      patches.push(options.body);
      if (patches.length === 1) return Response.json({ code: "MEETUP_STALE" }, { status: 409 });
      return Response.json({ id: meetupId });
    }
    if (url === meetupApi) return Response.json(detail);
    return new Response(null, { status: 404 });
  });
  await visit(meetupUrl + "/edit");
  await interact(() => {
    write("[name=title]", "My title change");
    button("1½ hr")?.click();
  });
  detail = { ...detail, version: 2, proposalRevision: 2, location: "New library entrance" };
  await interact(submit);
  expect(patches[0]).toContain('"expectedVersion":1');
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/refresh and review/i);
  await interact(() => window.dispatchEvent(new Event("focus")));
  expect(button("Save changes")?.disabled).toBe(true);
  expect(element("[name=title]", HTMLInputElement).value).toBe("My title change");
  expect(container.querySelector('[aria-label="Latest meetup details"]')?.textContent).toContain("New library entrance");
  expect(button("Use latest version with my changes")?.closest(".tray")).not.toBeNull();
  await interact(() => button("Use latest version with my changes")?.click());
  expect(element("[name=location]", HTMLInputElement).value).toBe("New library entrance");
  expect(button("1½ hr")?.getAttribute("aria-pressed")).toBe("true");
  await interact(submit);
  expect(patches[1]).toContain('"expectedVersion":2');
  expect(patches[1]).toContain('"location":"New library entrance"');
});

it("retries a lost meetup response with its original key and ignores success after leaving the draft", async () => {
  const retry = Promise.withResolvers<Response>();
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === "/api/communities/" + second.slug) return Response.json(second);
    if (url === meetupsBase && options?.method === "POST") {
      const calls = fetcher.mock.calls.filter(([path]) => path === meetupsBase);
      if (calls.length === 1) throw new TypeError("Response lost");
      return retry.promise;
    }
    return Response.json(meetupFixture);
  });
  const app = await visit("/c/" + first.slug + "/meetups/new");
  await interact(() => {
    write("[name=title]", meetupFixture.title);
    writeStart("2030-06-15T10:00");
    write("[name=location]", meetupFixture.location);
  });
  await interact(submit);
  expect(element("[name=title]", HTMLInputElement).value).toBe(meetupFixture.title);
  expect(container.textContent).toMatch(/save may have gone through/i);
  await interact(submit);
  const calls = fetcher.mock.calls.filter(([path]) => path === meetupsBase).map(([, init]) => init);
  expect(calls).toHaveLength(2);
  expect(calls[0]?.body).toBe(calls[1]?.body);
  const key = new Headers(calls[0]?.headers).get("idempotency-key");
  expect(key).toMatch(/^[a-f0-9-]{36}$/);
  expect(new Headers(calls[1]?.headers).get("idempotency-key")).toBe(key);
  await interact(() => { void app.navigate({ to: "/c/$slug/meetups/new", params: { slug: second.slug } }); });
  await interact(() => retry.resolve(Response.json({ id: meetupId })));
  expect(app.state.location.pathname).toBe("/c/" + second.slug + "/meetups/new");
  expect(element("[name=title]", HTMLInputElement).value).toBe("");
  expect(container.textContent).not.toContain("Meetup proposed.");
});

function replyApi(detail: MeetupDetail, saved: (body: RequestInit["body"] | undefined) => MeetupDetail, savedId = detail.id) {
  let current = detail;
  const keys: (string | null)[] = [];
  const bodies: unknown[] = [];
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (options?.method === "PUT" && url.endsWith("/rsvp")) {
      keys.push(new Headers(options.headers).get("idempotency-key"));
      bodies.push(typeof options.body === "string" ? JSON.parse(options.body) as unknown : undefined);
      current = saved(options.body);
      return Response.json({ id: savedId });
    }
    return url.startsWith(meetupsBase + "/") ? Response.json(current) : new Response(null, { status: 404 });
  });
  return { fetcher, keys, bodies, change: (next: MeetupDetail) => { current = next; } };
}

const replying: MeetupDetail = { ...meetupFixture, canRsvp: true, canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, awaitingReplyCount: null };

it("never sends a hybrid reply for a proposal that changed while the member was choosing", async () => {
  const { bodies, change } = replyApi(replying, () => ({ ...replying, proposalRevision: 2, ownRsvp: { answer: "yes", participationMode: "in-person", declineReason: null, version: 1 } }));
  await visit(meetupUrl);
  await interact(() => button("Yes")?.click());
  await interact(() => element('dialog input[value="online"]', HTMLInputElement).click());
  change({ ...replying, version: 2, proposalRevision: 2, startAt: "2030-06-22T17:00:00.000Z" });
  await interact(() => window.dispatchEvent(new Event("focus")));
  expect(element("dialog", HTMLDialogElement).textContent).toContain("This meetup changed. Check the details, then reply.");
  expect(button("Save")?.disabled).toBe(true);
  expect(bodies).toEqual([]);
});

it("keeps the page, its focus and the offered reasons when a reply gives a series date its own address", async () => {
  const projected: MeetupDetail = { ...replying, id: ["series", meetupId, 2, Date.parse(meetupFixture.startAt), meetupFixture.durationMinutes].join(":"), mode: "in-person", meetingUrl: "", seriesId: meetupId };
  const saved: MeetupDetail = { ...projected, id: meetupId, ownRsvp: { answer: "no", participationMode: null, declineReason: null, version: 1 } };
  const { bodies } = replyApi(projected, () => saved, meetupId);
  const app = await visit("/c/" + first.slug + "/meetups/" + encodeURIComponent(projected.id));
  const title = container.querySelector("h1");
  await interact(() => {
    button("No")?.focus();
    button("No")?.click();
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(app.state.location.pathname).toBe(meetupUrl);
  expect(container.querySelector("h1")).toBe(title);
  expect(document.activeElement?.textContent).toBe("You can’t go");
  expect(button("The time doesn’t work")).toBeDefined();
  await interact(() => button("The time doesn’t work")?.click());
  expect(bodies).toEqual([
    { answer: "no", participationMode: null, declineReason: null, shareNameWith: null, proposalRevision: 1, expectedRsvpVersion: 0 },
    { answer: "no", participationMode: null, declineReason: "time", shareNameWith: null, proposalRevision: 1, expectedRsvpVersion: 1 },
  ]);
});

describe("a series date that gets its own address", () => {
  const projected: MeetupDetail = { ...replying, id: ["series", meetupId, 2, Date.parse(meetupFixture.startAt), meetupFixture.durationMinutes].join(":"), mode: "in-person", meetingUrl: "", seriesId: meetupId, canConfirm: true };
  const address = "/c/" + first.slug + "/meetups/" + encodeURIComponent(projected.id);
  const blocked = (name: string) => button(name)?.disabled === true || button(name)?.getAttribute("aria-disabled") === "true";
  const rest = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

  it("takes the next choice only once it has moved, so an older read never replaces it", async () => {
    const opening = Promise.withResolvers<undefined>();
    const bodies: MeetupRsvp[] = [];
    let current = projected;
    let reads = 0;
    mockApi(async (url, options) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      if (options?.method === "PUT") {
        const body = meetupRsvpSchema.parse(JSON.parse(typeof options.body === "string" ? options.body : "null"));
        bodies.push(body);
        current = { ...current, id: meetupId, ownRsvp: { answer: body.answer, participationMode: body.participationMode, declineReason: body.declineReason, version: current.ownRsvp.version + 1 } };
        return Response.json({ id: meetupId });
      }
      const answer = Response.json(current);
      // The reply reads the Meetup back first, then the page at the new address reads it.
      if (url.endsWith("/" + meetupId) && ++reads === 2) await opening.promise;
      return answer;
    });
    const app = await visit(address);
    await interact(() => button("No")?.click());
    await rest();
    expect(container.textContent).toContain("You can’t go");
    expect(container.textContent).toContain("Reply saved.");
    await interact(() => button("The time doesn’t work")?.click());
    await rest();
    expect(bodies).toHaveLength(1);
    expect(blocked("The time doesn’t work")).toBe(true);
    expect(blocked("Confirm meetup")).toBe(true);
    await interact(() => opening.resolve(undefined));
    await rest();
    expect(app.state.location.pathname).toBe(meetupUrl);
    expect(blocked("Confirm meetup")).toBe(false);
    await interact(() => button("The time doesn’t work")?.click());
    await rest();
    expect(bodies[1]).toMatchObject({ answer: "no", declineReason: "time", expectedRsvpVersion: 1 });
    expect(container.querySelector(".tray")?.textContent).toContain("The time doesn’t work");
    expect(button("The time doesn’t work")).toBeUndefined();
  });

  it("takes replies again when the new address turns it away", async () => {
    let current = projected;
    let reads = 0;
    mockApi((url, options) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      if (options?.method === "PUT") {
        current = { ...current, ownRsvp: { answer: "no", participationMode: null, declineReason: null, version: 1 } };
        return Response.json({ id: meetupId });
      }
      // The reply's own read names the new address, and the page that opens there is sent back to the old one.
      return Response.json(url.endsWith("/" + meetupId) && ++reads === 1 ? { ...current, id: meetupId } : current);
    });
    const app = await visit(address);
    await interact(() => button("No")?.click());
    await rest();
    expect(reads).toBeGreaterThan(1);
    expect(decodeURIComponent(app.state.location.pathname)).toBe(decodeURIComponent(address));
    expect(container.textContent).toContain("You can’t go");
    expect(blocked("Change")).toBe(false);
    expect(blocked("Confirm meetup")).toBe(false);
  });

  it.each([["Yes", "Confirm meetup", "Your reply may not have been saved."], ["Confirm meetup", "Yes", "The change may have gone through."]] as const)("holds the other change while %s is on its way, so the move loses neither outcome", async (tapped, other, unsure) => {
    const answer = Promise.withResolvers<undefined>();
    mockApi(async (url, options) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      if (options?.method === "PUT" || options?.method === "POST") {
        await answer.promise;
        throw new TypeError("Failed to fetch");
      }
      return Response.json(projected);
    });
    await visit(address);
    await interact(() => button(tapped)?.click());
    expect(blocked(other)).toBe(true);
    await interact(() => answer.resolve(undefined));
    await rest();
    expect(container.textContent).toContain(unsure);
  });
});

it("displays both endpoints with their zone abbreviations when a meetup crosses a clock change", async () => {
  const original = process.env["TZ"];
  process.env["TZ"] = "America/New_York";
  try {
    mockApi((url) => {
      if (url === "/api/communities/" + first.slug) return Response.json(first);
      if (url === meetupApi) return Response.json({ ...meetupFixture, startAt: "2030-11-03T05:30:00.000Z" });
      return new Response(null, { status: 404 });
    });
    await visit(meetupUrl);
    expect(container.textContent).toMatch(/1:30.*EDT.*1:30.*EST/);
  } finally {
    if (original === undefined) delete process.env["TZ"];
    else process.env["TZ"] = original;
  }
});

it("shows a meetup time without a time zone label or planning time", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json(meetupFixture) : new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  const time = container.querySelector("time")?.parentElement?.textContent ?? "";
  expect(time).not.toContain(viewerZone());
  expect(time).not.toMatch(/\b(GMT|UTC)|\b[A-Z]{2,4}T\b/);
  expect(container.textContent).not.toContain("Planning time in");
});

it("keeps newer meetup data when older revalidation finishes later", async () => {
  const old = Promise.withResolvers<Response>();
  const fresh = Promise.withResolvers<Response>();
  let reads = 0;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi) {
      reads++;
      return reads === 1 ? Response.json(meetupFixture) : reads === 2 ? old.promise : fresh.promise;
    }
    return new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  await interact(() => window.dispatchEvent(new Event("focus")));
  await interact(() => window.dispatchEvent(new Event("focus")));
  await interact(() => fresh.resolve(Response.json({ ...meetupFixture, title: "New details", version: 3 })));
  expect(container.querySelector("h1")?.textContent).toBe("New details");
  await interact(() => old.resolve(Response.json({ ...meetupFixture, title: "Old refresh", version: 2 })));
  expect(container.querySelector("h1")?.textContent).toBe("New details");
});

it("shows reply and cancellation chips in a day-grouped agenda", async () => {
  const items = [
    listItem("00000000-0000-4000-8000-000000000001", "Confirmed supper", { status: "confirmed", ownAnswer: "yes" }),
    listItem("00000000-0000-4000-8000-000000000002", "Proposed walk", { viewerIsOrganizer: true }),
    listItem("00000000-0000-4000-8000-000000000003", "Cancelled picnic", { status: "cancelled", ownAnswer: "yes" }),
  ];
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ ...emptyPage, items }));
  await visit("/c/sunday-table/meetups");
  expect(container.querySelector("h1")?.textContent).toBe("Meetups");
  expect(container.querySelector(".intro .eyebrow")?.textContent).toBe(first.name);
  const rows = Array.from(container.querySelectorAll(".agenda-rows li a"));
  expect(rows.map((row) => {
    const chip = row.querySelector(".chip");
    return [row.querySelector(".item-title")?.textContent, chip?.textContent, chip?.getAttribute("data-tone")];
  })).toEqual([["Confirmed supper", "Going", "success"], ["Proposed walk", "Organizing", null], ["Cancelled picnic", "Cancelled", "danger"]]);
  expect(rows[0]?.querySelector(".agenda-support")?.textContent).toContain("North at the table");
  expect(container.querySelectorAll(".agenda-day h3")).toHaveLength(1);
  expect(container.querySelectorAll("main .button--primary")).toHaveLength(1);
});

it("shows neither the planning time nor a zone name on a card planned in another zone", async () => {
  const elsewhere = viewerZone() === "Pacific/Auckland" ? "Europe/Paris" : "Pacific/Auckland";
  const items = [listItem("00000000-0000-4000-8000-000000000005", "Other zone", { planningZone: elsewhere })];
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ ...emptyPage, items }));
  await visit("/c/sunday-table/meetups");
  const card = container.querySelector(".agenda-rows li a");
  expect(card?.textContent).toContain("Other zone");
  expect(card?.textContent).not.toContain("Planning time in");
  expect(card?.textContent).not.toContain(elsewhere);
  expect(card?.textContent).not.toContain(viewerZone());
});

it("asks before cancelling with a danger action", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json(meetupFixture) : new Response(null, { status: 404 });
  });
  Element.prototype.scrollIntoView = vi.fn();
  await visit(meetupUrl);
  expect(container.querySelector(".notice")).toBeNull();
  expect(container.querySelector('a[href$="/edit"]')?.textContent).toBe("Edit meetup");
  expect(button("Cancel meetup")?.classList.contains("button--danger")).toBe(true);
  await interact(() => button("Cancel meetup")?.click());
  const confirmation = element('.notice[data-tone="danger"]', HTMLElement);
  expect(confirmation.textContent).toContain("Cancel this meetup?");
  expect(Array.from(confirmation.querySelectorAll("button"), (item) => item.textContent)).toEqual(["Yes, cancel meetup", "Keep meetup"]);
  await interact(() => button("Keep meetup")?.click());
  expect(container.querySelector(".notice")).toBeNull();
});

const completedFixture: MeetupDetail = { ...meetupFixture, status: "confirmed", startAt: "2020-01-01T10:00:00.000Z", canEdit: false, canConfirm: false, canCancel: false, canRsvp: true };

it.each([
  ["completed", completedFixture, true],
  ["proposed", { ...completedFixture, status: "proposed" as const }, false],
  ["cancelled", { ...completedFixture, status: "cancelled" as const }, false],
  ["upcoming confirmed", { ...completedFixture, startAt: "2030-06-15T17:00:00.000Z" }, false],
  ["in progress", { ...completedFixture, startAt: new Date(Date.now() - 30 * 60_000).toISOString() }, false],
])("offers Meet again only on a completed meetup (%s)", async (_name, detail, offered) => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json(detail) : new Response(null, { status: 404 });
  });
  await visit(meetupUrl);
  const link = Array.from(container.querySelectorAll("a")).find((item) => item.textContent === "Meet again");
  expect(link !== undefined).toBe(offered);
  if (link) {
    expect(link.getAttribute("href")).toBe("/c/" + first.slug + "/meetups/new?from=" + meetupId);
    expect(container.textContent).toContain("Start a new proposal with the same details and a new date.");
  }
});

it("seeds a new proposal from a completed meetup without its date, place, or link", async () => {
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase && options?.method === "POST") return Response.json({ id: "9a1d7a1e-1f0b-4b6e-8f3a-6f1d1c2b3a4d" });
    return url === meetupApi ? Response.json(completedFixture) : new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new?from=" + meetupId);
  expect(container.querySelector("h1")?.textContent).toBe("Propose a Meetup");
  expect(element("[name=title]", HTMLInputElement).value).toBe("Recipe exchange");
  expect(element("[name=description]", HTMLTextAreaElement).value).toBe("Bring a recipe.");
  expect(button("1 hr")?.getAttribute("aria-pressed")).toBe("true");
  expect(button("Both")?.getAttribute("aria-pressed")).toBe("true");
  expect(startValue()).toBe("T");
  expect(element("[name=location]", HTMLInputElement).value).toBe("");
  expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("");
  expect(container.querySelector('a[href="' + meetupUrl + '"]')?.textContent).toBe("Recipe exchange");
  expect(button("Propose meetup")).toBeDefined();
  await interact(submit);
  const messages = Array.from(container.querySelectorAll("form .error[role=alert]"), (error) => error.textContent);
  expect(messages).toContain("Enter a date.");
  expect(messages).toContain("Enter a start time.");
  expect(messages).toContain("Enter a physical location.");
  expect(messages.length).toBeGreaterThanOrEqual(3);
  expect(element("[name=title]", HTMLInputElement).value).toBe("Recipe exchange");
  expect(fetcher.mock.calls.filter(([url, options]) => url === meetupsBase && options?.method === "POST")).toHaveLength(0);
  await interact(() => {
    writeStart("2030-07-01T18:00");
    write("[name=location]", "Town hall");
    write("[name=meetingUrl]", "https://example.test/new-room");
  });
  await interact(submit);
  const post = fetcher.mock.calls.find(([url, options]) => url === meetupsBase && options?.method === "POST");
  expect(post?.[1]?.body).toContain('"title":"Recipe exchange"');
  expect(post?.[1]?.body).toContain('"location":"Town hall"');
  expect(post?.[1]?.body).not.toContain("expectedVersion");
});

it("suggests next week's time when the organizer meets again", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2030-03-04T00:00:00Z"));
  const source: MeetupDetail = {
    ...completedFixture, viewerIsOrganizer: true, startAt: "2030-03-03T14:30:00.000Z", planningZone: "America/New_York",
  };
  const newId = "9a1d7a1e-1f0b-4b6e-8f3a-6f1d1c2b3a4d";
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase && options?.method === "POST") return Response.json({ id: newId });
    if (url === meetupApi) return Response.json(source);
    if (url === meetupsBase + "/" + newId) return Response.json({ ...meetupFixture, id: newId });
    return new Response(null, { status: 404 });
  });
  const app = await visit(meetupUrl);
  await interact(() => element('a[href$="?from=' + meetupId + '"]', HTMLAnchorElement).click());
  expect(startValue()).toBe("2030-03-10T09:30");
  expect(container.textContent).toContain("Time zone New York");
  expect(element("[name=location]", HTMLInputElement).value).toBe("");
  expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("");
  expect(fetcher.mock.calls.filter(([url, options]) => url === meetupsBase && options?.method === "POST")).toHaveLength(0);

  await interact(() => {
    writeStart("2030-03-10T09:45");
    write("[name=location]", "Town hall");
    write("[name=meetingUrl]", "https://example.test/new-room");
  });
  await interact(submit);
  const post = fetcher.mock.calls.find(([url, options]) => url === meetupsBase && options?.method === "POST");
  expect(post?.[1]?.body).toContain('"localStart":"2030-03-10T09:45"');
  expect(post?.[1]?.body).toContain('"planningZone":"America/New_York"');
  expect(post?.[1]?.body).toContain('"utcOffsetMinutes":-240');
  expect(app.state.location.pathname).toBe("/c/" + first.slug + "/meetups/" + newId);
});

it("copies the arrival note when meeting again", async () => {
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase && options?.method === "POST") return Response.json({ id: "9a1d7a1e-1f0b-4b6e-8f3a-6f1d1c2b3a4d" });
    return url === meetupApi ? Response.json({ ...completedFixture, arrivalNote: "Long table by the window." }) : new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new?from=" + meetupId);
  expect(element("[name=arrivalNote]", HTMLTextAreaElement).value).toBe("Long table by the window.");
  await interact(() => {
    writeStart("2030-07-01T18:00");
    write("[name=location]", "Town hall");
    write("[name=meetingUrl]", "https://example.test/new-room");
  });
  await interact(submit);
  const post = fetcher.mock.calls.find(([url, options]) => url === meetupsBase && options?.method === "POST");
  expect(post?.[1]?.body).toContain('"arrivalNote":"Long table by the window."');
});

it("edits the arrival note without asking for fresh replies and drops it for an online meetup", async () => {
  const patches: Array<RequestInit["body"] | undefined> = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi && options?.method === "PATCH") {
      patches.push(options.body);
      return Response.json({ id: meetupId });
    }
    return url === meetupApi ? Response.json({ ...meetupFixture, arrivalNote: "Front desk." }) : new Response(null, { status: 404 });
  });
  await visit(meetupUrl + "/edit");
  const note = element("[name=arrivalNote]", HTMLTextAreaElement);
  expect(note.value).toBe("Front desk.");
  expect(container.querySelector("label[for='" + note.id + "']")?.textContent).toBe("Arrival note (optional)");
  expect(note.maxLength).toBe(1_000);
  await interact(() => write("[name=arrivalNote]", "Look for the green flag."));
  expect(container.textContent).toContain("Members who replied will see that the arrival note changed. Their replies are kept.");
  expect(container.textContent).not.toContain("will return the meetup to Proposed");
  expect(container.querySelector("form [role=status] .notice > .notice-status")?.textContent).toBe("Replies kept");
  await interact(() => button("Online")?.click());
  expect(container.querySelector("[name=arrivalNote]")).toBeNull();
  await interact(submit);
  expect(patches[0]).toContain('"mode":"online"');
  expect(patches[0]).toContain('"arrivalNote":""');
});

it("says some Yes replies may be kept only for a new time on the same day", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json(meetupFixture) : new Response(null, { status: 404 });
  });
  await visit(meetupUrl + "/edit");
  const kept = "Some Yes replies may be kept. Other members will need to RSVP again.";
  const everyone = "Saving these schedule or joining changes will return the meetup to Proposed. Members will need to RSVP again.";
  const start = startValue();
  const location = element("[name=location]", HTMLInputElement).value;
  const status = element("form [role=status]", HTMLElement);
  expect(status.querySelector(".notice")).toBeNull();
  await interact(() => writeStart(start.slice(0, 10) + "T12:34"));
  expect(container.textContent).toContain(kept);
  // The live region was there before the change, so the label and the text are announced together, once.
  expect(Array.from(container.querySelectorAll("form [role=status]"))).toEqual([status]);
  expect(status.querySelector(".notice > .notice-status")?.textContent).toBe("New replies needed");
  expect(status.textContent).toContain(kept);
  await interact(() => write("[name=location]", "Somewhere else"));
  expect(container.textContent).toContain(everyone);
  expect(container.textContent).not.toContain(kept);
  await interact(() => write("[name=location]", location));
  expect(container.textContent).toContain(kept);
  await interact(() => writeStart("2031-01-01" + start.slice(10)));
  expect(container.textContent).toContain(everyone);
  expect(container.textContent).not.toContain(kept);
});

it("requires a new meeting URL when meeting again from an online source", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi ? Response.json({ ...completedFixture, mode: "online", location: "" }) : new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new?from=" + meetupId);
  expect(container.querySelector("[name=location]")).toBeNull();
  expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("");
  await interact(submit);
  expect(element("[name=meetingUrl]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
});

it.each([
  ["not completed", { ...completedFixture, status: "proposed" as const }, "?from=" + meetupId],
  ["missing in this community", undefined, "?from=" + meetupId],
])("does not prefill when the source is %s", async (_name, detail, query) => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    return url === meetupApi && detail ? Response.json(detail) : new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new" + query);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(container.querySelector("[name=title]")).toBeNull();
});

it("ignores an invalid from value on the new meetup route", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : new Response(null, { status: 404 }));
  await visit("/c/" + first.slug + "/meetups/new?from=not-an-id");
  expect(container.querySelector("h1")?.textContent).toBe("Propose a Meetup");
  expect(element("[name=title]", HTMLInputElement).value).toBe("");
});

it("groups details, schedule, and place fields", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : new Response(null, { status: 404 }));
  await visit("/c/sunday-table/meetups/new");
  expect(Array.from(container.querySelectorAll("form h2"), (heading) => heading.textContent)).toEqual(["What", "When", "Where"]);
  expect(container.querySelector("form.panel")).toBeNull();
  expect(element("[name=time]", HTMLElement).closest(".meetup-start")).toBe(element("[name=date]", HTMLElement).closest(".meetup-start"));
});

const formApi = (detail: unknown, community: unknown = first) => {
  const bodies: unknown[] = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(community);
    if (url === "/api/communities/" + first.id + "/suggested-times/window") {
      return Response.json({ membersTotal: 3, membersShared: 2, membersKnown: 2, suits: 1 });
    }
    if (typeof options?.body === "string") {
      bodies.push(JSON.parse(options.body));
      return Response.json({ id: meetupId });
    }
    return url === meetupApi ? Response.json(detail) : new Response(null, { status: 404 });
  });
  return bodies;
};

const tray = () => element(".tray", HTMLElement);
const summary = () => Array.from(tray().querySelectorAll(".meetup-tray-summary > *"), (line) => line.textContent).join(" ").replace(/\s+/g, " ");
const pressed = (name: string) => button(name)?.getAttribute("aria-pressed");

it("reports only the missing half of a start, and says in the tray what will be proposed", async () => {
  const bodies = formApi(undefined);
  await visit("/c/sunday-table/meetups/new");
  expect(summary()).toBe("Add a date and time.");
  await interact(() => {
    write("[name=title]", "Seed swap");
    write("[name=location]", "Library");
    write("[name=date]", "2031-01-11");
  });
  expect(summary()).toBe("Add a date and time.");
  await interact(submit);
  expect(Array.from(container.querySelectorAll("form .field .error"), (error) => error.textContent)).toEqual(["Enter a start time."]);
  expect(element("[name=date]", HTMLInputElement).getAttribute("aria-invalid")).toBeNull();
  expect(document.activeElement).toBe(element("[name=time]", HTMLInputElement));
  await interact(() => write("[name=time]", "14:00"));
  await interact(() => button("1½ hr")?.click());
  expect(summary()).toBe("Sat, Jan 11, 2031 2:00 – 3:30 PM · In person Suits 1 of 2 members · 1 unknown");
  expect(element("#" + CSS.escape(button("Propose meetup")?.getAttribute("aria-describedby") ?? ""), HTMLElement).textContent).toContain("3:30");
  await interact(submit);
  expect(bodies).toEqual([{
    title: "Seed swap", description: "", localStart: "2031-01-11T14:00", planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 90,
    mode: "in-person", location: "Library", meetingUrl: "", arrivalNote: "",
  }]);
});

it("keeps an odd saved length under Other and leaves the field open while a common one is typed", async () => {
  const bodies = formApi({ ...meetupFixture, durationMinutes: 75 });
  await visit(meetupUrl + "/edit");
  const minutes = () => container.querySelector<HTMLInputElement>("[name=durationMinutes]");
  expect(pressed("Other")).toBe("true");
  expect(minutes()?.value).toBe("75");
  await interact(() => write("[name=durationMinutes]", "120"));
  expect(minutes()?.value).toBe("120");
  expect(pressed("2 hr")).toBe("false");
  await interact(() => write("[name=durationMinutes]", "0"));
  await interact(submit);
  expect(document.activeElement).toBe(minutes());
  expect(bodies).toEqual([]);
  await interact(() => button("3 hr")?.click());
  expect(minutes()).toBeNull();
  await interact(submit);
  expect(bodies).toEqual([expect.objectContaining({ durationMinutes: 180 })]);
});

it("keeps what was typed for each way to take part, and sends only what the choice uses", async () => {
  const bodies = formApi(undefined);
  await visit("/c/sunday-table/meetups/new");
  await interact(() => button("Both")?.click());
  expect(pressed("Both")).toBe("true");
  await interact(() => {
    write("[name=title]", "Seed swap");
    writeStart("2031-01-11T14:00");
    write("[name=location]", "Library");
    write("[name=arrivalNote]", "By the window.");
    write("[name=meetingUrl]", "https://example.test/room");
  });
  expect(summary()).toContain("· Hybrid");
  await interact(() => button("Online")?.click());
  expect(container.querySelector("[name=location], [name=arrivalNote]")).toBeNull();
  await interact(() => button("In person")?.click());
  expect(container.querySelector("[name=meetingUrl]")).toBeNull();
  expect(element("[name=location]", HTMLInputElement).value).toBe("Library");
  expect(element("[name=arrivalNote]", HTMLTextAreaElement).value).toBe("By the window.");
  await interact(() => button("Both")?.click());
  expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("https://example.test/room");
  await interact(() => button("Online")?.click());
  await interact(submit);
  expect(bodies).toEqual([expect.objectContaining({ mode: "online", location: "", arrivalNote: "", meetingUrl: "https://example.test/room" })]);
});

it("shows a renamed zone by its current city, and choosing it again changes nothing", async () => {
  const saved = { ...meetupFixture, planningZone: "Asia/Calcutta" };
  const bodies = formApi(saved, { ...first, timeZone: "Asia/Kolkata" });
  await visit(meetupUrl + "/edit");
  expect(container.textContent).toContain("Time zone Kolkata, the community’s zone");
  await chooseZone("Kolkata");
  expect(container.querySelector("dialog")).toBeNull();
  expect(container.textContent).not.toContain("New replies needed");
  await chooseZone("Auckland");
  expect(container.textContent).toContain("New replies needed");
  await chooseZone("Kolkata");
  expect(container.textContent).not.toContain("New replies needed");
  await interact(submit);
  expect(bodies).toEqual([expect.objectContaining({ planningZone: "Asia/Calcutta", utcOffsetMinutes: 330 })]);
});

function browserKnowsOnlyKiev() {
  const original = Intl.DateTimeFormat;
  vi.spyOn(Intl, "supportedValuesOf").mockReturnValue(["Europe/Kiev", "Europe/Paris"]);
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function format(locale, options) {
    if (options?.timeZone === "Europe/Kyiv") throw new RangeError("Invalid time zone");
    return new original(locale, options);
  });
}

it("lists a zone once when the browser knows only its older name, and choosing it replaces the name it cannot use", async () => {
  browserKnowsOnlyKiev();
  const bodies = formApi(undefined, { ...first, timeZone: "Europe/Kyiv" });
  await visit("/c/sunday-table/meetups/new");
  await interact(() => {
    write("[name=title]", "Seed swap");
    writeStart("2031-01-11T14:00");
    write("[name=location]", "Library");
  });
  // The advice about a saved start is for edits only.
  expect(container.textContent).not.toContain("This browser can’t work out times");
  await interact(submit);
  const row = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.startsWith("Time zone"));
  expect(row?.parentElement?.textContent).toContain("Choose another time zone.");
  await interact(() => row?.click());
  const kyiv = Array.from(container.querySelectorAll<HTMLButtonElement>("dialog .sheet-rows button")).filter((item) => item.textContent?.startsWith("Kyiv"));
  expect(kyiv).toHaveLength(1);
  await interact(() => kyiv[0]?.click());
  await interact(submit);
  expect(bodies).toEqual([expect.objectContaining({ planningZone: "Europe/Kiev", utcOffsetMinutes: 120 })]);
});

it("keeps the community's and the saved zone within reach when the browser lists neither", async () => {
  vi.spyOn(Intl, "supportedValuesOf").mockReturnValue(["Europe/Paris", "Pacific/Auckland"]);
  const bodies = formApi({ ...meetupFixture, planningZone: "US/Eastern" }, { ...first, timeZone: "Etc/GMT-3" });
  await visit(meetupUrl + "/edit");
  await chooseZone("Auckland");
  await interact(() => Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.startsWith("Time zone"))?.click());
  const likely = Array.from(container.querySelectorAll('dialog [aria-label="Likely time zones"] button'), (item) => item.textContent);
  expect(likely).toEqual(expect.arrayContaining([expect.stringMatching(/^GMT-3 The community’s zone/), expect.stringMatching(/^Eastern US/)]));
  await interact(() => write("dialog input[type=search]", "eastern"));
  await interact(() => container.querySelector<HTMLButtonElement>("dialog .sheet-rows button")?.click());
  expect(container.textContent).not.toContain("New replies needed");
  await interact(submit);
  expect(bodies).toEqual([expect.objectContaining({ planningZone: "US/Eastern" })]);
});

/** A zone the server knows and an older browser does not. */
function browserLacksCoyhaique() {
  const original = Intl.DateTimeFormat;
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function format(locale, options) {
    if (options?.timeZone === "America/Coyhaique") throw new RangeError("Invalid time zone");
    return new original(locale, options);
  });
}

const inCoyhaique: MeetupDetail = {
  ...meetupFixture, planningZone: "America/Coyhaique", planningStart: { localStart: "2030-06-15T14:00", utcOffsetMinutes: -180 },
};
const unknownZone = "This browser can’t work out times in Coyhaique.";

it("edits around a saved zone this browser does not know, keeping the start, zone, and offset", async () => {
  browserLacksCoyhaique();
  const bodies = formApi(inCoyhaique);
  await visit(meetupUrl + "/edit");
  expect(startValue()).toBe("2030-06-15T14:00");
  expect(container.textContent).toContain("Time zone Coyhaique");
  expect(container.textContent).not.toContain(unknownZone);
  expect(summary()).toBe("The start time stays the same.");
  await interact(() => {
    write("[name=title]", "New title");
    write("[name=location]", "Town hall");
    button("2 hr")?.click();
  });
  await interact(submit);
  expect(bodies).toEqual([expect.objectContaining({
    title: "New title", location: "Town hall", durationMinutes: 120,
    localStart: "2030-06-15T14:00", planningZone: "America/Coyhaique", utcOffsetMinutes: -180,
  })]);
});

it("explains a changed start in a zone this browser does not know, and saves once a known zone is chosen", async () => {
  browserLacksCoyhaique();
  const bodies = formApi(inCoyhaique);
  await visit(meetupUrl + "/edit");
  await interact(() => write("[name=time]", "15:00"));
  expect(container.textContent).toContain(unknownZone + " To change when it starts, choose another time zone.");
  await interact(submit);
  expect(bodies).toEqual([]);
  expect(document.activeElement?.textContent).toContain("Time zone");
  // The saved start needs no working out, so putting it back is enough, and the blocked submit leaves nothing behind.
  await interact(() => write("[name=time]", "14:00"));
  expect(container.textContent).not.toContain(unknownZone);
  expect(container.textContent).not.toContain("Choose another time zone.");
  await interact(() => write("[name=time]", "15:00"));
  await interact(submit);
  await chooseZone("Auckland");
  expect(container.textContent).not.toContain(unknownZone);
  expect(container.textContent).not.toContain("Choose another time zone.");
  await interact(submit);
  expect(bodies).toEqual([expect.objectContaining({ localStart: "2030-06-15T15:00", planningZone: "Pacific/Auckland", utcOffsetMinutes: 720 })]);
});

it("asks for a zone before using a suggested start in a zone this browser does not know", async () => {
  browserLacksCoyhaique();
  const bodies = formApi(inCoyhaique);
  await visit(meetupUrl + "/edit?start=2030-06-16T18%3A00%3A00.000Z");
  expect(container.textContent).toContain(unknownZone);
  await interact(submit);
  expect(bodies).toEqual([]);
  await chooseZone("Auckland");
  expect(startValue()).toBe("2030-06-17T06:00");
  await interact(submit);
  expect(bodies).toEqual([expect.objectContaining({ localStart: "2030-06-17T06:00", planningZone: "Pacific/Auckland", utcOffsetMinutes: 720 })]);
});

it("still opens and explains when the server does not say when the Meetup starts in that zone", async () => {
  browserLacksCoyhaique();
  const bodies = formApi({ ...meetupFixture, planningZone: "America/Coyhaique" });
  await visit(meetupUrl + "/edit");
  expect(startValue()).toBe("T");
  expect(container.textContent).toContain(unknownZone + " To save, choose another time zone, then enter the date and start time.");
  await interact(submit);
  expect(bodies).toEqual([]);
});

it("says it cannot save a past Meetup when neither side can give its start", async () => {
  browserLacksCoyhaique();
  formApi({ ...meetupFixture, planningZone: "America/Coyhaique", canReschedule: false });
  await visit(meetupUrl + "/edit");
  expect(container.textContent).toContain("This browser can’t work out times in Coyhaique, so it can’t save this Meetup.");
  expect(element("button[type=submit]", HTMLButtonElement).disabled).toBe(true);
});

const followingInCoyhaique: MeetupDetail = {
  ...inCoyhaique, seriesId: meetupId,
  seriesEdit: { endDate: null, stopped: false, planningZone: "America/Coyhaique", canEditFollowing: true },
};
const chooseScope = (following: boolean) => interact(() => container.querySelectorAll<HTMLInputElement>("[name=edit-scope]")[Number(following)]?.click());
const timeField = () => element("[name=time]", HTMLInputElement);
const timeZoneRow = () => Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.startsWith("Time zone"));
/** Submits from elsewhere, so the focus that follows is the form's own. */
async function submitFromSubmit() {
  element("button[type=submit]", HTMLButtonElement).focus();
  await interact(submit);
}

it("edits this and following dates around a zone this browser does not know", async () => {
  browserLacksCoyhaique();
  const bodies = formApi(followingInCoyhaique);
  await visit(meetupUrl + "/edit");
  await chooseScope(true);
  await interact(() => write("[name=time]", "15:00"));
  const advice = unknownZone + " To change when it starts, use Only this meetup and choose another time zone.";
  // The zone cannot be changed here, so the problem is on a field the organizer can act on.
  expect(timeField().closest(".field")?.textContent).toContain(advice);
  expect(timeZoneRow()?.parentElement?.textContent).not.toContain(unknownZone);
  await submitFromSubmit();
  expect(bodies).toEqual([]);
  expect(document.activeElement).toBe(timeField());
  await interact(() => write("[name=location]", ""));
  await submitFromSubmit();
  expect(document.activeElement).toBe(timeField());

  await chooseScope(false);
  expect(timeZoneRow()?.parentElement?.textContent).toContain(unknownZone + " To change when it starts, choose another time zone.");
  expect(timeField().closest(".field")?.textContent).not.toContain(unknownZone);
  await submitFromSubmit();
  expect(document.activeElement).toBe(timeZoneRow());
  await chooseScope(true);
  expect(timeField().closest(".field")?.textContent).toContain(advice);
  expect(timeZoneRow()?.parentElement?.textContent).not.toMatch(/time zone\.|work out times/);

  await submitFromSubmit();
  await interact(() => {
    write("[name=time]", "14:00");
    write("[name=title]", "New title");
    write("[name=location]", "Library kitchen");
  });
  expect(container.textContent).not.toContain("Choose another time zone.");

  await chooseScope(false);
  await interact(() => write("[name=time]", "15:00"));
  await submitFromSubmit();
  await chooseZone("Auckland");
  expect(container.textContent).not.toContain("Choose another time zone.");
  await chooseZone("Coyhaique");
  await chooseScope(true);
  await interact(() => write("[name=time]", "14:00"));
  await interact(submit);
  expect(bodies).toMatchObject([{ scope: "future", edit: {
    title: "New title", localStart: "2030-06-15T14:00", planningZone: "America/Coyhaique", utcOffsetMinutes: -180,
  } }]);
});

it("says where to save this and following dates when the server does not give the start", async () => {
  browserLacksCoyhaique();
  const bodies = formApi({ ...followingInCoyhaique, planningStart: undefined });
  await visit(meetupUrl + "/edit");
  await chooseScope(true);
  await interact(() => write("[name=title]", "New title"));
  expect(timeField().closest(".field")?.textContent)
    .toContain(unknownZone + " To save, use Only this meetup, choose another time zone, then enter the date and start time.");
  expect(container.textContent).not.toContain("To change when it starts");
  await submitFromSubmit();
  expect(bodies).toEqual([]);
  expect(document.activeElement).toBe(element("[name=date]", HTMLInputElement));
});

it("searches the zone sheet without submitting the form, and returns focus to its row", async () => {
  const bodies = formApi(undefined);
  await visit("/c/sunday-table/meetups/new");
  const row = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.startsWith("Time zone"));
  await interact(() => row?.click());
  const sheet = element("dialog", HTMLDialogElement);
  expect(sheet.closest("form")).toBeNull();
  expect(sheet.querySelector("button[aria-pressed=true]")?.textContent).toMatch(/^UTC The community’s zone/);
  await interact(() => write("dialog input[type=search]", "nowhere"));
  expect(sheet.querySelector("[role=status]")?.textContent).toBe("No time zones match. Try a large city nearby.");
  await interact(() => write("dialog input[type=search]", "calcutta"));
  const rows = sheet.querySelectorAll<HTMLButtonElement>(".sheet-rows button");
  expect(Array.from(rows, (item) => item.textContent)).toEqual(["Kolkata Asia UTC+05:30"]);
  await interact(() => rows[0]?.click());
  expect(container.querySelector("dialog")).toBeNull();
  expect(row?.textContent).toBe("Time zone Kolkata");
  expect(document.activeElement).toBe(row);
  expect(bodies).toEqual([]);
});

function viewLink(name: "Upcoming" | "Past") {
  const link = Array.from(container.querySelectorAll('nav[aria-label="Meetup views"] a')).find((item) => item.textContent === name);
  if (link instanceof HTMLAnchorElement) return link;
  throw new Error("Missing view link: " + name);
}

function listCalls(fetcher: ReturnType<typeof mockApi>, view?: "upcoming" | "past") {
  return fetcher.mock.calls.filter(([url]) => view ? url === meetupsBase + "?view=" + view : url.startsWith(meetupsBase + "?")).length;
}

const soonSupper = listItem("00000000-0000-4000-8000-000000000021", "Soon supper");

const oldPicnic = listItem("00000000-0000-4000-8000-000000000022", "Old picnic");

it("switches Meetup views in place and shows a recently loaded view at once", async () => {
  const pastResponse = Promise.withResolvers<Response>();
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=past") return pastResponse.promise;
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  await visit("/c/sunday-table/meetups");
  const heading = element("main h1", HTMLElement);
  const toolbar = element(".meetups-views", HTMLElement);
  const findATime = element('a[href="/c/sunday-table/meetups/find-a-time"]', HTMLAnchorElement);
  const before = fetcher.mock.calls.length;
  const past = viewLink("Past");
  past.focus();
  await interact(() => past.click());
  expect(past.getAttribute("aria-current")).toBe("page");
  expect(viewLink("Upcoming").getAttribute("aria-current")).toBeNull();
  expect(element(".meetup-view", HTMLElement).getAttribute("aria-busy")).toBe("true");
  expect(container.textContent).toContain("Soon supper");
  expect(button("Refresh")?.disabled).toBe(true);
  await interact(() => pastResponse.resolve(Response.json({ ...emptyPage, items: [oldPicnic] })));
  expect(container.textContent).toContain("Old picnic");
  expect(container.textContent).not.toContain("Soon supper");
  expect(element(".meetup-view", HTMLElement).getAttribute("aria-busy")).toBeNull();
  expect(container.querySelector("main h1")).toBe(heading);
  expect(container.querySelector(".meetups-views")).toBe(toolbar);
  expect(container.querySelector('a[href="/c/sunday-table/meetups/find-a-time"]')).toBe(findATime);
  expect(document.activeElement).toBe(past);
  // Only the new view's list loads: the session and community verified for this page are reused.
  expect(fetcher.mock.calls.slice(before).map(([url]) => url)).toEqual([meetupsBase + "?view=past"]);

  const loaded = fetcher.mock.calls.length;
  await interact(() => viewLink("Upcoming").click());
  expect(viewLink("Upcoming").getAttribute("aria-current")).toBe("page");
  expect(container.textContent).toContain("Soon supper");
  expect(fetcher.mock.calls.length).toBe(loaded);

  await interact(() => button("Refresh")?.click());
  expect(listCalls(fetcher, "upcoming")).toBe(2);
  expect(fetcher.mock.calls.filter(([url]) => url === ballotsBase)).toHaveLength(2);
});

it("reads Upcoming again after navigating away during a reply", async () => {
  const target = { ...soonSupper, mode: "in-person" as const };
  const priority = { ...target, proposalRevision: 1, ownRsvp: meetupFixture.ownRsvp, ownAttendanceShown: true };
  const saved = Promise.withResolvers<Response>();
  let answered = false;
  const fetcher = mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "/" + target.id + "/rsvp" && options?.method === "PUT") return saved.promise;
    if (url === meetupsBase + "?view=past") return Response.json(emptyPage);
    return Response.json({
      ...emptyPage, items: answered ? [{ ...target, ownAnswer: "yes" }] : [target],
      needsReply: answered ? [] : [priority],
    });
  });
  await visit("/c/sunday-table/meetups");
  await interact(() => button("Yes")?.click());
  await interact(() => viewLink("Past").click());
  expect(container.textContent).toContain("No past meetups");
  answered = true;
  await interact(() => saved.resolve(Response.json({ id: target.id })));
  const before = listCalls(fetcher, "upcoming");
  await interact(() => viewLink("Upcoming").click());
  expect(listCalls(fetcher, "upcoming")).toBeGreaterThan(before);
  expect(container.querySelector(".agenda-rows .chip")?.textContent).toBe("Going");
  expect(container.querySelector(".featured-surface")).toBeNull();
});

it("keeps the other invitations and retries a failed retained reply read against an unchanged agenda", async () => {
  const target = listItem(rescheduled.meetupId, rescheduled.title, { mode: "in-person" });
  const other = listItem(soonSupper.id, soonSupper.title, { mode: "in-person" });
  const priority = { ...target, proposalRevision: 1, ownRsvp: meetupFixture.ownRsvp, ownAttendanceShown: true };
  const saved: MeetupDetail = {
    ...meetupFixture, id: target.id, title: target.title, mode: "in-person", canRsvp: true,
    ownRsvp: { ...meetupFixture.ownRsvp, answer: "yes", participationMode: "in-person", version: 1 },
  };
  let answered = false;
  let rescheduledAfterSave = false;
  let failRead = false;
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "/" + target.id + "/rsvp" && options?.method === "PUT") {
      answered = true;
      return Response.json({ id: target.id });
    }
    if (url === meetupsBase + "/" + target.id) {
      if (failRead) return new Response(null, { status: 500 });
      return Response.json(rescheduledAfterSave ? { ...saved, version: 2, proposalRevision: 2 } : saved);
    }
    const entry = rescheduledAfterSave ? { ...target, status: "confirmed" } : target;
    return Response.json({
      ...emptyPage, items: [entry, other], needsReply: answered ? [other] : [priority, other],
      changeNotices: rescheduledAfterSave ? [rescheduled] : [],
    });
  });
  await visit("/c/sunday-table/meetups");
  await interact(() => button("Yes")?.click());
  expect(container.textContent).toContain("You’re going");
  rescheduledAfterSave = true;
  failRead = true;
  await interact(() => window.dispatchEvent(new Event("focus")));
  expect(container.textContent).toContain("We couldn’t refresh your reply.");
  expect(container.textContent).toContain(soonSupper.title);
  expect(container.querySelector('[aria-label="Refreshing reply"]')).toBeNull();
  failRead = false;
  await interact(() => button("Try again")?.click());
  expect(container.textContent).not.toContain("We couldn’t refresh your reply.");
  expect(container.textContent).toContain("You’re going");
});

it("keeps Past unconfirmed replies visible and restores focus to Past after a live refresh", async () => {
  const completed = { ...oldPicnic, status: "confirmed" as const };
  const unconfirmed = { ...soonSupper, ownAnswer: "yes" as const };
  let firstPage = { ...emptyPage, items: [completed], nextCursor: completed.id };
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupsBase + "?view=past&cursor=" + completed.id) return Response.json({ ...emptyPage, items: [completed, unconfirmed] });
    return Response.json(firstPage);
  });
  await visit("/c/sunday-table/meetups?view=past");
  const load = element(".meetup-view button", HTMLButtonElement);
  load.focus();
  await interact(() => load.click());
  const row = element("#agenda-meetup-" + unconfirmed.id, HTMLAnchorElement);
  expect(document.activeElement).toBe(row);
  expect(row.textContent).toContain("Unconfirmed");
  expect(row.textContent).toContain("Going");
  expect(element("#agenda-meetup-" + completed.id, HTMLAnchorElement).textContent).not.toContain("Unconfirmed");
  firstPage = { ...firstPage, items: [{ ...completed, title: "Latest picnic" }] };
  await interact(() => window.dispatchEvent(new Event("focus")));
  await interact(() => element('button[aria-label="Refresh to see the update"]', HTMLButtonElement).click());
  expect(document.activeElement).toBe(viewLink("Past"));
});

it("moves focus past a priority already shown when loading more of the agenda", async () => {
  const priority = { ...soonSupper, proposalRevision: 1, ownRsvp: meetupFixture.ownRsvp };
  const added = listItem("00000000-0000-4000-8000-000000000025", "Next agenda row");
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=upcoming&cursor=" + oldPicnic.id) {
      return Response.json({ ...emptyPage, items: [priority, added] });
    }
    return Response.json({ ...emptyPage, items: [oldPicnic], needsReply: [priority], nextCursor: oldPicnic.id });
  });
  await visit("/c/sunday-table/meetups");
  const load = button("Load more meetups");
  expect(load).toBeDefined();
  load?.focus();
  await interact(() => load?.click());
  expect(document.activeElement).toBe(element("#agenda-meetup-" + added.id, HTMLAnchorElement));
  expect(container.querySelectorAll('main a[href$="' + priority.id + '"]')).toHaveLength(1);
});

it.each([["today", 0], ["tomorrow", 1]] as const)("uses lowercase %s in the masthead summary", async (word, daysAway) => {
  const date = new Date();
  date.setDate(date.getDate() + daysAway);
  const nextConfirmed = { ...soonSupper, status: "confirmed", startAt: date.toISOString() };
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    return Response.json({ ...emptyPage, nextConfirmed, items: [nextConfirmed] });
  });
  await visit("/c/sunday-table/meetups");
  expect(container.querySelector(".masthead")?.textContent).toContain("Next is " + word);
});

it("preloads a Meetup view on intent so choosing it makes no new request", async () => {
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=past") return Response.json({ ...emptyPage, items: [oldPicnic] });
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  await visit("/c/sunday-table/meetups");
  const past = viewLink("Past");
  await interact(() => past.focus());
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(listCalls(fetcher, "past")).toBe(1);
  const preloaded = fetcher.mock.calls.length;
  await interact(() => past.click());
  expect(container.textContent).toContain("Old picnic");
  expect(fetcher.mock.calls.length).toBe(preloaded);
});

it("never mixes older Meetup pages between views", async () => {
  const older = Promise.withResolvers<Response>();
  const olderPast = listItem("00000000-0000-4000-8000-000000000023", "Older picnic");
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=past&cursor=" + oldPicnic.id) return older.promise;
    if (url === meetupsBase + "?view=past") return Response.json({ ...emptyPage, items: [oldPicnic], nextCursor: oldPicnic.id });
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  await visit("/c/sunday-table/meetups?view=past");
  await interact(() => button("Load more meetups")?.click());
  await interact(() => viewLink("Upcoming").click());
  await interact(() => older.resolve(Response.json({ ...emptyPage, items: [olderPast] })));
  expect(container.textContent).toContain("Soon supper");
  expect(container.textContent).not.toMatch(/Old picnic|Older picnic/);
  expect(container.textContent).not.toContain("Showing the latest meetups.");
  await interact(() => viewLink("Past").click());
  expect(container.textContent).toContain("Old picnic");
  expect(container.textContent).not.toContain("Older picnic");
  expect(button("Load more meetups")?.disabled).toBe(false);
});

it("keeps the chosen Meetup view with an inline error and a retry when it fails to load", async () => {
  let fail = true;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json({ items: [] });
    if (url === meetupsBase + "?view=past") return fail ? new Response(null, { status: 500 }) : Response.json({ ...emptyPage, items: [oldPicnic] });
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  await visit("/c/sunday-table/meetups");
  await interact(() => viewLink("Past").click());
  expect(viewLink("Past").getAttribute("aria-current")).toBe("page");
  expect(container.querySelector("main h1")?.textContent).toBe("Meetups");
  expect(container.querySelector("main [role=alert]")?.textContent).toBe("We couldn’t load these meetups. Try again.");
  fail = false;
  await interact(() => button("Try again")?.click());
  expect(container.textContent).toContain("Old picnic");
  expect(container.querySelector("main [role=alert]")).toBeNull();
  expect(viewLink("Past").getAttribute("aria-current")).toBe("page");
});

it("loads Meetups again after leaving the page, changing community, or signing out", async () => {
  const fetcher = mockApi((url) => {
    if (url === "/api/me/communities") return Response.json([first, second]);
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === "/api/communities/" + second.slug) return Response.json(second);
    if (url.startsWith("/api/communities/" + second.id + "/meetups?")) return Response.json({ ...emptyPage, items: [oldPicnic] });
    if (url.endsWith("/meetup-ballots")) return Response.json({ items: [] });
    return Response.json({ ...emptyPage, items: [soonSupper] });
  });
  const app = await visit("/c/sunday-table/meetups");
  await interact(() => void app.navigate({ to: "/c/$slug/meetups", params: { slug: second.slug } }));
  expect(container.textContent).toContain("Old picnic");
  expect(container.textContent).not.toContain("Soon supper");
  await interact(() => void app.navigate({ to: "/c/$slug/meetups", params: { slug: first.slug } }));
  expect(container.textContent).toContain("Soon supper");
  expect(container.textContent).not.toContain("Old picnic");
  expect(listCalls(fetcher, "upcoming")).toBe(2);
  signOutRequest.mockResolvedValue({ error: null });
  await interact(() => element('button[aria-label="Account menu"]', HTMLButtonElement).click());
  await interact(() => element("#account-menu > button", HTMLButtonElement).click());
  expect(app.state.location.pathname).toBe("/sign-in");
  await interact(() => void app.navigate({ to: "/c/$slug/meetups", params: { slug: first.slug } }));
  expect(container.textContent).toContain("Soon supper");
  expect(listCalls(fetcher, "upcoming")).toBe(3);
});
