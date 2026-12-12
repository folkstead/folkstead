import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import {
  profileDateSettingsSchema, requiredProfileCountsSchema, requiredProfileSchema, selfProfileDatesSchema,
} from "../../../../libs/contracts/src/profile-dates.js";
import { profileDateEntry, profileDateGrant, profileFieldChoice, profileRequiredDismissal } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
interface Person { cookie: string; accountId: string }
const blank: Person = { cookie: "", accountId: "" };
const names = ["owner", "alice", "bob", "carol", "outsider"] as const;
type Name = (typeof names)[number];
const people: Record<Name, Person> = { owner: blank, alice: blank, bob: blank, carol: blank, outsider: blank };

beforeAll(async () => {
  app = await openTestApp();
  for (const key of names) {
    const email = "required-" + key + "@example.test";
    await app.register(email, true);
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!account) throw new Error("Missing fixture account");
    people[key] = { cookie: await app.signIn(email), accountId: account.id };
  }
});
afterAll(async () => app?.close());

const base = "/api/communities/";
const settingsPath = (id: string) => base + id + "/profile-dates/settings";
const mePath = (id: string) => base + id + "/profile-dates/me";
const requiredPath = (id: string) => mePath(id) + "/required";
const dismissalPath = (id: string) => requiredPath(id) + "/dismissal";
const countsPath = (id: string) => base + id + "/profile-dates/required-counts";

function join(communityId: string, key: Name, displayName: string, status: "active" | "suspended" = "active") {
  const id = randomUUID();
  app.db.insert(membership).values({
    id, communityId, accountId: people[key].accountId, displayName, role: "member", status, createdAt: new Date(),
  }).run();
  return id;
}

interface Definition {
  id: string; name: string; helpText: string; archived: boolean; required: boolean; type: string; sharing: string;
  format?: string; selection?: string; options?: { id: string; label: string }[];
}
type Defs = Record<"date" | "text" | "link" | "phone" | "email" | "choice", Definition>;

function definitions(required: Record<string, boolean> = {}): Defs {
  const make = (key: string, extra: Pick<Definition, "type" | "sharing"> & Partial<Definition>): Definition => ({
    id: randomUUID(), name: key, helpText: "", archived: false, required: required[key] ?? false, ...extra,
  });
  return {
    date: make("date", { type: "date", format: "full-date", sharing: "member-chooses" }),
    text: make("text", { type: "text", format: "short", sharing: "community-visible" }),
    link: make("link", { type: "link", sharing: "community-visible" }),
    phone: make("phone", { type: "phone", sharing: "member-chooses" }),
    email: make("email", { type: "email", sharing: "only-me" }),
    choice: make("choice", {
      type: "choice", sharing: "community-visible", selection: "multiple", options: [{ id: randomUUID(), label: "Can host" }, { id: randomUUID(), label: "Can drive" }],
    }),
  };
}

async function scenario(name: string, required: Record<string, boolean> = { date: true, text: true, phone: true, choice: true }) {
  const created = await app.request("/api/communities", {
    cookie: people.owner.cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(created.status).toBe(201);
  const communityId = communitySchema.parse(await created.json()).id;
  const ids = { alice: join(communityId, "alice", "Alice"), bob: join(communityId, "bob", "Bob"), carol: join(communityId, "carol", "Carol", "suspended") };
  const defs = definitions(required);
  const sectionId = randomUUID();
  async function save(revision: number, change: (current: Defs) => Defs = (current) => current) {
    const next = change(defs);
    const fields = Object.values(next);
    const response = await app.request(settingsPath(communityId), {
      method: "PUT", cookie: people.owner.cookie,
      json: {
        expectedRevision: revision, fields,
        layout: { sections: [{ id: sectionId, name: "About", icon: null, fieldIds: fields.filter((field) => !field.archived).map(({ id }) => id), subsections: [] }] },
      },
    });
    expect(response.status).toBe(200);
    return profileDateSettingsSchema.parse(await response.json());
  }
  await save(0);
  return { communityId, ids, defs, save };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;

const get = (path: string, who: Name) => app.request(path, { cookie: people[who].cookie });
async function missing(s: Scenario, who: Name) {
  const response = await get(requiredPath(s.communityId), who);
  expect(response.status).toBe(200);
  return requiredProfileSchema.parse(await response.json());
}
async function counts(s: Scenario) {
  const response = await get(countsPath(s.communityId), "owner");
  expect(response.status).toBe(200);
  return new Map(requiredProfileCountsSchema.parse(await response.json()).fields.map(({ fieldId, missing: count }) => [fieldId, count]));
}
async function version(s: Scenario, who: Name, fieldId: string) {
  const own = selfProfileDatesSchema.parse(await (await get(mePath(s.communityId), who)).json());
  return { revision: own.revision, version: own.fields.find(({ id }) => id === fieldId)?.version ?? 0 };
}
async function fill(s: Scenario, who: Name, key: keyof Defs, revision: number) {
  const field = s.defs[key];
  const { version: expectedVersion } = await version(s, who, field.id);
  const values: Record<keyof Defs, object> = {
    date: { value: "2000-05-17", shared: false }, text: { value: "Hello", shared: true }, link: { value: "example.com", shared: true },
    phone: { value: "+14155550106", shared: false }, email: { value: "a@example.com", shared: false },
    choice: { optionIds: [s.defs.choice.options?.[0]?.id ?? ""], shared: true },
  };
  const response = await app.request(mePath(s.communityId) + "/" + field.id, {
    method: "PUT", cookie: people[who].cookie, json: { expectedRevision: revision, expectedVersion, ...values[key] },
  });
  expect(response.status).toBe(204);
}
const dismiss = (s: Scenario, who: Name, fieldIds: string[]) =>
  app.request(dismissalPath(s.communityId), { method: "PUT", cookie: people[who].cookie, json: { fieldIds } });
const requiredIds = (s: Scenario) => [s.defs.date.id, s.defs.text.id, s.defs.phone.id, s.defs.choice.id];

it("lists missing required fields in layout order and completes them per type", async () => {
  const s = await scenario("Required missing", { date: true, text: true, link: true, phone: true, email: true, choice: true });
  expect((await missing(s, "alice")).missing.map(({ name }) => name)).toEqual(["date", "text", "link", "phone", "email", "choice"]);
  for (const key of ["date", "text", "link", "phone", "email", "choice"] as const) {
    await fill(s, "alice", key, 1);
    expect((await missing(s, "alice")).missing.map(({ id }) => id)).not.toContain(s.defs[key].id);
  }
  expect(await missing(s, "alice")).toEqual({ missing: [], dismissed: false });
  expect((await missing(s, "bob")).missing).toHaveLength(6);
  const own = selfProfileDatesSchema.parse(await (await get(mePath(s.communityId), "alice")).json());
  expect(own.fields.every(({ required }) => required)).toBe(true);
});

it("treats a cleared value as missing again and ignores optional fields", async () => {
  const s = await scenario("Required cleared");
  expect((await missing(s, "alice")).missing.map(({ id }) => id)).toEqual(requiredIds(s));
  await fill(s, "alice", "text", 1);
  const { version: expectedVersion } = await version(s, "alice", s.defs.text.id);
  const cleared = await app.request(mePath(s.communityId) + "/" + s.defs.text.id, {
    method: "DELETE", cookie: people.alice.cookie, json: { expectedRevision: 1, expectedVersion },
  });
  expect(cleared.status).toBe(204);
  expect((await missing(s, "alice")).missing.map(({ name }) => name)).toContain("text");
  await fill(s, "alice", "link", 1);
  await fill(s, "alice", "email", 1);
  expect((await missing(s, "alice")).missing.map(({ id }) => id)).toEqual(requiredIds(s));
});

it("lets members save with required fields empty", async () => {
  const s = await scenario("Required not enforced");
  await fill(s, "alice", "link", 1);
  expect((await missing(s, "alice")).missing).toHaveLength(4);
});

it("returns owner counts only for active required fields and only active members", async () => {
  const s = await scenario("Required counts");
  const initial = await counts(s);
  // The owner counts like any other member; the suspended member does not.
  expect([...initial.values()]).toEqual([3, 3, 3, 3]);
  expect([...initial.keys()].sort()).toEqual(requiredIds(s).sort());
  await fill(s, "alice", "text", 1);
  await fill(s, "owner", "text", 1);
  await fill(s, "alice", "choice", 1);
  const after = await counts(s);
  expect(after.get(s.defs.text.id)).toBe(1);
  expect(after.get(s.defs.choice.id)).toBe(2);
  expect(after.get(s.defs.date.id)).toBe(3);
  const archived = await s.save(1, (current) => ({ ...current, phone: { ...current.phone, archived: true } }));
  expect(archived.fields.find(({ id }) => id === s.defs.phone.id)).toMatchObject({ archived: true, required: true });
  expect((await counts(s)).has(s.defs.phone.id)).toBe(false);
  expect((await missing(s, "bob")).missing.map(({ id }) => id)).not.toContain(s.defs.phone.id);
  // Suspending an account excludes it as well.
  app.db.update(user).set({ status: "suspended" }).where(eq(user.id, people.bob.accountId)).run();
  expect((await counts(s)).get(s.defs.date.id)).toBe(2);
  app.db.update(user).set({ status: "active" }).where(eq(user.id, people.bob.accountId)).run();
});

it("exposes no names, membership IDs, or values in counts", async () => {
  const s = await scenario("Required privacy");
  await fill(s, "alice", "phone", 1);
  await fill(s, "alice", "text", 1);
  const text = JSON.stringify(await (await get(countsPath(s.communityId), "owner")).json());
  for (const secret of ["Alice", "Bob", "Carol", "Organizer", "+14155550106", "Hello", ...Object.values(s.ids)]) expect(text).not.toContain(secret);
  expect(JSON.stringify(await (await get(settingsPath(s.communityId), "owner")).json())).not.toMatch(/Hello|4155550106/);
});

it("limits counts to the owner and denies outsiders and other communities' owners", async () => {
  const s = await scenario("Required authorization");
  const other = await scenario("Required other");
  expect((await get(countsPath(s.communityId), "alice")).status).toBe(404);
  expect((await get(countsPath(s.communityId), "carol")).status).toBe(404);
  expect((await get(countsPath(s.communityId), "outsider")).status).toBe(404);
  expect((await app.request(countsPath(s.communityId))).status).toBe(401);
  expect((await get(requiredPath(s.communityId), "outsider")).status).toBe(404);
  expect((await get(requiredPath(s.communityId), "carol")).status).toBe(404);
  expect((await dismiss(s, "outsider", [])).status).toBe(404);
  expect((await dismiss(s, "carol", [])).status).toBe(404);
  expect((await app.request(requiredPath(s.communityId))).status).toBe(401);
  // Each community counts only its own members and fields.
  expect([...(await counts(other)).keys()].sort()).toEqual(requiredIds(other).sort());
  expect((await counts(other)).get(other.defs.date.id)).toBe(3);
});

it("hides the Home card until a newly required field appears, per membership", async () => {
  const s = await scenario("Required dismissal");
  const before = await missing(s, "alice");
  expect(before.dismissed).toBe(false);
  expect((await dismiss(s, "alice", before.missing.map(({ id }) => id))).status).toBe(204);
  expect(await missing(s, "alice")).toMatchObject({ dismissed: true });
  expect((await missing(s, "bob")).dismissed).toBe(false);
  // A field made required later brings the card back, with the earlier ones still dismissed.
  await s.save(1, (current) => ({ ...current, link: { ...current.link, required: true } }));
  const next = await missing(s, "alice");
  expect(next.dismissed).toBe(false);
  expect(next.missing.map(({ name }) => name)).toEqual(["date", "text", "link", "phone", "choice"]);
  expect((await dismiss(s, "alice", next.missing.map(({ id }) => id))).status).toBe(204);
  expect((await missing(s, "alice")).dismissed).toBe(true);
  // Completing fields keeps it dismissed; a cleared one is a fresh gap.
  await fill(s, "alice", "date", 2);
  expect((await missing(s, "alice")).dismissed).toBe(true);
  // Removing the requirement and requiring it again counts as newly required.
  await s.save(2, (current) => ({ ...current, text: { ...current.text, required: false } }));
  await s.save(3, (current) => ({ ...current, text: { ...current.text, required: true } }));
  expect((await missing(s, "alice")).dismissed).toBe(false);
});

it("records dismissals only for the member's currently missing required fields", async () => {
  const s = await scenario("Required dismissal scope");
  const other = await scenario("Required dismissal other");
  await fill(s, "alice", "date", 1);
  const optional = s.defs.link.id;
  const rows = () => app.db.select().from(profileRequiredDismissal).all()
    .filter(({ communityId }) => communityId === s.communityId || communityId === other.communityId);
  expect((await dismiss(s, "alice", [s.defs.date.id, optional, other.defs.text.id, randomUUID(), s.defs.text.id])).status).toBe(204);
  expect(rows().map(({ fieldId }) => fieldId)).toEqual([s.defs.text.id]);
  expect(rows()[0]).toMatchObject({ communityId: s.communityId, membershipId: s.ids.alice });
  // The same login keeps independent dismissals in another community.
  expect((await missing(other, "alice")).dismissed).toBe(false);
  expect((await dismiss(other, "alice", requiredIds(other))).status).toBe(204);
  expect(rows().filter(({ membershipId }) => membershipId === other.ids.alice)).toHaveLength(4);
  expect((await missing(s, "alice")).dismissed).toBe(false);
  // Sending fewer IDs replaces the earlier set.
  expect((await dismiss(s, "alice", [])).status).toBe(204);
  expect(rows().filter(({ communityId }) => communityId === s.communityId)).toEqual([]);
  expect((await dismiss(s, "alice", ["nope"])).status).toBe(400);
  expect((await app.request(dismissalPath(s.communityId), { method: "PUT", cookie: people.alice.cookie, json: { fieldIds: [], extra: 1 } })).status).toBe(400);
});

it("leaves values, choices, sharing, and grants unchanged when required changes or a field is archived", async () => {
  const s = await scenario("Required untouched", {});
  const sharing = { ...s.defs, phone: { ...s.defs.phone, sharing: "selected-or-community" } };
  await s.save(1, () => sharing);
  const grantee = s.ids.bob;
  await fill(s, "alice", "text", 2);
  await fill(s, "alice", "choice", 2);
  await fill(s, "alice", "date", 2);
  const phone = await app.request(mePath(s.communityId) + "/" + s.defs.phone.id, {
    method: "PUT", cookie: people.alice.cookie,
    json: { expectedRevision: 2, expectedVersion: 0, value: "+14155550106", shared: false, recipientIds: [grantee] },
  });
  expect(phone.status).toBe(204);
  const snapshot = () => JSON.stringify({
    entries: app.db.select().from(profileDateEntry).where(eq(profileDateEntry.communityId, s.communityId)).all()
      .sort((a, b) => a.fieldId.localeCompare(b.fieldId)),
    choices: app.db.select().from(profileFieldChoice).where(eq(profileFieldChoice.communityId, s.communityId)).all(),
    grants: app.db.select().from(profileDateGrant).where(eq(profileDateGrant.communityId, s.communityId)).all(),
  });
  const before = snapshot();
  expect(before).toContain(grantee);
  await s.save(2, () => ({ ...sharing, text: { ...sharing.text, required: true }, phone: { ...sharing.phone, required: true }, choice: { ...sharing.choice, required: true } }));
  expect(snapshot()).toBe(before);
  await s.save(3, () => ({ ...sharing, text: { ...sharing.text, required: false }, phone: { ...sharing.phone, required: false } }));
  expect(snapshot()).toBe(before);
  // Archiving a required, unshared field changes nothing beyond the existing archive rules.
  await s.save(4, () => ({ ...sharing, date: { ...sharing.date, required: true, archived: true } }));
  expect(snapshot()).toBe(before);
  const restored = await s.save(5, () => ({ ...sharing, date: { ...sharing.date, required: true } }));
  expect(restored.fields.find(({ id }) => id === s.defs.date.id)).toMatchObject({ required: true, archived: false });
  expect(snapshot()).toBe(before);
  expect((await missing(s, "alice")).missing.map(({ name }) => name)).toEqual([]);
});
