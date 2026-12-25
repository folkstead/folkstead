import { expect, it } from "vitest";
import { chooseZone, container, visit, interact, element, write, first, mockApi, findUrl, visitAnother, writeStart, startValue, meetupApi, meetupFixture, meetupId } from "../../journey-harness";

const suggestedPath = "/api/communities/" + first.id + "/suggested-times";

function requestWindow(options?: RequestInit): unknown {
  if (typeof options?.body !== "string") throw new Error("Expected a JSON window");
  return JSON.parse(options.body);
}

const suggestedFixture = {
  membersTotal: 3, membersShared: 2,
  suggestions: [{ day: "thu", part: "evening", suits: 2 }, { day: "mon", part: "morning", suits: 1 }, { day: "sat", part: "afternoon", suits: 1 }],
};

function suggestedMock(suggested: () => Response) {
  return mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === suggestedPath) return suggested();
    return new Response(null, { status: 404 });
  });
}

const startOf = (selector: string) => element(selector, HTMLInputElement).value;
const ballotStart = (position: number) => [startOf(`[name=date${position}]`), startOf(`[name=time${position}]`)].join("T");

it("adds suggested times to Find a Time rows, then to a new row, and stops when all three are filled or already used", async () => {
  suggestedMock(() => Response.json(suggestedFixture));
  await visit(findUrl);
  const group = element("[role=group][aria-label='Suggested times']", HTMLElement);
  expect(group.textContent).toContain("2 of 3 members shared their usual times.");
  expect(group.textContent).toContain("Suits 2 of 2");
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.click());
  expect(ballotStart(1)).toMatch(/^\d{4}-\d{2}-\d{2}T18:30$/);
  expect(ballotStart(2)).toBe("T");
  expect(group.querySelector("[role=status]")?.textContent).toBe("Thursday evening added as the first time.");
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.disabled).toBe(true);
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Monday morning']")?.click());
  expect(ballotStart(2)).toMatch(/T10:00$/);
  expect(container.querySelector("[name=date3]")).toBeNull();
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Saturday afternoon']")?.click());
  expect(ballotStart(3)).toMatch(/T14:00$/);
  expect(group.querySelector("[role=status]")?.textContent).toBe("Saturday afternoon added as the third time.");
  expect(container.textContent).toContain("All three times are filled. Clear one to add a suggestion.");
  expect([...group.querySelectorAll("button")].every((control) => control.disabled)).toBe(true);
  await interact(() => { write("[name=date2]", ""); write("[name=time2]", ""); });
  expect(container.textContent).not.toContain("All three times are filled.");
  await interact(() => { write("[name=date1]", "2030-06-15"); write("[name=time1]", "10:00"); });
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.disabled).toBe(false);
});

it("keeps the day part selected through refinements and ignores superseded whole-meetup counts", async () => {
  const requests: unknown[] = [];
  const delayed = Promise.withResolvers<Response>();
  const result = (suits: number) => Response.json({ membersTotal: 3, membersShared: 2, membersKnown: 1, suits });
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === suggestedPath) return Response.json(suggestedFixture);
    if (url === suggestedPath + "/window") {
      requests.push(requestWindow(options));
      return requests.length === 1 ? delayed.promise : result(0);
    }
    return new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/new");
  const card = () => element('input[type=radio][value="mon-morning"]', HTMLInputElement);
  expect(startValue()).toBe("T");
  expect(container.textContent).toContain("Suggestions come from the usual times 2 of 3 members shared.");
  await interact(() => card().click());
  const picked = startValue();
  expect(picked).toMatch(/^\d{4}-\d{2}-\d{2}T10:00$/);
  expect(requests).toEqual([{ startAt: picked + ":00.000Z", durationMinutes: 60 }]);
  await interact(() => Array.from(container.querySelectorAll("button")).find((item) => item.textContent === "11:30 AM")?.click());
  expect(startValue()).toBe(picked.slice(0, 11) + "11:30");
  expect(card().checked).toBe(true);
  expect(container.textContent).toContain("Suits 0 of 1 member");
  await interact(() => delayed.resolve(result(1)));
  expect(container.textContent).toContain("Suits 0 of 1 member");
  await interact(() => write("[name=time]", "10:00"));
  expect(requests[2]).toEqual(requests[0]);
  await interact(() => write("[name=time]", "12:00"));
  expect(card().checked).toBe(false);
  await interact(() => write("[name=time]", ""));
  expect(container.textContent).not.toContain("Suits 0 of 1 member");
});

it("waits for an unambiguous start, refreshes on zone changes and leaves manual entry usable on errors", async () => {
  const requests: unknown[] = [];
  mockApi((url, options) => {
    if (url === "/api/communities/" + first.slug) return Response.json({ ...first, timeZone: "America/Los_Angeles" });
    if (url === suggestedPath + "/window") requests.push(requestWindow(options));
    return new Response(null, { status: 500 });
  });
  await visit("/c/" + first.slug + "/meetups/new");
  await interact(() => writeStart("2027-03-14T02:30"));
  await interact(() => write("[name=time]", ""));
  await interact(() => writeStart("2027-11-07T01:30"));
  expect(requests).toEqual([]);
  const fold = element("[name=utcOffsetMinutes]", HTMLSelectElement);
  for (const offset of ["-420", "-480"]) await interact(() => {
    fold.value = offset;
    fold.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await chooseZone("New York");
  expect(requests).toHaveLength(2);
  await interact(() => write("[name=time]", "03:30"));
  expect(requests).toEqual([
    { startAt: "2027-11-07T08:30:00.000Z", durationMinutes: 60 },
    { startAt: "2027-11-07T09:30:00.000Z", durationMinutes: 60 },
    { startAt: "2027-11-07T08:30:00.000Z", durationMinutes: 60 },
  ]);
  expect(container.textContent).toContain("Availability unavailable");
  expect(startValue()).toBe("2027-11-07T03:30");
});

it("shows no suggestions in either form when nobody has shared or the request fails", async () => {
  suggestedMock(() => Response.json({ membersTotal: 2, membersShared: 0, suggestions: [] }));
  await visit(findUrl);
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  expect(container.querySelector("[name=date1]")).not.toBeNull();
  await visitAnother("/c/" + first.slug + "/meetups/new");
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  suggestedMock(() => new Response(null, { status: 500 }));
  await visitAnother("/c/" + first.slug + "/meetups/new");
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  expect(container.querySelector("[name=date]")).not.toBeNull();
});

it("asks once when the read with the route fails, so no late answer can move the fields", async () => {
  const reads: string[] = [];
  suggestedMock(() => {
    reads.push("read");
    return reads.length === 1 ? new Response(null, { status: 500 }) : Response.json(suggestedFixture);
  });
  await visit("/c/" + first.slug + "/meetups/new");
  expect(reads).toHaveLength(1);
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  await interact(() => writeStart("2030-06-15T10:00"));
  expect(startValue()).toBe("2030-06-15T10:00");
});

it("reads suggested times itself on Edit Meetup, whose route does not", async () => {
  mockApi((url) => {
    if (url === "/api/communities/" + first.slug) return Response.json(first);
    if (url === meetupApi) return Response.json(meetupFixture);
    if (url === suggestedPath) return Response.json(suggestedFixture);
    return new Response(null, { status: 404 });
  });
  await visit("/c/" + first.slug + "/meetups/" + meetupId + "/edit");
  expect(container.textContent).toContain("Suggestions come from the usual times 2 of 3 members shared.");
});
