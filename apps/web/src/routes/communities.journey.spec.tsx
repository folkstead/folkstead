import { expect, it, vi } from "vitest";
import { currentTimeZoneName } from "@folkstead/contracts/community";
import { container, visit, interact, element, write, submit, button, first, second, mockApi } from "../journey-harness";

async function fillCreation() {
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
  await interact(() => write("[name=guidelines]", first.guidelines));
}

it("offers the guided create flow from an empty communities list", async () => {
  mockApi(() => Response.json([]));
  await visit("/communities");
  expect(container.querySelector("h1")?.textContent).toBe("Your Communities");
  expect(container.querySelector('a[href="/communities/new"]')?.textContent ?? "").toMatch(/create a community/i);
});

it("shows one filled action, a Dashboard row, and an Owner chip on owned communities only", async () => {
  mockApi(() => Response.json([first, { ...second, membership: { displayName: "North in the grove", role: "member" } }]), undefined, { communities: true });
  await visit("/communities");
  expect(container.querySelectorAll(".page-header-actions .button").length).toBe(1);
  expect(container.querySelector(".page-header-actions .button--primary")?.textContent).toBe("Create a community");
  const row = element("main .settings-list a", HTMLAnchorElement);
  expect(row.getAttribute("href")).toBe("/communities/dashboard");
  expect(document.getElementById(row.getAttribute("aria-labelledby") ?? "")?.textContent).toBe("Communities Dashboard");
  expect(document.getElementById(row.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Upcoming meetups and unread messages across your communities.");
  const cards = Array.from(container.querySelectorAll("li.community-card"));
  expect(cards.map((card) => card.classList.contains("linked-card"))).toEqual([true, true]);
  expect(cards.map((card) => card.querySelector(".chip")?.textContent ?? null)).toEqual(["Owner", null]);
  expect(cards.map((card) => card.querySelectorAll("a").length)).toEqual([1, 1]);
});

it("explains the first-run state with the one Create a community action beside it", async () => {
  mockApi(() => Response.json([]));
  await visit("/communities");
  expect(container.querySelector(".page-header-actions")).toBeNull();
  expect(container.querySelector(".settings-list")).toBeNull();
  expect(container.querySelector(".empty h2")?.textContent).toBe("No communities yet");
  const links = Array.from(container.querySelectorAll("main a")).filter((link) => link.textContent === "Create a community");
  expect(links).toHaveLength(1);
  expect(links[0]?.closest(".empty")).not.toBeNull();
});

it("reports a blank community name in plain words", async () => {
  mockApi(() => new Response(null, { status: 404 }));
  await visit("/communities/new");
  await interact(submit);
  expect(container.querySelector("#create-name-error")?.textContent).toBe("Enter a community name.");
  expect(container.querySelector("#create-name-error")?.textContent).not.toMatch(/too small|expected/i);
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
  await interact(() => button("Continue")?.click());
  expect(element("[name=guidelines]", HTMLTextAreaElement).value).toBe(first.guidelines);
  expect(element('input[value="clay"]', HTMLInputElement).checked).toBe(true);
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
  await fillCreation();
  const logo = element('input[type="file"]', HTMLInputElement);
  const file = new File(["image"], "logo.png", { type: "image/png" });
  Object.defineProperty(logo, "files", { value: [file] });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-logo");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  await interact(() => logo.dispatchEvent(new Event("change", { bubbles: true })));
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
