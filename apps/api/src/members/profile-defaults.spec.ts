import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { memberPhoto } from "#platform/api/schema";
import { profileDefaultsSchema, profileDateSettingsSchema, selfProfileDatesSchema } from "#profile-dates/contracts";
import type { ProfileDefaults } from "#profile-dates/contracts";
import { addMember, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: Person;
let member: Person;
let outsider: Person;

beforeAll(async () => {
  app = await openTestApp();
  owner = await createPerson(app, "defaults-owner@example.test");
  member = await createPerson(app, "defaults-member@example.test");
  outsider = await createPerson(app, "defaults-outsider@example.test");
});
afterAll(async () => app?.close());

// Created through the API, so the community is seeded as a new one is.
async function community(name: string) {
  const response = await app.request("/api/communities", {
    cookie: owner.cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Meet neighbors", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}
const path = (id: string) => "/api/communities/" + id + "/profile-defaults";
const defaults = async (person: Person, id: string) =>
  profileDefaultsSchema.parse(await (await app.request(path(id), { cookie: person.cookie })).json());
const self = async (person: Person, id: string) =>
  selfProfileDatesSchema.parse(await (await app.request("/api/communities/" + id + "/profile-dates/me", { cookie: person.cookie })).json());
const settings = async (id: string) =>
  profileDateSettingsSchema.parse(await (await app.request("/api/communities/" + id + "/profile-dates/settings", { cookie: owner.cookie })).json());
const fieldId = (view: ProfileDefaults, key: string) => view.fields.find((field) => field.key === key)?.id ?? "";
const copy = (person: Person, id: string, expectedRevision: number, entries: object[]) =>
  app.request(path(id), { cookie: person.cookie, json: { expectedRevision, entries } });
const saved = async (person: Person, id: string) => (await self(person, id)).fields.flatMap((field) =>
  field.type !== "choice" && field.value !== null ? [{ name: field.name, value: field.value, shared: field.shared }] : [])
  .sort((a, b) => a.name.localeCompare(b.name));

it("offers only the caller's own default fields, and only to a member", async () => {
  const id = await community("Scoped defaults");
  addMember(app, id, member, "Local member");
  const view = await defaults(member, id);
  expect(view.fields.map(({ key }) => key)).toEqual(["about-me", "interests", "town", "website", "birthday"]);
  expect(view.photoVersion).toBeNull();
  expect((await app.request(path(id))).status).toBe(401);
  for (const response of [await app.request(path(id), { cookie: outsider.cookie }),
    await copy(outsider, id, view.revision, [{ fieldId: fieldId(view, "town"), value: "Here", shared: false }])]) {
    expect(response.status).toBe(404);
  }
});

it("copies confirmed rows for the member alone, keeps a date private, and repeats safely", async () => {
  const first = await community("First copy");
  const second = await community("Second copy");
  addMember(app, first, member, "First name");
  addMember(app, second, member, "Second name");
  const view = await defaults(member, first);
  const entries = [
    { fieldId: fieldId(view, "about-me"), value: "I grow herbs.", shared: true },
    { fieldId: fieldId(view, "town"), value: "North Shore", shared: false },
    { fieldId: fieldId(view, "website"), value: "https://sam.example.org", shared: false },
    { fieldId: fieldId(view, "birthday"), value: "04-23", shared: false },
  ];
  expect((await copy(member, first, view.revision, entries)).status).toBe(204);
  expect((await copy(member, first, view.revision, entries)).status).toBe(204);
  expect(await saved(member, first)).toEqual([
    { name: "About Me", value: "I grow herbs.", shared: true },
    { name: "Birthday", value: "04-23", shared: false },
    { name: "Town or Region", value: "North Shore", shared: false },
    { name: "Website", value: "https://sam.example.org/", shared: false },
  ]);
  const after = await defaults(member, first);
  expect(after.fields.map(({ key }) => key)).toEqual(["interests"]);
  // A repeat after a lost answer can tell these apart from fields the owner retired.
  expect([...after.filled].sort()).toEqual(entries.map(({ fieldId: id }) => id).sort());
  expect((await defaults(member, second)).filled).toEqual([]);
  // A value already here is never replaced, and nothing else from the request is saved with it.
  expect((await copy(member, first, view.revision, [
    { fieldId: fieldId(view, "interests"), value: "Bread", shared: false },
    { fieldId: fieldId(view, "town"), value: "Elsewhere", shared: false },
  ])).status).toBe(409);
  expect((await saved(member, first)).map(({ name }) => name)).not.toContain("Interests");
  expect(await saved(member, second)).toEqual([]);
  const directory = await (await app.request("/api/communities/" + first + "/members/" + (await self(member, first)).membershipId + "/profile", { cookie: owner.cookie })).text();
  expect(directory).toContain("I grow herbs.");
  expect(directory).not.toContain("North Shore");
  expect(directory).not.toContain("04-23");
});

it("saves nothing for a shared date, a foreign field, a custom field, or an invalid value", async () => {
  const id = await community("Refused copy");
  const other = await community("Foreign fields");
  addMember(app, id, member, "Refused");
  const view = await defaults(member, id);
  const about = { fieldId: fieldId(view, "about-me"), value: "Hello", shared: true };
  for (const [entry, status] of [
    [{ fieldId: fieldId(view, "birthday"), value: "04-23", shared: true }, 400],
    [{ fieldId: fieldId(view, "website"), value: "javascript:alert(1)", shared: false }, 400],
    [{ fieldId: fieldId(await defaults(owner, other), "town"), value: "Foreign", shared: false }, 409],
    [about, 400],
  ] as const) {
    expect((await copy(member, id, view.revision, [about, entry])).status).toBe(status);
  }
  expect(await saved(member, id)).toEqual([]);
});

it("retires a match for good when an owner relabels or re-explains the field, and rejects a stale review", async () => {
  const id = await community("Edited fields");
  addMember(app, id, member, "Reviewer");
  const view = await defaults(member, id);
  const current = await settings(id);
  const update = async (revision: number, fields: typeof current.fields) => {
    const response = await app.request("/api/communities/" + id + "/profile-dates/settings", {
      cookie: owner.cookie, method: "PUT", json: { expectedRevision: revision, fields, layout: current.layout },
    });
    expect(response.status).toBe(200);
    return profileDateSettingsSchema.parse(await response.json());
  };
  const edited = await update(current.revision, current.fields.map((field) => field.name === "Interests" ? { ...field, helpText: "What do you sell?" }
    : field.name === "Town or Region" ? { ...field, name: "Home address" } : field));
  expect((await copy(member, id, view.revision, [{ fieldId: fieldId(view, "interests"), value: "Bread", shared: true }])).status).toBe(409);
  expect((await copy(member, id, edited.revision, [{ fieldId: fieldId(view, "town"), value: "North", shared: true }])).status).toBe(409);
  // Restoring the old wording does not restore the match.
  await update(edited.revision, current.fields);
  expect((await defaults(member, id)).fields.map(({ key }) => key)).toEqual(["about-me", "website", "birthday"]);
  expect(await saved(member, id)).toEqual([]);
});

it("keeps no matching upload record when one picture is copied to two communities", async () => {
  const ids = [await community("Photo one"), await community("Photo two")];
  const data = new Uint8Array(await sharp({ create: { width: 320, height: 320, channels: 3, background: "#387" } }).webp().toBuffer());
  for (const id of ids) {
    addMember(app, id, member, "Pictured");
    const response = await app.request("/api/communities/" + id + "/members/me/photo?x=0&y=0&size=1", {
      cookie: member.cookie, method: "PUT", body: data, headers: { "content-type": "image/webp", "idempotency-key": randomUUID() },
    });
    expect(response.status).toBe(200);
    expect((await defaults(member, id)).photoVersion).not.toBeNull();
  }
  const rows = ids.map((id) => app.db.select().from(memberPhoto).where(and(eq(memberPhoto.communityId, id))).get());
  expect(rows[0]?.fingerprint).not.toBe(rows[1]?.fingerprint);
  expect(rows[0]?.storageKey).not.toBe(rows[1]?.storageKey);
});
