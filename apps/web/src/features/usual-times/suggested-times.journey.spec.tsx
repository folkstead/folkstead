import { expect, it } from "vitest";
import { container, visit, interact, element, write, first, mockApi, findUrl, visitAnother, writeStart, startValue } from "../../journey-harness";

const suggestedPath = "/api/communities/" + first.id + "/suggested-times";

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
  expect(group.textContent).toContain("From the usual times 2 of 3 members have shared.");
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

it("fills the proposal's date and time from a suggestion's card, which stays chosen until the time changes", async () => {
  suggestedMock(() => Response.json(suggestedFixture));
  await visit("/c/" + first.slug + "/meetups/new");
  const card = (name: string) => Array.from(container.querySelectorAll(".suggested-card")).find((item) => item.textContent?.startsWith(name));
  const chosen = () => Array.from(container.querySelectorAll(".suggested-card[aria-pressed=true]"), (item) => item.textContent);
  expect(startValue()).toBe("T");
  expect(chosen()).toEqual([]);
  expect(card("Monday morning")?.textContent).toBe("Monday morning Suits 1 of 2");
  expect(container.textContent).toContain("From the usual times 2 of 3 members have shared.");
  await interact(() => card("Thursday evening")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  expect(startValue()).toMatch(/^\d{4}-\d{2}-\d{2}T18:30$/);
  expect(container.querySelector("[role=group] [role=status]")?.textContent).toBe("Thursday evening filled in. You can change the time.");
  expect(chosen()).toEqual(["Thursday evening Suits 2 of 2"]);
  await interact(() => card("Monday morning")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  expect(chosen()).toEqual(["Monday morning Suits 1 of 2"]);
  await interact(() => writeStart("2030-06-15T09:15"));
  expect(startValue()).toBe("2030-06-15T09:15");
  expect(chosen()).toEqual([]);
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
