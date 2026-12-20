import { expect, it, vi } from "vitest";
import type { MeetupBallotDetail, MeetupBallotSummary } from "#meetups/contracts";
import { container, visit, interact, element, write, submit, button, first, type Handler, mockApi, meetupId, meetupApi, viewerZone, meetupFixture, select, listItem, emptyPage, ballotsBase, findUrl } from "../../journey-harness";

const ballotId = "6f1e9d5c-3b7a-4c8e-9a2d-1b4f7c0e8a35";

const optionIds = ["a1111111-1111-4111-8111-111111111111", "b2222222-2222-4222-8222-222222222222", "c3333333-3333-4333-8333-333333333333"] as const;

const [optionA, optionB, optionC] = optionIds;

const ballotApi = ballotsBase + "/" + ballotId;

const ballotUrl = "/c/" + first.slug + "/meetups/ballots/" + ballotId;

const ballotFixture: MeetupBallotDetail = {
  id: ballotId, title: "Garden supper", description: "Pick every evening that works.", mode: "hybrid", state: "open",
  durationMinutes: 90, planningZone: "America/Los_Angeles", organizerDisplayName: "North at the table", version: 1, meetupId: null,
  options: optionIds.map((id, index) => ({ id, startAt: `2030-06-${15 + index}T17:00:00.000Z`, votable: true, total: null })),
  ownResponse: { optionIds: [], version: 0 }, canVote: true, canConvert: false, canCancel: false,
};

const organizerFixture: MeetupBallotDetail = {
  ...ballotFixture, canVote: false, canConvert: true, canCancel: true,
  options: ballotFixture.options.map((option, index) => ({ ...option, total: [3, 0, 1][index] ?? 0 })),
};

const ballotSummary = (id: string, title: string, ownOptionIds: string[]): MeetupBallotSummary => ({
  id, title, mode: "hybrid", state: "open", durationMinutes: 90, planningZone: "America/Los_Angeles",
  organizerDisplayName: "North at the table", ownOptionIds, canVote: true, options: ballotFixture.options.map(({ id: optionId, startAt, votable }) => ({ id: optionId, startAt, votable })),
});

function ballotBoxes() {
  return Array.from(container.querySelectorAll('input[type="checkbox"][name="optionIds"]')).filter((box) => box instanceof HTMLInputElement);
}

function alertTexts() {
  return Array.from(container.querySelectorAll("main [role=alert]"), (item) => item.textContent);
}

async function chooseLosAngeles() {
  await interact(() => element(".meetup-row", HTMLButtonElement).click());
  await interact(() => Array.from(document.querySelectorAll<HTMLButtonElement>("dialog .sheet-rows button"))
    .find((control) => control.textContent?.startsWith("Los Angeles"))?.click());
  expect(container.querySelector(".meetup-row")?.textContent).toContain("Los Angeles");
}

function writeTime(position: number, date: string, time: string) {
  write(`[name=date${position}]`, date);
  write(`[name=time${position}]`, time);
}

function ballotWrites(fetcher: ReturnType<typeof mockApi>, path: string) {
  return fetcher.mock.calls.filter(([url, init]) => url === path && init?.method !== undefined && init.method !== "GET").map(([, init]) => init);
}

function ballotMock(detail: () => MeetupBallotDetail, writes: Handler = () => Response.json({ id: ballotId, meetupId: null })) {
  return mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotApi) return Response.json(detail());
    if (url.startsWith(ballotApi + "/") || (url === ballotsBase && options?.method === "POST")) return writes(url, options);
    if (url === meetupApi) return Response.json(meetupFixture);
    return new Response(null, { status: 404 });
  });
}

it("offers Find a Time beside Propose a meetup without a second header action", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : Response.json({ ...emptyPage, items: [] }));
  await visit("/c/sunday-table/meetups");
  const link = element('a[href="' + findUrl + '"]', HTMLAnchorElement);
  expect(link.textContent).toBe("Find a Time");
  expect(link.classList.contains("button--secondary")).toBe(true);
  expect(container.querySelectorAll("main .button--primary")).toHaveLength(1);
});

it("reports every Find a Time problem at once, preserves input, and requires a choice for a repeated wall time", async () => {
  const fetcher = ballotMock(() => ballotFixture);
  await visit(findUrl);
  expect(container.querySelector("h1")?.textContent).toBe("Find a Time");
  expect(Array.from(container.querySelectorAll("form legend"), (legend) => legend.textContent)).toEqual(expect.arrayContaining(["First time", "Second time"]));
  expect(container.querySelector("[name=date3]")).toBeNull();
  expect(container.querySelector("[name=location]")).toBeNull();
  expect(container.querySelector("[name=meetingUrl]")).toBeNull();
  await chooseLosAngeles();
  await interact(() => {
    writeTime(1, "2020-01-01", "10:00");
    writeTime(2, "2030-03-10", "02:30");
  });
  await interact(submit);
  expect(alertTexts()).toEqual(expect.arrayContaining(["Enter a title.", "Choose a future time.", "This time does not exist on this date in this time zone. Choose another time."]));
  expect(element("[name=date1]", HTMLInputElement).value).toBe("2020-01-01");
  expect(element("[name=time1]", HTMLInputElement).value).toBe("10:00");
  expect(element("[name=time2]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  await interact(() => {
    write("[name=title]", ballotFixture.title);
    writeTime(1, "2030-06-15", "10:00");
    writeTime(2, "2030-06-15", "10:00");
  });
  await interact(submit);
  expect(alertTexts()).toContain("Choose a different time for each option.");
  expect(document.activeElement).toBe(element("[name=time2]", HTMLInputElement));
  expect(document.activeElement?.getAttribute("aria-invalid")).toBe("true");
  await interact(() => writeTime(2, "2030-11-03", "01:30"));
  const choice = element("[name=utcOffsetMinutes2]", HTMLSelectElement);
  expect(Array.from(choice.options, (option) => option.textContent)).toEqual(["Choose a time", "Earlier (UTC−07:00)", "Later (UTC−08:00)"]);
  await interact(submit);
  expect(choice.getAttribute("aria-invalid")).toBe("true");
  expect(ballotWrites(fetcher, ballotsBase)).toHaveLength(0);
  await interact(() => select("utcOffsetMinutes2", "-480"));
  await interact(submit);
  expect(ballotWrites(fetcher, ballotsBase)[0]?.body).toContain('"options":[{"localStart":"2030-06-15T10:00","utcOffsetMinutes":-420},{"localStart":"2030-11-03T01:30","utcOffsetMinutes":-480}]');
});

it("marks and focuses the missing half of a date and time", async () => {
  ballotMock(() => ballotFixture);
  await visit(findUrl);
  await interact(() => {
    write("[name=title]", ballotFixture.title);
    writeTime(1, "", "10:00");
    writeTime(2, "", "");
  });
  await interact(submit);
  expect(document.activeElement).toBe(element("[name=date1]", HTMLInputElement));
  expect(element("[name=date2]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  expect(element("[name=time2]", HTMLInputElement).getAttribute("aria-invalid")).toBeNull();
  await interact(() => {
    writeTime(1, "2030-06-15", "10:00");
    writeTime(2, "2030-06-16", "");
  });
  await interact(submit);
  expect(document.activeElement).toBe(element("[name=time2]", HTMLInputElement));
  expect(element("[name=time2]", HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
});

it("shares a three-time ballot, explains privacy and join details, and opens the ballot", async () => {
  const fetcher = ballotMock(() => ballotFixture);
  const app = await visit(findUrl);
  await interact(() => button("Add a third time")?.click());
  expect(element("[name=date3]", HTMLInputElement)).toBeDefined();
  expect(button("Add a third time")).toBeUndefined();
  await interact(() => button("Remove third time")?.click());
  expect(container.querySelector("[name=date3]")).toBeNull();
  await interact(() => button("Add a third time")?.click());
  await chooseLosAngeles();
  await interact(() => {
    write("[name=title]", ballotFixture.title);
    write("[name=description]", ballotFixture.description);
    button("1½ hr")?.click();
    writeTime(1, "2030-06-15", "10:00");
    writeTime(2, "2030-06-16", "10:00");
    writeTime(3, "2030-06-17", "10:00");
    button("Both")?.click();
  });
  expect(container.textContent).toMatch(/location and meeting link are entered when a time is chosen/i);
  expect(container.textContent).toMatch(/how many members can make each time, not who chose it/i);
  expect(container.textContent).toMatch(/small group/i);
  await interact(submit);
  const [request] = ballotWrites(fetcher, ballotsBase);
  expect(request?.method).toBe("POST");
  expect(request?.body).toContain('"title":"Garden supper"');
  expect(request?.body).toContain('"durationMinutes":90');
  expect(request?.body).toContain('"mode":"hybrid"');
  expect(request?.body).toContain('"options":[{"localStart":"2030-06-15T10:00","utcOffsetMinutes":-420},{"localStart":"2030-06-16T10:00","utcOffsetMinutes":-420},{"localStart":"2030-06-17T10:00","utcOffsetMinutes":-420}]');
  expect(request?.body).not.toContain("location");
  expect(new Headers(request?.headers).get("idempotency-key")).toMatch(/^[a-f0-9-]{36}$/);
  expect(app.state.location.pathname).toBe(ballotUrl.split("?")[0]);
  expect(container.querySelector("h1")?.textContent).toBe("Garden supper");
  expect(container.querySelector(".toast")?.textContent).toBe("Times shared.");
});

it("shows server time errors beside the times, keeps the input, and retries a lost response with the same key", async () => {
  let attempt = 0;
  const fetcher = ballotMock(() => ballotFixture, () => {
    attempt++;
    if (attempt === 1) return Response.json({ code: "INVALID_INPUT", fieldErrors: { options: ["Choose future start times."] } }, { status: 400 });
    if (attempt === 2) throw new TypeError("Response lost");
    return Response.json({ id: ballotId, meetupId: null });
  });
  await visit(findUrl);
  await chooseLosAngeles();
  await interact(() => {
    write("[name=title]", ballotFixture.title);
    writeTime(1, "2030-06-15", "10:00");
    writeTime(2, "2030-06-16", "10:00");
  });
  await interact(submit);
  expect(container.querySelector('[data-testid="ballot-times"] [role=alert]')?.textContent).toBe("Choose future start times.");
  expect(document.activeElement).toBe(element("[name=date1]", HTMLInputElement));
  expect(element("[name=title]", HTMLInputElement).value).toBe(ballotFixture.title);
  await interact(submit);
  expect(container.textContent).toMatch(/save may have gone through/i);
  expect(element("[name=date2]", HTMLInputElement).value).toBe("2030-06-16");
  expect(element("[name=time2]", HTMLInputElement).value).toBe("10:00");
  await interact(submit);
  const calls = ballotWrites(fetcher, ballotsBase);
  expect(calls).toHaveLength(3);
  expect(calls[2]?.body).toBe(calls[1]?.body);
  expect(new Headers(calls[2]?.headers).get("idempotency-key")).toBe(new Headers(calls[1]?.headers).get("idempotency-key"));
});

it("lets a member select, revise and clear times with the response version", async () => {
  let detail = ballotFixture;
  const fetcher = ballotMock(() => detail);
  await visit(ballotUrl);
  expect(container.querySelector("h1")?.textContent).toBe("Garden supper");
  expect(container.querySelector(".chip")?.textContent).toBe("Open");
  expect(container.querySelector("fieldset legend")?.textContent).toBe("Which times work for you?");
  expect(ballotBoxes()).toHaveLength(3);
  expect(container.textContent).not.toMatch(/members? can make this|No one yet/);
  const optionText = container.querySelector("[data-testid=ballot-option]")?.textContent ?? "";
  expect(optionText).not.toContain("Planning time in");
  expect(optionText).not.toContain(viewerZone());
  expect(optionText).not.toContain("America/Los_Angeles");
  expect(button("Save my times")?.disabled).toBe(true);
  expect(button("Clear my times")).toBeUndefined();
  await interact(() => { ballotBoxes()[0]?.click(); ballotBoxes()[2]?.click(); });
  detail = { ...detail, ownResponse: { optionIds: [optionA, optionC], version: 1 } };
  await interact(() => button("Save my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[0]?.body).toBe(JSON.stringify({ optionIds: [optionA, optionC], expectedVersion: 0 }));
  expect(ballotWrites(fetcher, ballotApi + "/response")[0]?.method).toBe("PUT");
  expect(container.querySelector(".toast")?.textContent).toBe("Times saved.");
  expect(ballotBoxes().map((box) => box.checked)).toEqual([true, false, true]);
  expect(container.textContent).toContain("You chose 2 times.");
  await interact(() => { ballotBoxes()[2]?.click(); ballotBoxes()[1]?.click(); });
  detail = { ...detail, ownResponse: { optionIds: [optionA, optionB], version: 2 } };
  await interact(() => button("Save my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[1]?.body).toBe(JSON.stringify({ optionIds: [optionA, optionB], expectedVersion: 1 }));
  detail = { ...detail, ownResponse: { optionIds: [], version: 3 } };
  await interact(() => button("Clear my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[2]?.body).toBe(JSON.stringify({ optionIds: [], expectedVersion: 2 }));
  expect(container.querySelector(".toast")?.textContent).toBe("Times cleared.");
  expect(ballotBoxes().map((box) => box.checked)).toEqual([false, false, false]);
});

it("disables a time that has passed and saves only times that can still be chosen", async () => {
  const past = { ...ballotFixture, ownResponse: { optionIds: [optionA, optionB], version: 4 },
    options: ballotFixture.options.map((option, index) => index === 0 ? { ...option, votable: false } : option) };
  const fetcher = ballotMock(() => past);
  await visit(ballotUrl);
  expect(ballotBoxes().map((box) => box.disabled)).toEqual([true, false, false]);
  expect(container.textContent).toContain("This time has passed");
  await interact(() => ballotBoxes()[2]?.click());
  expect(container.querySelector('.tray[aria-label="Save your times"]')?.textContent).toContain("2 times selected");
  await interact(() => button("Save my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[0]?.body).toBe(JSON.stringify({ optionIds: [optionB, optionC], expectedVersion: 4 }));
});

it("keeps a member's selection when their response changed elsewhere and saves against the refreshed version", async () => {
  let detail = ballotFixture;
  let attempts = 0;
  const fetcher = ballotMock(() => detail, () => {
    attempts++;
    return attempts === 1 ? Response.json({ code: "MEETUP_BALLOT_STALE" }, { status: 409 }) : Response.json({ id: ballotId, meetupId: null });
  });
  await visit(ballotUrl);
  await interact(() => ballotBoxes()[0]?.click());
  detail = { ...detail, ownResponse: { optionIds: [optionB], version: 3 } };
  await interact(() => button("Save my times")?.click());
  expect(container.querySelector('.tray[aria-label="Save your times"] [role="alert"]')?.textContent).toMatch(/save again/i);
  expect(fetcher.mock.calls.filter(([url, init]) => url === ballotApi && init?.method === undefined).length).toBeGreaterThanOrEqual(2);
  expect(ballotBoxes().map((box) => box.checked)).toEqual([true, false, false]);
  expect(button("Save my times")?.disabled).toBe(false);
  await interact(() => button("Save my times")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/response")[1]?.body).toBe(JSON.stringify({ optionIds: [optionA], expectedVersion: 3 }));
});

it("shows the organizer per-option totals and no checkboxes, and members no totals", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : url === ballotApi ? Response.json(organizerFixture) : new Response(null, { status: 404 }));
  await visit(ballotUrl);
  expect(ballotBoxes()).toHaveLength(0);
  expect(container.querySelector("fieldset")).toBeNull();
  const rows = Array.from(container.querySelectorAll("[data-testid=ballot-option]"), (row) => row.textContent ?? "");
  expect(rows[0]).toContain("3 members can make this");
  expect(rows[1]).toContain("No one yet");
  expect(rows[2]).toContain("1 member can make this");
  expect(container.textContent).toMatch(/not who chose it/i);
  expect(Array.from(container.querySelectorAll("button"), (item) => item.textContent).filter((text) => text === "Choose this time")).toHaveLength(3);
  expect(container.textContent).toContain("Garden supper");
  expect(container.textContent).toContain("90 minutes");
});

it("offers Choose this time only for times still ahead", async () => {
  const detail = { ...organizerFixture, options: organizerFixture.options.map((option, index) => index === 0 ? { ...option, votable: false } : option) };
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : url === ballotApi ? Response.json(detail) : new Response(null, { status: 404 }));
  await visit(ballotUrl);
  expect(Array.from(container.querySelectorAll("button"), (item) => item.textContent).filter((text) => text === "Choose this time")).toHaveLength(2);
});

it.each([
  ["hybrid", true, true],
  ["in-person", true, false],
  ["online", false, true],
] as const)("converts a %s ballot with inline validation and navigates to the new Meetup", async (mode, location, meetingUrl) => {
  const detail = { ...organizerFixture, mode };
  let attempt = 0;
  const fetcher = ballotMock(() => detail, () => {
    attempt++;
    return attempt === 1 && meetingUrl
      ? Response.json({ code: "INVALID_INPUT", fieldErrors: { meetingUrl: ["Enter an HTTPS meeting link without credentials."] } }, { status: 400 })
      : Response.json({ id: ballotId, meetupId });
  });
  const app = await visit(ballotUrl);
  await interact(() => Array.from(container.querySelectorAll("button")).filter((item) => item.textContent === "Choose this time")[1]?.click());
  const section = element("[data-testid=ballot-convert]", HTMLElement);
  expect(section.closest("[role=dialog]")).toBeNull();
  expect(section.textContent).toMatch(/asked to RSVP again/i);
  expect(section.textContent).toMatch(/closes this ballot/i);
  expect(Array.from(section.querySelectorAll("button"), (item) => item.textContent)).toEqual(["Propose meetup", "Cancel"]);
  expect(section.querySelector("[name=location]") !== null).toBe(location);
  expect(section.querySelector("[name=meetingUrl]") !== null).toBe(meetingUrl);
  await interact(submit);
  expect(ballotWrites(fetcher, ballotApi + "/convert")).toHaveLength(0);
  expect(section.querySelectorAll("[role=alert]").length).toBeGreaterThanOrEqual(1);
  if (meetingUrl) {
    await interact(() => {
      if (location) write("[name=location]", "Garden gate");
      write("[name=meetingUrl]", "http://example.test/room");
    });
    await interact(submit);
    expect(ballotWrites(fetcher, ballotApi + "/convert")).toHaveLength(0);
    expect(section.querySelector("[name=meetingUrl]")?.getAttribute("aria-invalid")).toBe("true");
    expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("http://example.test/room");
    await interact(() => write("[name=meetingUrl]", "https://example.test/room"));
    await interact(submit);
    // The server's field error appears inline and the input is kept.
    expect(ballotWrites(fetcher, ballotApi + "/convert")).toHaveLength(1);
    expect(section.textContent).toContain("Enter an HTTPS meeting link without credentials.");
    expect(element("[name=meetingUrl]", HTMLInputElement).value).toBe("https://example.test/room");
    if (location) expect(element("[name=location]", HTMLInputElement).value).toBe("Garden gate");
  } else {
    await interact(() => write("[name=location]", "Garden gate"));
  }
  await interact(submit);
  const sent = ballotWrites(fetcher, ballotApi + "/convert").at(-1)?.body;
  const body = typeof sent === "string" ? sent : "";
  expect(body).toContain('"optionId":"' + optionB + '"');
  expect(body).toContain('"expectedVersion":1');
  expect(body).toContain(location ? '"location":"Garden gate"' : '"location":""');
  expect(body).toContain(meetingUrl ? '"meetingUrl":"https://example.test/room"' : '"meetingUrl":""');
  expect(app.state.location.pathname).toBe("/c/" + first.slug + "/meetups/" + meetupId);
  expect(container.querySelector("h1")?.textContent).toBe(meetupFixture.title);
  expect(container.querySelector(".toast")?.textContent).toBe("Meetup proposed.");
});

it("closes the inline choose section without sending anything", async () => {
  const fetcher = ballotMock(() => organizerFixture);
  await visit(ballotUrl);
  await interact(() => button("Choose this time")?.click());
  expect(container.querySelector("[data-testid=ballot-convert]")).not.toBeNull();
  await interact(() => button("Cancel")?.click());
  expect(container.querySelector("[data-testid=ballot-convert]")).toBeNull();
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
});

it("asks before cancelling a ballot and cancels with the ballot version", async () => {
  let detail = organizerFixture;
  const fetcher = ballotMock(() => detail);
  await visit(ballotUrl);
  expect(button("Cancel ballot")?.classList.contains("button--danger")).toBe(true);
  await interact(() => button("Cancel ballot")?.click());
  const confirmation = element('.notice[data-tone="danger"]', HTMLElement);
  expect(confirmation.textContent).toContain("Cancel this ballot?");
  expect(Array.from(confirmation.querySelectorAll("button"), (item) => item.textContent)).toEqual(["Yes, cancel ballot", "Keep ballot"]);
  await interact(() => button("Keep ballot")?.click());
  expect(container.querySelector(".notice")).toBeNull();
  await interact(() => button("Cancel ballot")?.click());
  detail = { ...detail, state: "cancelled", canConvert: false, canCancel: false };
  await interact(() => button("Yes, cancel ballot")?.click());
  expect(ballotWrites(fetcher, ballotApi + "/cancel")[0]?.body).toBe('{"expectedVersion":1}');
  expect(container.querySelector(".toast")?.textContent).toBe("Ballot cancelled.");
  expect(container.querySelector(".chip")?.textContent).toBe("Cancelled");
  expect(button("Cancel ballot")).toBeUndefined();
});

it("shows an owner who is not the organizer the voting form and the cancel control only", async () => {
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : url === ballotApi ? Response.json({ ...ballotFixture, canCancel: true }) : new Response(null, { status: 404 }));
  await visit(ballotUrl);
  expect(ballotBoxes()).toHaveLength(3);
  expect(button("Cancel ballot")).toBeDefined();
  expect(button("Choose this time")).toBeUndefined();
  expect(container.textContent).not.toMatch(/members? can make this|No one yet/);
});

it.each([
  ["converted", "Time chosen", "View meetup", "/c/" + first.slug + "/meetups/" + meetupId],
  ["cancelled", "Cancelled", "Find a time", findUrl],
  ["expired", "Closed", "Find a time", findUrl],
] as const)("presents a %s ballot without voting or conversion controls", async (state, chip, linkText, href) => {
  const detail: MeetupBallotDetail = {
    ...ballotFixture, state, meetupId: state === "converted" ? meetupId : null, canVote: false,
    ownResponse: { optionIds: [optionA], version: 1 }, options: ballotFixture.options.map((option) => ({ ...option, votable: false })),
  };
  mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : url === ballotApi ? Response.json(detail) : new Response(null, { status: 404 }));
  await visit(ballotUrl);
  expect(container.querySelector(".chip")?.textContent).toBe(chip);
  expect(ballotBoxes()).toHaveLength(0);
  expect(button("Save my times")).toBeUndefined();
  expect(button("Choose this time")).toBeUndefined();
  expect(container.querySelector('main a[href="' + href + '"]')?.textContent).toBe(linkText);
  expect(container.querySelector("[data-testid=ballot-option]")?.textContent).toContain("You chose this time");
});

it.each([
  ["missing", ballotUrl, true],
  ["malformed", "/c/" + first.slug + "/meetups/ballots/not-an-id", false],
])("shows the unavailable page for a %s ballot", async (_name, path, asksApi) => {
  const fetcher = mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : new Response(JSON.stringify({ code: "MEETUP_BALLOT_NOT_FOUND" }), { status: 404 }));
  await visit(path);
  expect(container.querySelector("main h1")?.textContent).toBe("This page is unavailable.");
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("/meetup-ballots/"))).toBe(asksApi);
});

it("lists open ballots above upcoming meetups and hides the section when there are none", async () => {
  const otherId = "7a2f0e6d-4c8b-4d9f-8b3e-2c5a8d1f9b46";
  let ballots = { items: [ballotSummary(ballotId, "Garden supper", [optionA, optionB]), ballotSummary(otherId, "Book swap", [])] };
  const fetcher = mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return Response.json(ballots);
    return Response.json({ ...emptyPage, items: [listItem("00000000-0000-4000-8000-000000000011", "Plain meetup")] });
  });
  await visit("/c/sunday-table/meetups");
  const section = element('section[aria-labelledby="finding-a-time-heading"]', HTMLElement);
  expect(section.querySelector("h2")?.textContent).toBe("Choosing a Time");
  const rows = Array.from(section.querySelectorAll("li"));
  expect(rows).toHaveLength(2);
  expect(rows[0]?.querySelector("a")?.getAttribute("href")).toBe(ballotUrl);
  expect(rows[0]?.textContent).toContain("Garden supper");
  expect(rows[0]?.textContent).toContain("North at the table");
  expect(rows[0]?.textContent).toContain("3 times");
  expect(rows[0]?.querySelector(".chip")).toBeNull();
  expect(rows[1]?.querySelector(".chip")?.textContent).toBe("Choose ");
  const heading = container.querySelector("#chronological-heading");
  expect((section.compareDocumentPosition(heading ?? container)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  ballots = { items: [] };
  await interact(() => button("Refresh")?.click());
  expect(container.querySelector('section[aria-labelledby="finding-a-time-heading"]')).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => url === ballotsBase).length).toBeGreaterThanOrEqual(2);
});

it("keeps the Meetups list when the ballot list fails and retries only that section", async () => {
  let fail = true;
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === ballotsBase) return fail ? new Response(null, { status: 500 }) : Response.json({ items: [ballotSummary(ballotId, "Garden supper", [])] });
    return Response.json({ ...emptyPage, items: [listItem("00000000-0000-4000-8000-000000000012", "Plain meetup")] });
  });
  await visit("/c/sunday-table/meetups");
  expect(container.textContent).toContain("Plain meetup");
  const section = element('section[aria-labelledby="finding-a-time-heading"]', HTMLElement);
  expect(section.querySelector("[role=alert]")?.textContent).toMatch(/couldn’t load/i);
  fail = false;
  const retry = element('section[aria-labelledby="finding-a-time-heading"] button', HTMLButtonElement);
  retry.focus();
  await interact(() => retry.click());
  expect(container.textContent).toContain("Garden supper");
  expect(container.querySelector('section[aria-labelledby="finding-a-time-heading"] [role=alert]')).toBeNull();
  expect(document.activeElement).toBe(section.querySelector("h2"));
});

it("does not load ballots for the past view", async () => {
  const fetcher = mockApi((url) => url === "/api/communities/" + first.slug ? Response.json(first) : Response.json(emptyPage));
  await visit("/c/sunday-table/meetups?view=past");
  expect(fetcher.mock.calls.some(([url]) => url === ballotsBase)).toBe(false);
  expect(container.querySelector('section[aria-labelledby="finding-a-time-heading"]')).toBeNull();
});

it("drops a malformed ballot destination after sign-in", async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))));
  await visit("/c/sunday-table/meetups/ballots/not-an-id");
  const signupLink = container.querySelector('a[href^="/sign-up"]');
  expect(new URL(signupLink?.getAttribute("href") ?? "", location.origin).searchParams.get("next")).toBeNull();
});
