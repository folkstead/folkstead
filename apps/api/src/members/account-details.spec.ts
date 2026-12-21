import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { accountHeader } from "#contracts/account";
import { accountDetails } from "#members/api";
import { user } from "#platform/api/schema";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const path = "/api/account/details";
const blank = { displayName: null, aboutMe: null, interests: null, town: null, website: null, birthday: null };
const fields = {
  displayName: { value: "Personal nickname", preference: "suggest" },
  aboutMe: { value: "Private introduction", preference: "community" },
  interests: { value: "Private interests", preference: "skip" },
  town: { value: "Private town", preference: "private" },
  website: { value: "https://private.example.org/", preference: "private" },
  birthday: { value: "02-29", preference: "private" },
};
let app: TestApp;
let owner: Person;
let member: Person;
const read = (person: Person) => app.request(path, { cookie: person.cookie });
const write = (person: Person, expectedRevision: number, details: object) =>
  app.request(path, { cookie: person.cookie, method: "PUT", json: { expectedRevision, details } });

beforeAll(async () => {
  app = await openTestApp({ staffEmails: ["owner@example.test"] });
  owner = await createPerson(app, "owner@example.test");
  member = await createPerson(app, "member@example.test");
});
afterAll(async () => app?.close());

it("starts empty even with a signup name and requires the session account for reads and writes", async () => {
  expect((await app.request(path)).status).toBe(401);
  expect((await app.request(path, { method: "PUT", json: { expectedRevision: 0, details: fields } })).status).toBe(401);
  const response = await read(owner);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ revision: 0, details: blank });
  for (const method of ["GET", "PUT"]) {
    const stale = await app.request(path, { method, cookie: owner.cookie, headers: { [accountHeader]: member.accountId },
      ...(method === "PUT" ? { json: { expectedRevision: 0, details: fields } } : {}) });
    expect(stale.status).toBe(409);
  }
});

it("rejects unknown data, invalid values, recipient lists and impossible future audiences", async () => {
  for (const invalid of [
    { accountId: member.accountId }, { birthday: { value: "02-30", preference: "private" } },
    { birthday: { value: "1980-03-12", preference: "private" } },
    { birthday: { value: "04-23", preference: "community" } },
    { birthday: { ...fields.birthday, celebrate: true } },
    { aboutMe: { ...fields.aboutMe, recipientIds: [member.accountId] } },
    { displayName: { value: "  ", preference: "suggest" } }, { displayName: { value: "Pat", preference: "private" } },
    { website: { value: "javascript:alert(1)", preference: "skip" } },
    { town: { value: "x".repeat(101), preference: "community" } },
  ]) expect((await write(owner, 0, { ...blank, ...invalid })).status).toBe(400);
});

it("keeps saved defaults out of membership, directory, owner, staff and session projections", async () => {
  const communityId = await createCommunity(app, owner, "Private details");
  const membershipId = addMember(app, communityId, member, "Local name");
  const base = "/api/communities/" + communityId;
  const endpoints: [string, string][] = [
    [member.cookie, "/api/session"], [member.cookie, "/api/me/communities"], [owner.cookie, base + "/members"],
    [owner.cookie, base + "/members/access"], [owner.cookie, base + "/members/" + membershipId + "/profile"],
    [owner.cookie, "/api/staff/communities/" + communityId],
  ];
  const projections = () => Promise.all(endpoints.map(async ([cookie, url]) => {
    const response = await app.request(url, { cookie });
    expect(response.status, url).toBe(200);
    const data: unknown = await response.json();
    return data;
  }));
  const before = await projections();
  expect((await write(member, 0, fields)).status).toBe(200);
  expect(await (await read(member)).json()).toEqual({ revision: 1, details: fields });
  expect(await projections()).toEqual(before);
  expect(await (await app.request(path + "?accountId=" + member.accountId, { cookie: owner.cookie })).json())
    .toEqual({ revision: 0, details: blank });
  app.db.transaction((tx) => app.memberLifecycle().accountDeleted(tx, member.accountId));
  expect(await (await read(member)).json()).toEqual({ revision: 0, details: blank });
});

it("allows only one writer at a revision, including first save and after clearing", async () => {
  const person = await createPerson(app, "two-devices@example.test");
  for (const revision of [0, 1]) {
    const results = await Promise.all([write(person, revision, fields), write(person, revision, blank)]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(await (await read(person)).json()).toEqual({ revision: revision + 1, details: results[0].ok ? fields : blank });
  }
  expect((await write(person, 2, blank)).status).toBe(200);
  expect((await write(person, 0, fields)).status).toBe(409);
  expect(await (await read(person)).json()).toEqual({ revision: 3, details: blank });
});

it("deletes only the affected account's details on lifecycle cleanup or direct user deletion", async () => {
  const first = await createPerson(app, "first-delete@example.test");
  const second = await createPerson(app, "second-delete@example.test");
  for (const person of [first, second]) expect((await write(person, 0, fields)).status).toBe(200);
  app.db.transaction((tx) => app.memberLifecycle().accountDeleted(tx, first.accountId));
  expect(await (await read(first)).json()).toEqual({ revision: 0, details: blank });
  expect(await (await read(second)).json()).toEqual({ revision: 1, details: fields });
  app.db.delete(user).where(eq(user.id, second.accountId)).run();
  expect(app.db.select().from(accountDetails).where(eq(accountDetails.accountId, second.accountId)).get()).toBeUndefined();
});
