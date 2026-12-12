import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { profileDateSettingsSchema, selfProfileDatesSchema, sharedMemberProfileSchema } from "../../../../libs/contracts/src/profile-dates.js";
import { profileDateEntry, profileDateField } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
const people = {
  member: { cookie: "", accountId: "" }, viewer: { cookie: "", accountId: "" }, outsider: { cookie: "", accountId: "" },
};
type Person = keyof typeof people;

beforeAll(async () => {
  app = await openTestApp();
  await app.register("widgets-owner@example.test");
  owner = await app.signIn("widgets-owner@example.test");
  for (const key of ["member", "viewer", "outsider"] as const) {
    const email = "widgets-" + key + "@example.test";
    await app.register(email);
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!account) throw new Error("Missing fixture account");
    people[key] = { cookie: await app.signIn(email), accountId: account.id };
  }
});
afterAll(async () => app?.close());

const settingsPath = (id: string) => "/api/communities/" + id + "/profile-dates/settings";
const base = { helpText: "", archived: false, required: false, sharing: "community-visible" };
const textField = (format: "short" | "multiline" = "short", extra: object = {}) => ({
  ...base, id: randomUUID(), type: "text", name: format === "short" ? "Home town" : "About me", format, ...extra,
});
const linkField = (extra: object = {}) => ({ ...base, id: randomUUID(), type: "link", name: "Website", ...extra });
const choiceField = (selection: "single" | "multiple", extra: object = {}) => ({
  ...base, id: randomUUID(), type: "choice", name: "Preferred contact", selection,
  options: [{ id: randomUUID(), label: "Chat" }, { id: randomUUID(), label: "Phone" }, { id: randomUUID(), label: "Email" }], ...extra,
});
interface SaveField { id: string; archived: unknown; [key: string]: unknown }

async function scenario(name: string) {
  const response = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  const communityId = communitySchema.parse(await response.json()).id;
  const sectionId = randomUUID();
  const layoutOf = (fieldIds: string[]) => ({ sections: [{ id: sectionId, name: "About", icon: null, fieldIds, subsections: [] }] });
  const read = async () => {
    const result = await app.request(settingsPath(communityId), { cookie: owner });
    expect(result.status).toBe(200);
    return profileDateSettingsSchema.parse(await result.json());
  };
  async function save(fields: SaveField[], cookie = owner) {
    const current = await read();
    return app.request(settingsPath(communityId), {
      method: "PUT", cookie, json: {
        expectedRevision: current.revision, fields, layout: layoutOf(fields.filter(({ archived }) => archived === false).map(({ id }) => id)),
      },
    });
  }
  function join(who: Person) {
    const id = randomUUID();
    app.db.insert(membership).values({
      id, communityId, accountId: people[who].accountId, displayName: who, role: "member", status: "active", createdAt: new Date(),
    }).run();
    return id;
  }
  const mePath = "/api/communities/" + communityId + "/profile-dates/me";
  const write = (fieldId: string, json: object, who: Person = "member", method = "PUT") =>
    app.request(mePath + "/" + fieldId, { cookie: people[who].cookie, method, json });
  async function me(who: Person = "member") {
    const result = await app.request(mePath, { cookie: people[who].cookie });
    expect(result.status).toBe(200);
    return selfProfileDatesSchema.parse(await result.json());
  }
  const profilePath = (membershipId: string, id = communityId) => "/api/communities/" + id + "/members/" + membershipId + "/profile";
  async function profile(membershipId: string, viewer: Person | "owner" = "viewer") {
    const result = await app.request(profilePath(membershipId), { cookie: viewer === "owner" ? owner : people[viewer].cookie });
    expect(result.status).toBe(200);
    return sharedMemberProfileSchema.parse(await result.json());
  }
  return { communityId, read, save, join, write, me, profile, profilePath };
}

/** A community with a short text, a multiline text, a link, and a single choice; a member to write and a viewer to read. */
async function filled(name: string) {
  const s = await scenario(name);
  const short = textField("short");
  const long = textField("multiline");
  const link = linkField();
  const single = choiceField("single");
  const multi = choiceField("multiple", { name: "Helps with" });
  expect((await s.save([short, long, link, single, multi])).status).toBe(200);
  const memberId = s.join("member");
  const viewerId = s.join("viewer");
  const revision = (await s.read()).revision;
  const text = (value: string, shared: boolean, expectedVersion = 0) => ({ expectedRevision: revision, expectedVersion, value, shared });
  const clear = (expectedVersion: number) => ({ expectedRevision: revision, expectedVersion });
  return { ...s, short, long, link, single, multi, memberId, viewerId, revision, text, clear };
}
const entryOf = (communityId: string, membershipId: string, fieldId: string) => app.db.select().from(profileDateEntry)
  .where(eq(profileDateEntry.membershipId, membershipId)).all().find((row) => row.communityId === communityId && row.fieldId === fieldId);

it("owners add text, link, and single choice fields and the format column records each fixed setting", async () => {
  const s = await scenario("Widgets add");
  const short = textField("short");
  const long = textField("multiline");
  const link = linkField();
  const single = choiceField("single");
  const multi = choiceField("multiple", { name: "Helps with" });
  const response = await s.save([short, long, link, single, multi]);
  expect(response.status).toBe(200);
  const settings = profileDateSettingsSchema.parse(await response.json());
  expect(settings.fields).toEqual([short, long, link, single, multi]);
  const stored = (id: string) => app.db.select({ type: profileDateField.type, format: profileDateField.format })
    .from(profileDateField).where(eq(profileDateField.id, id)).get();
  expect(stored(short.id)).toEqual({ type: "text", format: "short" });
  expect(stored(long.id)).toEqual({ type: "text", format: "multiline" });
  expect(stored(link.id)).toEqual({ type: "link", format: "https" });
  expect(stored(single.id)).toEqual({ type: "choice", format: "single" });
  expect(stored(multi.id)).toEqual({ type: "choice", format: "multiple" });
  expect((await s.read()).fields).toEqual(settings.fields);
});

it("a saved text length, choice selection, and type cannot change, and cosmetic edits keep working", async () => {
  const s = await scenario("Widgets fixed");
  const short = textField("short");
  const link = linkField();
  const single = choiceField("single");
  expect((await s.save([short, link, single])).status).toBe(200);
  const before = await s.read();
  const messageOf = async (response: Response) => JSON.stringify(await response.json());
  const length = await s.save([{ ...short, format: "multiline" }, link, single]);
  expect(length.status).toBe(400);
  expect(await messageOf(length)).toContain("A saved text field’s length cannot change.");
  const selection = await s.save([short, link, { ...single, selection: "multiple" }]);
  expect(selection.status).toBe(400);
  expect(await messageOf(selection)).toContain("A saved choice field’s selection cannot change.");
  const asLink = { ...base, id: short.id, type: "link", name: short.name };
  const asText = { ...base, id: link.id, type: "text", name: link.name, format: "short" };
  const asSingleText = { ...base, id: single.id, type: "text", name: single.name, format: "short" };
  for (const fields of [[asLink, link, single], [short, asText, single], [short, link, asSingleText]]) {
    expect((await s.save(fields)).status).toBe(400);
  }
  expect(await s.read()).toEqual(before);
  const renamed = await s.save([{ ...short, name: "Hometown", helpText: "Where you live." }, link, single]);
  expect(renamed.status).toBe(200);
  expect((await s.read()).fields[0]).toMatchObject({ id: short.id, name: "Hometown", format: "short" });
});

it("a stale tab that omits the selection keeps a multiple choice and cannot change a single one", async () => {
  const s = await scenario("Widgets legacy");
  const multi = choiceField("multiple");
  const single = choiceField("single", { name: "Pick one" });
  expect((await s.save([multi, single])).status).toBe(200);
  const { selection: _multi, ...withoutMulti } = multi;
  const { selection: _single, ...withoutSingle } = single;
  expect(_multi).toBe("multiple");
  expect(_single).toBe("single");
  expect((await s.save([withoutMulti, single])).status).toBe(200);
  expect((await s.read()).fields[0]).toMatchObject({ id: multi.id, selection: "multiple" });
  const changed = await s.save([multi, withoutSingle]);
  expect(changed.status).toBe(400);
  expect(JSON.stringify(await changed.json())).toContain("A saved choice field’s selection cannot change.");
  expect((await s.read()).fields[1]).toMatchObject({ id: single.id, selection: "single" });
});

it("a choice stored before single selection existed reads as multiple", async () => {
  const s = await scenario("Widgets stored multiple");
  const choice = choiceField("multiple");
  expect((await s.save([choice])).status).toBe(200);
  app.db.update(profileDateField).set({ format: "multiple" }).where(eq(profileDateField.id, choice.id)).run();
  expect((await s.read()).fields[0]).toEqual(choice);
  const memberId = s.join("member");
  const self = await s.me();
  expect(self.fields[0]).toMatchObject({ type: "choice", selection: "multiple", selectedOptionIds: [] });
  expect(memberId).toBeTruthy();
});

it("only the owner configures text, link, and choice fields", async () => {
  const s = await scenario("Widgets owner only");
  s.join("member");
  const response = await s.save([textField(), linkField()], people.member.cookie);
  expect(response.status).toBe(404);
  expect((await s.read()).fields).toEqual([]);
  expect((await app.request(settingsPath(s.communityId), { cookie: people.member.cookie })).status).toBe(404);
});

it("rejects text and link fields that are not Community Visible or carry other settings", async () => {
  const s = await scenario("Widgets bad fields");
  const bad: SaveField[] = [
    textField("short", { sharing: "member-chooses" }), textField("short", { sharing: "only-me" }),
    textField("short", { format: "long" }), textField("short", { format: undefined }),
    linkField({ sharing: "member-chooses" }), linkField({ format: "https" }),
    choiceField("single", { selection: "many" }),
  ];
  for (const field of bad) expect((await s.save([field])).status).toBe(400);
  expect((await s.read()).revision).toBe(0);
});

it("text and link entries save as a draft nobody else can read", async () => {
  const f = await filled("Widgets drafts");
  expect((await f.write(f.short.id, f.text("Springfield", false))).status).toBe(204);
  expect((await f.write(f.link.id, f.text("example.com/me", false))).status).toBe(204);
  const self = await f.me();
  expect(self.fields.find(({ id }) => id === f.short.id)).toMatchObject({ type: "text", format: "short", sharing: "community-visible", value: "Springfield", shared: false, version: 1 });
  expect(self.fields.find(({ id }) => id === f.link.id)).toMatchObject({ type: "link", value: "https://example.com/me", shared: false, version: 1 });
  expect((await f.profile(f.memberId, "viewer")).fields).toEqual([]);
  expect((await f.profile(f.memberId, "owner")).fields).toEqual([]);
  expect((await f.me("viewer")).fields.find(({ id }) => id === f.short.id)).toMatchObject({ value: null, shared: false, version: 0 });
  expect(JSON.stringify(await f.read())).not.toContain("Springfield");
});

it("text entries publish only when the same save confirms the audience, and keep line breaks", async () => {
  const f = await filled("Widgets publish");
  expect((await f.write(f.short.id, { expectedRevision: f.revision, expectedVersion: 0, value: "Springfield" })).status).toBe(400);
  expect((await f.write(f.short.id, f.text("  Springfield  ", true))).status).toBe(204);
  expect((await f.write(f.long.id, f.text("Line one\r\nLine two\n\nLine four  ", true))).status).toBe(204);
  const expected = [
    { id: f.short.id, name: "Home town", type: "text", format: "short", value: "Springfield", audience: "community-members" },
    { id: f.long.id, name: "About me", type: "text", format: "multiline", value: "Line one\nLine two\n\nLine four", audience: "community-members" },
  ];
  for (const viewer of ["viewer", "owner"] as const) expect((await f.profile(f.memberId, viewer)).fields).toEqual(expected);
  expect((await f.me()).fields.find(({ id }) => id === f.long.id)).toMatchObject({ value: "Line one\nLine two\n\nLine four", shared: true });
  // Changing the value without confirming again unpublishes it.
  expect((await f.write(f.short.id, f.text("Shelbyville", false, 1))).status).toBe(204);
  expect((await f.profile(f.memberId)).fields.map(({ id }) => id)).toEqual([f.long.id]);
  expect((await f.me()).fields.find(({ id }) => id === f.short.id)).toMatchObject({ value: "Shelbyville", shared: false, version: 2 });
  expect((await f.write(f.short.id, f.text("Shelbyville", true, 2))).status).toBe(204);
  expect((await f.profile(f.memberId)).fields.map(({ id }) => id)).toEqual([f.short.id, f.long.id]);
});

it("a short text entry turns line breaks into spaces", async () => {
  const f = await filled("Widgets short");
  expect((await f.write(f.short.id, f.text("one\r\n two\n\nthree", true))).status).toBe(204);
  expect(entryOf(f.communityId, f.memberId, f.short.id)?.value).toBe("one two three");
});

it("text entries enforce the character limit for the field's format", async () => {
  const f = await filled("Widgets limits");
  const tooLong = await f.write(f.short.id, f.text("x".repeat(101), true));
  expect(tooLong.status).toBe(400);
  expect(await tooLong.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { value: ["Use 100 characters or fewer."] } });
  expect((await f.write(f.short.id, f.text("x".repeat(100), true))).status).toBe(204);
  // Length counts UTF-16 units, as the browser's maxLength does: an emoji is two.
  expect((await f.write(f.short.id, f.text("x".repeat(98) + "😀", true, 1))).status).toBe(204);
  expect((await f.write(f.short.id, f.text("x".repeat(99) + "😀", true, 2))).status).toBe(400);
  expect((await f.write(f.short.id, f.text("x".repeat(100), true, 2))).status).toBe(204);
  const long = await f.write(f.long.id, f.text("y".repeat(1001), true));
  expect(long.status).toBe(400);
  expect(await long.json()).toMatchObject({ fieldErrors: { value: ["Use 1000 characters or fewer."] } });
  expect((await f.write(f.long.id, f.text("y".repeat(1000), true))).status).toBe(204);
  // The short limit does not apply to multiline fields, but a short field never takes 101 characters from line breaks.
  expect((await f.write(f.long.id, f.text("z\n".repeat(400) + "z", true, 1))).status).toBe(204);
  const blank = await f.write(f.short.id, f.text("  \n ", true, 3));
  expect(blank.status).toBe(400);
  expect(await blank.json()).toMatchObject({ fieldErrors: { value: ["Enter some text."] } });
  expect(entryOf(f.communityId, f.memberId, f.short.id)).toMatchObject({ value: "x".repeat(100), version: 3 });
});

it("rejects a request value far over the limit before normalizing it", async () => {
  const f = await filled("Widgets caps");
  const text = await f.write(f.long.id, f.text(" ".repeat(50_000) + "x", true));
  expect(text.status).toBe(400);
  expect(await text.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { value: [expect.any(String)] } });
  const link = await f.write(f.link.id, f.text("https://example.com/" + "a".repeat(5000), true));
  expect(link.status).toBe(400);
  expect(await link.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { value: [expect.any(String)] } });
  const started = performance.now();
  const spaces = await f.write(f.short.id, f.text("a" + " ".repeat(1900) + "\n" + " ".repeat(1900) + "b", true));
  expect(spaces.status).toBe(204);
  expect(performance.now() - started).toBeLessThan(2000);
});

it("link entries store an https URL and reject other schemes", async () => {
  const f = await filled("Widgets links");
  expect((await f.write(f.link.id, f.text("Example.com/me", true))).status).toBe(204);
  expect((await f.profile(f.memberId)).fields).toEqual([{
    id: f.link.id, name: "Website", type: "link", value: "https://example.com/me", audience: "community-members",
  }]);
  expect((await f.me()).fields.find(({ id }) => id === f.link.id)).toMatchObject({ value: "https://example.com/me", shared: true, version: 1 });
  const rejected = [
    "http://example.com", "javascript:alert(1)", "mailto:a@example.test", "ftp://example.com", "localhost", "https://u:p@example.com",
    "user@example.com", "https://1.2.3.4", "1.2", "", "https://example.com/" + "a".repeat(2000),
  ];
  for (const value of rejected) {
    const response = await f.write(f.link.id, f.text(value, true, 1));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { value: [expect.any(String)] } });
  }
  const http = await f.write(f.link.id, f.text("http://example.com", true, 1));
  expect(await http.json()).toMatchObject({ fieldErrors: { value: ["Use a link that starts with https://."] } });
  expect(entryOf(f.communityId, f.memberId, f.link.id)).toMatchObject({ value: "https://example.com/me", version: 1 });
});

it("entries only accept the body shape of the field's type", async () => {
  const f = await filled("Widgets shapes");
  const asDate = { expectedRevision: f.revision, expectedVersion: 0, value: "06-01", shared: true, recipientIds: [] };
  expect((await f.write(f.short.id, asDate)).status).toBe(400);
  expect((await f.write(f.short.id, { ...f.text("x", true), recipientIds: [] })).status).toBe(400);
  expect((await f.write(f.short.id, { expectedRevision: f.revision, expectedVersion: 0, optionIds: [], shared: true })).status).toBe(400);
  expect((await f.write(f.link.id, { expectedRevision: f.revision, expectedVersion: 0, optionIds: [randomUUID()], shared: true })).status).toBe(400);
  expect((await f.write(f.single.id, f.text("Chat", true))).status).toBe(400);
});

it("a single choice takes exactly one option and a multiple choice still takes several", async () => {
  const f = await filled("Widgets single");
  const [chat, phone] = f.single.options;
  const [hostA, hostB] = f.multi.options;
  if (!chat || !phone || !hostA || !hostB) throw new Error("Missing option");
  const body = (optionIds: string[], shared: boolean, expectedVersion = 0) => ({ expectedRevision: f.revision, expectedVersion, optionIds, shared });
  const two = await f.write(f.single.id, body([chat.id, phone.id], true));
  expect(two.status).toBe(400);
  expect(await two.json()).toMatchObject({ fieldErrors: { optionIds: ["Choose one option."] } });
  expect(entryOf(f.communityId, f.memberId, f.single.id)).toBeUndefined();
  const repeated = await f.write(f.single.id, body([chat.id, chat.id], true));
  expect(repeated.status).toBe(204);
  expect((await f.write(f.single.id, body([phone.id], true, 1))).status).toBe(204);
  expect((await f.profile(f.memberId)).fields).toEqual([{
    id: f.single.id, name: "Preferred contact", type: "choice", choices: ["Phone"], audience: "community-members",
  }]);
  expect((await f.me()).fields.find(({ id }) => id === f.single.id)).toMatchObject({ selection: "single", selectedOptionIds: [phone.id], shared: true });
  expect((await f.write(f.multi.id, body([hostA.id, hostB.id], true))).status).toBe(204);
});

it("removing the chosen option of a single choice unpublishes the entry", async () => {
  const f = await filled("Widgets single remove");
  const [chat, phone, email] = f.single.options;
  if (!chat || !phone || !email) throw new Error("Missing option");
  const body = { expectedRevision: f.revision, expectedVersion: 0, optionIds: [chat.id], shared: true };
  expect((await f.write(f.single.id, body)).status).toBe(204);
  expect((await f.profile(f.memberId)).fields).toHaveLength(1);
  const trimmed = { ...f.single, options: [phone, email] };
  expect((await f.save([f.short, f.long, f.link, trimmed, f.multi])).status).toBe(200);
  expect((await f.profile(f.memberId)).fields).toEqual([]);
  expect((await f.me()).fields.find(({ id }) => id === f.single.id)).toMatchObject({ selectedOptionIds: [], shared: false, version: 2 });
});

it("archiving unpublishes text and link values, lists them privately, and restoring keeps them as drafts", async () => {
  const f = await filled("Widgets archive");
  expect((await f.write(f.short.id, f.text("Springfield", true))).status).toBe(204);
  expect((await f.write(f.link.id, f.text("example.com", true))).status).toBe(204);
  expect((await f.profile(f.memberId)).fields).toHaveLength(2);
  const all = [f.short, f.long, f.link, f.single, f.multi];
  const archive = (...ids: string[]) => all.map((field) => ({ ...field, archived: ids.includes(field.id) }));
  expect((await f.save(archive(f.short.id, f.link.id))).status).toBe(200);
  const self = await f.me();
  expect(self.fields.some(({ id }) => id === f.short.id || id === f.link.id)).toBe(false);
  // Archived fields share a position, so their order is not defined.
  expect(self.inactiveEntries).toHaveLength(2);
  expect(self.inactiveEntries).toEqual(expect.arrayContaining([
    { id: f.short.id, name: "Home town", helpText: "", type: "text", format: "short", value: "Springfield", version: 2 },
    { id: f.link.id, name: "Website", helpText: "", type: "link", value: "https://example.com/", version: 2 },
  ]));
  expect((await f.profile(f.memberId)).fields).toEqual([]);
  const revision = (await f.read()).revision;
  const saveArchived = await f.write(f.short.id, { expectedRevision: revision, expectedVersion: 2, value: "Nope", shared: true });
  expect(saveArchived.status).toBe(409);
  expect(await saveArchived.json()).toMatchObject({ code: "PROFILE_DATE_ENTRY_UNAVAILABLE" });
  expect((await f.write(f.link.id, { expectedRevision: revision, expectedVersion: 2 }, "member", "DELETE")).status).toBe(204);
  expect((await f.me()).inactiveEntries.map(({ id }) => id)).toEqual([f.short.id]);
  expect((await f.save(archive())).status).toBe(200);
  const restored = (await f.me()).fields.find(({ id }) => id === f.short.id);
  expect(restored).toMatchObject({ value: "Springfield", shared: false, version: 2 });
  expect((await f.profile(f.memberId)).fields).toEqual([]);
  const oldVersion = await f.write(f.short.id, { expectedRevision: (await f.read()).revision, expectedVersion: 1, value: "Springfield", shared: true });
  expect(oldVersion.status).toBe(409);
  expect(await oldVersion.json()).toMatchObject({ code: "PROFILE_DATE_ENTRY_STALE" });
  expect(entryOf(f.communityId, f.memberId, f.short.id)).toMatchObject({ shared: false, version: 2 });
});

it("text and link entries clear, and an earlier save cannot recreate them", async () => {
  const f = await filled("Widgets clear");
  expect((await f.write(f.short.id, f.text("Springfield", true))).status).toBe(204);
  expect((await f.write(f.short.id, f.clear(1), "member", "DELETE")).status).toBe(204);
  expect((await f.me()).fields.find(({ id }) => id === f.short.id)).toMatchObject({ value: null, shared: false, version: 2 });
  expect((await f.profile(f.memberId)).fields).toEqual([]);
  expect((await f.write(f.short.id, f.text("Again", true, 1))).status).toBe(409);
});

it("rejects stale revisions and versions for text and link entries", async () => {
  const f = await filled("Widgets stale");
  expect((await f.write(f.short.id, f.text("Springfield", true))).status).toBe(204);
  const staleVersion = await f.write(f.short.id, f.text("Other", true, 0));
  expect(staleVersion.status).toBe(409);
  expect(await staleVersion.json()).toMatchObject({ code: "PROFILE_DATE_ENTRY_STALE" });
  const staleRevision = await f.write(f.link.id, { ...f.text("example.com", true), expectedRevision: f.revision + 1 });
  expect(staleRevision.status).toBe(409);
  expect(entryOf(f.communityId, f.memberId, f.short.id)).toMatchObject({ value: "Springfield", version: 1 });
});

it("text and link entries stay inside their community and membership", async () => {
  const f = await filled("Widgets isolation");
  const other = await filled("Widgets isolation elsewhere");
  expect((await f.write(f.short.id, f.text("Springfield", true))).status).toBe(204);
  // A member of one community cannot save to another community's field through their own community.
  expect((await f.write(other.short.id, f.text("Nope", true))).status).toBe(404);
  expect(entryOf(f.communityId, f.memberId, other.short.id)).toBeUndefined();
  // Nor can a non-member read, write, or view anything.
  const outsider = (path: string, method = "GET", json?: object) => app.request(path, { cookie: people.outsider.cookie, method, ...(json ? { json } : {}) });
  expect((await outsider("/api/communities/" + f.communityId + "/profile-dates/me")).status).toBe(404);
  expect((await outsider("/api/communities/" + f.communityId + "/profile-dates/me/" + f.short.id, "PUT", f.text("Nope", true))).status).toBe(404);
  expect((await outsider(f.profilePath(f.memberId))).status).toBe(404);
  expect((await app.request(f.profilePath(f.memberId, other.communityId), { cookie: people.viewer.cookie })).status).toBe(404);
  const suspended = app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, f.memberId)).run();
  expect(suspended.changes).toBe(1);
  expect((await app.request(f.profilePath(f.memberId), { cookie: people.viewer.cookie })).status).toBe(404);
});
