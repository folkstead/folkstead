import { expect, it } from "vitest";
import { container, visit, interact, element, write, first, mockApi, findUrl, visitAnother } from "../../journey-harness";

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

it("adds suggested times to Find a Time rows, then to a new row, and stops when all three are filled or already used", async () => {
  suggestedMock(() => Response.json(suggestedFixture));
  await visit(findUrl);
  const group = element("[role=group][aria-label='Suggested times']", HTMLElement);
  expect(group.textContent).toContain("From the usual times 2 of 3 members have shared.");
  expect(group.textContent).toContain("Suits 2 of 2");
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.click());
  expect(startOf("[name=localStart1]")).toMatch(/^\d{4}-\d{2}-\d{2}T18:30$/);
  expect(startOf("[name=localStart2]")).toBe("");
  expect(group.querySelector("[role=status]")?.textContent).toBe("Thursday evening added as the first time.");
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.disabled).toBe(true);
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Monday morning']")?.click());
  expect(startOf("[name=localStart2]")).toMatch(/T10:00$/);
  expect(container.querySelector("[name=localStart3]")).toBeNull();
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Add Saturday afternoon']")?.click());
  expect(startOf("[name=localStart3]")).toMatch(/T14:00$/);
  expect(group.querySelector("[role=status]")?.textContent).toBe("Saturday afternoon added as the third time.");
  expect(container.textContent).toContain("All three times are filled. Clear one to add a suggestion.");
  expect([...group.querySelectorAll("button")].every((control) => control.disabled)).toBe(true);
  await interact(() => write("[name=localStart2]", ""));
  expect(container.textContent).not.toContain("All three times are filled.");
  await interact(() => write("[name=localStart1]", "2030-06-15T10:00"));
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Add Thursday evening']")?.disabled).toBe(false);
});

it("uses a suggested time to fill the proposal's date and time and leaves it editable", async () => {
  suggestedMock(() => Response.json(suggestedFixture));
  await visit("/c/" + first.slug + "/meetups/new");
  expect(startOf("[name=localStart]")).toBe("");
  await interact(() => container.querySelector<HTMLButtonElement>("button[aria-label='Use Thursday evening']")?.click());
  expect(startOf("[name=localStart]")).toMatch(/^\d{4}-\d{2}-\d{2}T18:30$/);
  expect(container.querySelector("[role=group] [role=status]")?.textContent).toBe("Thursday evening filled in. You can change the time.");
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Use Thursday evening']")?.disabled).toBe(true);
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Use Monday morning']")?.disabled).toBe(false);
  await interact(() => write("[name=localStart]", "2030-06-15T09:15"));
  expect(startOf("[name=localStart]")).toBe("2030-06-15T09:15");
  expect(container.querySelector<HTMLButtonElement>("button[aria-label='Use Thursday evening']")?.disabled).toBe(false);
});

it("shows no suggestions in either form when nobody has shared or the request fails", async () => {
  suggestedMock(() => Response.json({ membersTotal: 2, membersShared: 0, suggestions: [] }));
  await visit(findUrl);
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  expect(container.querySelector("[name=localStart1]")).not.toBeNull();
  await visitAnother("/c/" + first.slug + "/meetups/new");
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  suggestedMock(() => new Response(null, { status: 500 }));
  await visitAnother("/c/" + first.slug + "/meetups/new");
  expect(container.querySelector("[aria-label='Suggested times']")).toBeNull();
  expect(container.querySelector("[name=localStart]")).not.toBeNull();
});
