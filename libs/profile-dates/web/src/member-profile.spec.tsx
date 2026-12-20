import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import { ProfileDateEditor } from "./profile-date-editor";
import { SharedProfile } from "./shared-profile";

const community: Community = {
  id: "10000000-0000-4000-8000-000000000001", slug: "grove", name: "The Grove",
  purpose: "A place to gather", guidelines: "Be kind", theme: "grove", timeZone: "UTC", hasLogo: false, features: ["members-directory"],
  membership: { displayName: "Rae", role: "member" },
};
const membershipId = "10000000-0000-4000-8000-000000000002";
const birthdayId = "10000000-0000-4000-8000-000000000003";
const sectionId = "10000000-0000-4000-8000-000000000004";
const subsectionId = "10000000-0000-4000-8000-000000000005";
const birthday = { id: birthdayId, name: "Birthday", type: "date" as const, format: "month-day" as const, value: "01-01" };
const birthdayField = { ...birthday, helpText: "", required: false, shared: true, version: 1, sharing: "member-chooses" as const, recipients: [] };
const groupedLayout = {
  sections: [{ id: sectionId, name: "Celebrations", icon: "cake" as const, fieldIds: [],
    subsections: [{ id: subsectionId, name: "Personal dates", fieldIds: [birthdayId] }] }],
};
const selfProfile = {
  revision: 1, membershipId, displayName: "Rae", photoVersion: null, fields: [birthdayField],
  layout: groupedLayout, inactiveEntries: [], celebration: null,
};

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function button(label: string) {
  if (label.startsWith("Save ")) {
    const submit = container.querySelector<HTMLButtonElement>(`form[aria-label="${label.slice(5)}"] button[type=submit]`);
    if (!submit) throw new Error("Missing save for " + label);
    return submit;
  }
  const control = [...container.querySelectorAll("button")].find((element) => element.textContent === label);
  if (!control) throw new Error("Missing button " + label);
  return control;
}

function audience(name: string, value?: string) {
  const radio = container.querySelector<HTMLInputElement>(`form[aria-label="${name}"] input[type=radio]${value ? '[value="' + value + '"]' : ":checked"}`);
  if (!radio) throw new Error("Missing audience");
  return radio;
}

function select(label: string) {
  const control = [...container.querySelectorAll("select")].find((element) => element.labels?.[0]?.textContent === label);
  if (!control) throw new Error("Missing select " + label);
  return control;
}

function choose(control: HTMLSelectElement, value: string) {
  act(() => {
    control.value = value;
    control.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function click(label: string) {
  return act(() => {
    button(label).click();
    return Promise.resolve();
  });
}

it("keeps a leap-day draft after a conflict and asks for fresh sharing consent before saving it", async () => {
  const newVersion = { ...selfProfile, revision: 2, fields: [{ ...birthdayField, value: "01-02", version: 2 }] };
  const requests: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_path, init) => {
    if (init?.method === "PUT") {
      requests.push(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
      if (requests.length === 1) return Promise.resolve(Response.json({ code: "PROFILE_DATE_ENTRY_STALE" }, { status: 409 }));
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(Response.json(requests.length === 1 ? newVersion : {
      ...newVersion, fields: [{ ...birthdayField, value: "02-29", version: 3, shared: false }],
    }));
  }));
  act(() => root.render(<ProfileDateEditor community={community} initial={selfProfile} />));
  expect([...container.querySelectorAll("h1, h2, h3")].map((heading) => [heading.tagName, heading.textContent])).toEqual([
    ["H1", "Edit Profile"], ["H2", "Celebrations"], ["H3", "Personal dates"],
  ]);
  act(() => container.querySelector<HTMLButtonElement>(".profile-toggle")?.click());
  expect(audience("Birthday").value).toBe("community");
  choose(select("Birthday month"), "02");
  choose(select("Birthday day"), "29");
  expect(audience("Birthday").value).toBe("only-me");
  act(() => audience("Birthday", "community").click());
  expect(audience("Birthday").value).toBe("community");

  await click("Save Birthday");
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/refresh/i);
  expect(button("Save Birthday").disabled).toBe(true);
  expect(select("Birthday day").value).toBe("29");

  await click("Refresh");
  expect(button("Save Birthday").disabled).toBe(true);
  expect(container.textContent).toContain("January 2");
  act(() => button("Use latest version with my draft").click());
  expect(select("Birthday month").value).toBe("02");
  expect(select("Birthday day").value).toBe("29");
  expect(audience("Birthday").value).toBe("only-me");

  await click("Save Birthday");
  expect(requests).toEqual([
    { expectedRevision: 1, expectedVersion: 1, value: "02-29", shared: true, recipientIds: [] },
    { expectedRevision: 2, expectedVersion: 2, value: "02-29", shared: false, recipientIds: [] },
  ]);
});

it("links the invalid-date explanation to both Birthday controls", async () => {
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  act(() => root.render(<ProfileDateEditor community={community} initial={selfProfile} />));
  const month = select("Birthday month");
  const day = select("Birthday day");
  choose(month, "02");
  choose(day, "31");

  await click("Save Birthday");

  const error = container.querySelector('[role="alert"]');
  expect(error?.textContent).toBe("Enter a valid calendar date.");
  for (const control of [month, day]) {
    expect(control.getAttribute("aria-invalid")).toBe("true");
    const description = control.getAttribute("aria-describedby");
    expect(description && document.getElementById(description)).toBe(error);
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it("deletes a member's saved date from an archived field and refreshes the list", async () => {
  const inactive = { ...selfProfile, fields: [], layout: { sections: [] },
    inactiveEntries: [{ ...birthday, helpText: "", version: 2 }] };
  const remove = vi.fn<typeof fetch>((_path, init) => Promise.resolve(init?.method === "DELETE"
    ? new Response(null, { status: 204 })
    : Response.json({ ...inactive, inactiveEntries: [] })));
  vi.stubGlobal("fetch", remove);
  act(() => root.render(<ProfileDateEditor community={community} initial={inactive} />));

  expect(container.textContent).toContain("Manage Saved Details");
  expect(container.textContent).toContain("January 1");
  await click("Delete Birthday");

  expect(remove).toHaveBeenCalledWith("/api/communities/" + community.id + "/profile-dates/me/" + birthdayId, {
    method: "DELETE", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision: 1, expectedVersion: 2 }),
  });
  expect(container.textContent).not.toContain("January 1");
});

it("keeps the saved date read-only until a failed post-save refresh is retried", async () => {
  let readCount = 0;
  const fetcher = vi.fn<typeof fetch>((_path, init) => {
    if (init?.method === "PUT") return Promise.resolve(new Response(null, { status: 204 }));
    readCount += 1;
    return Promise.resolve(readCount === 1 ? new Response(null, { status: 500 }) : Response.json({
      ...selfProfile, fields: [{ ...birthdayField, value: "01-02", version: 2, shared: false }],
    }));
  });
  vi.stubGlobal("fetch", fetcher);
  act(() => root.render(<ProfileDateEditor community={community} initial={selfProfile} />));
  choose(select("Birthday day"), "02");

  await click("Save Birthday");
  expect(button("Save Birthday").disabled).toBe(true);
  expect(select("Birthday day").value).toBe("02");
  expect(select("Birthday month").disabled).toBe(true);
  expect(select("Birthday day").disabled).toBe(true);
  expect(button("Refresh").disabled).toBe(false);
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/saved/i);

  await click("Refresh");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(select("Birthday month").disabled).toBe(false);
  expect(select("Birthday day").disabled).toBe(false);
  expect(select("Birthday day").value).toBe("02");
  expect(button("Save Birthday").disabled).toBe(true);
  expect(fetcher.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["PUT", "GET", "GET"]);
});

it("shows a shared leap day inside its headings and keeps a name-only profile available", () => {
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{
    displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [{ ...birthday, value: "02-29", audience: "community-members" as const }], layout: groupedLayout,
  }} />));
  expect(container.querySelector("h1")?.textContent).toBe("Rae");
  expect(container.querySelector("h2")?.textContent).toBe("Celebrations");
  expect(container.querySelector("h3")?.textContent).toBe("Personal dates");
  expect(container.querySelector("dd")?.textContent).toBe("February 29");

  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{
    displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], fields: [], layout: { sections: [] },
  }} />));
  expect(container.querySelector("h1")?.textContent).toBe("Rae");
  expect(container.querySelector("h2")?.textContent).toBe("Nothing shared with you yet");
  expect(container.querySelector("h3, dd")).toBeNull();
});

it("marks dates shared with selected members and explains the choice once", () => {
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} communityName="The Grove" actions={[{ label: "Edit Profile", icon: "pencil", link: <a href="/edit" /> }]} profile={{
    displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], layout: groupedLayout,
    fields: [{ ...birthday, audience: "selected-members" as const }],
  }} />));
  expect(container.querySelector(".chip")?.textContent).toBe("Shared with selected members");
  expect(container.textContent).toContain("Rae chose who can see dates marked “Shared with selected members.”");
  expect(container.querySelector(".eyebrow")?.textContent).toBe("The Grove");
  expect(container.querySelector(".avatar--lg")?.textContent).toBe("R");
  expect(container.querySelector(".masthead time")).toBeNull();
  expect(container.querySelector<HTMLTimeElement>(".profile-details > .panel time")?.dateTime).toBe(birthday.value);

  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{
    displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], layout: groupedLayout,
    fields: [{ ...birthday, audience: "community-members" as const }],
  }} />));
  expect(container.querySelector(".chip")).toBeNull();
  expect(container.textContent).not.toContain("chose who can see");
});

it("shows the Available to call badge beside the Owner chip, only when it is true", () => {
  const profile = { displayName: "Rae", photoVersion: null, isViewer: false, owner: true, fields: [], layout: { sections: [] } };
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ ...profile, badges: [{ feature: "available-to-call", label: "Available to call" }] }} />));
  expect([...container.querySelectorAll(".profile-badges .chip")].map((chip) => chip.textContent)).toEqual(["Owner", "Available to call"]);
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ ...profile, owner: false, badges: [] }} />));
  expect(container.querySelector(".profile-badges .chip")).toBeNull();
});

it("draws a badge for a feature it has never heard of, from data", () => {
  const profile = { displayName: "Rae", photoVersion: null, isViewer: false, owner: false, fields: [], layout: { sections: [] } };
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ ...profile, badges: [{ feature: "something-new", label: "On a walk" }] }} />));
  expect([...container.querySelectorAll(".profile-badges .chip")].map((chip) => chip.textContent)).toEqual(["On a walk"]);
});

it("shows the chosen section icon beside the section heading only, and the calendar when none is chosen", () => {
  const headingIcons = () => [...container.querySelectorAll(".profile-section-heading")]
    .map((heading) => [heading.querySelector("h2, h3")?.textContent, heading.querySelector(".icon-tile")?.getAttribute("data-icon")]);
  const profile = { displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], layout: groupedLayout, fields: [{ ...birthday, audience: "community-members" as const }] };
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={profile} />));
  expect(headingIcons()).toEqual([["Celebrations", "cake"]]);
  expect(container.querySelector(".icon-tile")?.getAttribute("aria-hidden")).toBe("true");
  expect(container.querySelector("h3")?.closest(".profile-section-heading")).toBeNull();

  const [section] = groupedLayout.sections;
  if (!section) throw new Error("Missing section");
  const unset = { ...groupedLayout, sections: [{ ...section, icon: null }] };
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ ...profile, layout: unset }} />));
  expect(headingIcons()).toEqual([["Celebrations", "calendar"]]);
  act(() => root.render(<ProfileDateEditor community={community} initial={selfProfile} />));
  expect(headingIcons()).toEqual([["Celebrations", "cake"]]);
});

it("shows a join month alone in the bio header and keeps the own edit action", () => {
  for (const isViewer of [true, false]) {
    const profile = { displayName: "Rae", photoVersion: null, isViewer, owner: true, badges: [], fields: [], layout: { sections: [] }, memberSince: "2026-03" };
    act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={profile}
      profileAction={isViewer ? { label: "Edit Profile", icon: "pencil", link: <a href="/edit" /> } : undefined} />));
    expect(container.querySelector(".masthead")?.textContent).toContain("Member since March 2026");
    expect(container.textContent).not.toContain("Nothing shared");
    expect(container.querySelectorAll('a[href="/edit"]')).toHaveLength(isViewer ? 1 : 0);
    expect(container.querySelector(".profile-facts")).toBeNull();
  }
});

it("offers Edit Profile and distinguishes community-wide and selected sharing in the self view", () => {
  const empty = { displayName: "Rae", photoVersion: null, isViewer: true, owner: false, badges: [], fields: [], layout: { sections: [] } };
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} communityName="The Grove" profileAction={{ label: "Edit Profile", icon: "pencil", link: <a href="/edit" /> }} profile={empty} />));
  expect(container.querySelector("h2")?.textContent).toBe("Nothing shared with the community yet");
  expect(container.querySelectorAll('a[href="/edit"]')).toHaveLength(1);
  expect(container.querySelector('.empty a[href="/edit"]')).not.toBeNull();

  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} communityName="The Grove" profileAction={{ label: "Edit Profile", icon: "pencil", link: <a href="/edit" /> }} profile={{
    ...empty, layout: groupedLayout, fields: [{ ...birthday, audience: "community-members" as const }],
  }} />));
  expect(container.textContent).toContain("This view shows what you share with Community Members.");
  expect(container.textContent).toContain("Details you share with Selected Members appear only for the people you chose.");
  expect(container.querySelectorAll('a[href="/edit"]')).toHaveLength(1);
});

it("shows published choices in option order beside shared dates", () => {
  const choices = { id: "10000000-0000-4000-8000-000000000020", name: "Volunteer interests", type: "choice" as const,
    choices: ["Can host", "Can drive"], audience: "community-members" as const };
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{
    displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], layout: { sections: [{ id: sectionId, name: "Dates", icon: null, fieldIds: [birthdayId, choices.id], subsections: [] }] },
    fields: [{ ...birthday, audience: "community-members" as const }, choices],
  }} />));
  const rows = [...container.querySelectorAll(".profile-facts > div")];
  expect(rows.map((row) => row.querySelector("dt")?.textContent)).toEqual(["Birthday", "Volunteer interests"]);
  expect([...rows[1]?.querySelectorAll("ul.choice-list > li") ?? []].map((item) => item.textContent)).toEqual(["Can host", "Can drive"]);
  expect(rows[1]?.querySelector(".chip")).not.toBeNull();
});

it("words the empty profile messages for dates and choices", () => {
  const empty = { displayName: "Rae", photoVersion: null, isViewer: true, owner: false, badges: [], fields: [], layout: { sections: [] } };
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={empty} />));
  expect(container.textContent).toContain("Details you share with Community Members appear here.");
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ ...empty, isViewer: false }} />));
  expect(container.textContent).toContain("Rae hasn\u2019t shared any profile details with you.");
});

const longText = "x".repeat(300);
const textValue = (value: string) => ({ id: "10000000-0000-4000-8000-000000000030", name: "About me", type: "text" as const, format: "multiline" as const,
  value, audience: "community-members" as const });
const linkValue = (value: string) => ({ id: "10000000-0000-4000-8000-000000000031", name: "Website", type: "link" as const,
  value, audience: "community-members" as const });
const widgetLayout = (...ids: string[]) => ({ sections: [{ id: sectionId, name: "About", icon: null, fieldIds: ids, subsections: [] }] });

it("shows multiline text with its line breaks and wraps long unbroken strings", () => {
  const text = textValue("First line\n\nSecond " + longText);
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], layout: widgetLayout(text.id), fields: [text] }} />));
  const value = container.querySelector(".profile-facts dd .profile-text");
  expect(value?.textContent).toBe("First line\n\nSecond " + longText);
  expect(value?.closest("dd")).not.toBeNull();
  expect(container.querySelector(".profile-facts dt")?.textContent).toBe("About me");
});

it("shows a link as its domain that opens in a new tab with a nofollow rel", () => {
  const link = linkValue("https://www.example.com/me?x=1");
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], layout: widgetLayout(link.id), fields: [link] }} />));
  const anchor = container.querySelector<HTMLAnchorElement>(".profile-facts dd a");
  expect(anchor?.getAttribute("href")).toBe("https://www.example.com/me?x=1");
  expect(anchor?.target).toBe("_blank");
  expect(anchor?.getAttribute("rel")).toBe("noopener noreferrer nofollow");
  expect(anchor?.textContent).toBe("example.com");
  expect(anchor?.classList.contains("profile-link")).toBe(true);
});

it("falls back to plain text when a stored link is not an acceptable https link", () => {
  const link = linkValue("javascript:alert(1)");
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], layout: widgetLayout(link.id), fields: [link] }} />));
  expect(container.querySelector(".profile-facts dd a")).toBeNull();
  expect(container.querySelector(".profile-facts dd")?.textContent).toBe("Link unavailable");
});

const phoneId = "10000000-0000-4000-8000-000000000030";
const emailId = "10000000-0000-4000-8000-000000000031";
const contactLayout = { sections: [{ id: sectionId, name: "Contact", icon: null, fieldIds: [phoneId, emailId], subsections: [] }] };
const phoneField = {
  id: phoneId, name: "Phone", type: "phone" as const, helpText: "", required: false, value: null as string | null, shared: false, version: 0,
  sharing: "selected-or-community" as const, recipients: [],
};
const emailField = { ...phoneField, id: emailId, name: "Email", type: "email" as const };
const contactProfile = { ...selfProfile, fields: [phoneField, emailField], layout: contactLayout };

function typeInto(label: string, value: string) {
  const input = [...container.querySelectorAll("input")].find((element) => element.labels?.[0]?.textContent === label);
  if (!input) throw new Error("Missing input " + label);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return input;
}

it("defaults the phone country to the browser region, validates, and saves E.164 with the chosen audience", async () => {
  vi.stubGlobal("navigator", { language: "en-GB" });
  const requests: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_path, init) => {
    if (init?.method === "PUT") requests.push(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
    return Promise.resolve(init?.method === "PUT" ? new Response(null, { status: 204 }) : Response.json(contactProfile));
  }));
  act(() => root.render(<ProfileDateEditor community={community} initial={contactProfile} />));
  expect(select("Phone country").value).toBe("GB");
  expect(select("Phone country").selectedOptions[0]?.textContent).toBe("United Kingdom (+44)");
  const phone = [...container.querySelectorAll("input")].find((element) => element.labels?.[0]?.textContent === "Phone");
  expect(phone?.type).toBe("tel");
  expect(phone?.autocomplete).toBe("tel");
  expect(container.querySelector<HTMLInputElement>("input[type=email]")?.autocomplete).toBe("email");

  typeInto("Phone", "555");
  await click("Save Phone");
  expect(container.textContent).toContain("Enter a valid phone number.");
  expect(requests).toEqual([]);

  typeInto("Phone", "020 7946 0958");
  act(() => audience("Phone", "community").click());
  await click("Save Phone");
  expect(requests).toEqual([{ expectedRevision: 1, expectedVersion: 0, value: "+442079460958", shared: true, recipientIds: [] }]);

  typeInto("Email", "not-an-email");
  await click("Save Email");
  expect(container.textContent).toContain("Enter a valid email address.");
  typeInto("Email", " Rae@Example.COM ");
  act(() => audience("Email", "selected").click());
  expect(audience("Email").value).toBe("selected");
  typeInto("Email", "rae@example.com");
  expect(audience("Email").value).toBe("only-me");
});

it("reopens a saved phone number on its own country and lists saved contact details when a field is archived", async () => {
  const saved = { ...contactProfile, fields: [{ ...phoneField, value: "+14155550106", shared: true, version: 2 }, emailField] };
  act(() => root.render(<ProfileDateEditor community={community} initial={saved} />));
  expect(select("Phone country").value).toBe("US");
  const phone = [...container.querySelectorAll("input")].find((element) => element.labels?.[0]?.textContent === "Phone");
  expect(phone?.value).toBe("(415) 555-0106");
  expect(button("Save Phone").disabled).toBe(true);
  choose(select("Phone country"), "CA");
  expect(button("Save Phone").disabled).toBe(false);

  const remove = vi.fn<typeof fetch>((_path, init) => Promise.resolve(init?.method === "DELETE"
    ? new Response(null, { status: 204 }) : Response.json({ ...selfProfile, fields: [], layout: { sections: [] }, inactiveEntries: [] })));
  vi.stubGlobal("fetch", remove);
  act(() => root.render(<ProfileDateEditor community={community} initial={{
    ...selfProfile, fields: [], layout: { sections: [] },
    inactiveEntries: [{ id: phoneId, name: "Phone", type: "phone", helpText: "", value: "+14155550106", version: 2 },
      { id: emailId, name: "Email", type: "email", helpText: "", value: "rae@example.com", version: 1 }],
  }} />));
  expect(container.textContent).toContain("(415) 555-0106");
  expect(container.textContent).toContain("rae@example.com");
  await click("Delete Phone");
  expect(remove).toHaveBeenCalledWith("/api/communities/" + community.id + "/profile-dates/me/" + phoneId, expect.objectContaining({ method: "DELETE" }));
});

it("shows a shared phone number in international format as a tel link and an email as a mailto link", () => {
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{
    displayName: "Rae", photoVersion: null, isViewer: false, owner: false, badges: [], layout: contactLayout,
    fields: [
      { id: phoneId, name: "Phone", type: "phone" as const, value: "+14155550106", audience: "community-members" as const },
      { id: emailId, name: "Email", type: "email" as const, value: "rae@example.com", audience: "selected-members" as const },
    ],
  }} />));
  const links = [...container.querySelectorAll<HTMLAnchorElement>("dd a")];
  expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
    ["(415) 555-0106", "tel:+14155550106"], ["rae@example.com", "mailto:rae@example.com"],
  ]);
  expect(container.querySelectorAll(".chip")).toHaveLength(1);
});

it("prompts for missing required fields, labels each required field, and drops the prompt once they are filled", () => {
  const required = { ...phoneField, required: true, helpText: "Include a country code." };
  const optional = { ...emailField, required: false, helpText: "" };
  const profile = { ...contactProfile, fields: [required, optional] };
  act(() => root.render(<ProfileDateEditor community={community} initial={profile} />));
  const prompt = container.querySelector('[aria-label="Required profile fields"]');
  expect(prompt?.textContent).toContain("Phone");
  expect(prompt?.textContent).not.toContain("Email");
  act(() => button("Add Phone").click());
  expect(document.activeElement?.getAttribute("aria-expanded")).toBe("true");
  expect(container.querySelector("form[aria-label='Phone']")?.textContent).toContain("Required. Include a country code.");
  expect(container.querySelector("form[aria-label='Email']")?.textContent).not.toContain("Required");
  act(() => root.render(<ProfileDateEditor community={community} initial={{ ...profile, fields: [{ ...required, value: "+14155550106" }, optional] }} />));
  expect(container.querySelector('[aria-label="Required profile fields"]')).toBeNull();
  expect(container.querySelector("form[aria-label='Phone']")?.textContent).toContain("Required. Include a country code.");
});

it("shows the Owner label on the full profile only for an owner", () => {
  const profile = { displayName: "Rae", photoVersion: null, isViewer: false, owner: true, badges: [], fields: [], layout: { sections: [] } };
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={profile} />));
  expect(container.querySelector(".profile-badges .chip")?.textContent).toBe("Owner");
  act(() => root.render(<SharedProfile communityId={community.id} membershipId={membershipId} profile={{ ...profile, owner: false, badges: [] }} />));
  expect(container.querySelector(".profile-badges .chip")).toBeNull();
});
