import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { membership } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { CommunitiesModule } from "./communities.module.js";

let app: FeatureTestApp;

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [CommunitiesModule.register(db, auth, join(tmpdir(), "folkstead-help-" + randomUUID()))]);
});

afterAll(async () => app?.close());

function person(name: string) {
  const email = `${name}@example.test`;
  const id = app.register(email);
  return { id, cookie: app.signIn(email) };
}

function endpoints(communityId: string) {
  const read = `/api/communities/${communityId}/help`;
  const settings = `/api/communities/${communityId}/settings/help`;
  const save = (cookie: string, json: object) => app.request(settings, { method: "PUT", cookie, json });
  return { read, settings, save };
}

function question(title: string, answer = "Ask at the welcome table.") {
  return { id: randomUUID(), question: title, answer };
}

it("publishes ordered questions with stable IDs only to active members of that community", async () => {
  const owner = person("author");
  const member = person("reader");
  const outsider = person("other-community-owner");
  const communityId = app.createCommunity(owner.id, "Garden");
  const otherId = app.createCommunity(outsider.id, "Lakeside");
  const memberId = app.join(communityId, member.id, "Reader");
  app.join(otherId, owner.id, "Visitor");
  const { read, settings, save } = endpoints(communityId);
  const first = question("How do I volunteer?", "First line\n<strong>Second line</strong>");
  const second = question("When do we meet?");

  expect(await (await app.request(settings, { cookie: owner.cookie })).json()).toEqual({ questions: [], revision: 0 });
  expect(await (await app.request(read, { cookie: member.cookie })).json()).toEqual({ questions: [] });
  expect((await save(owner.cookie, { questions: [first, second], revision: 0 })).status).toBe(200);
  const edited = { ...first, question: "Where can I volunteer?" };
  expect(await (await save(owner.cookie, { questions: [second, edited], revision: 1 })).json())
    .toEqual({ questions: [second, edited], revision: 2 });
  expect(await (await app.request(read, { cookie: member.cookie })).json()).toEqual({ questions: [second, edited] });
  expect(await (await app.request(endpoints(otherId).read, { cookie: owner.cookie })).json()).toEqual({ questions: [] });
  expect((await app.request(read)).status).toBe(401);
  expect((await app.request(read, { cookie: outsider.cookie })).status).toBe(404);
  expect((await app.request(settings, { cookie: member.cookie })).status).toBe(404);
  expect((await save(member.cookie, { questions: [], revision: 2 })).status).toBe(404);
  expect((await endpoints(otherId).save(owner.cookie, { questions: [edited], revision: 0 })).status).toBe(404);

  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberId)).run();
  expect((await app.request(read, { cookie: member.cookie })).status).toBe(404);
  expect(await (await save(owner.cookie, { questions: [], revision: 2 })).json()).toEqual({ questions: [], revision: 3 });
});

it("validates the limit and IDs and prevents concurrent saves from overwriting each other", async () => {
  const owner = person("concurrent-author");
  const { save, read } = endpoints(app.createCommunity(owner.id, "Orchard"));
  const first = question("Where do we meet?");
  const many = Array.from({ length: 30 }, (_, index) => question(`Question ${index + 1}`, "a".repeat(2000)));
  for (const questions of [
    [...many, first],
    [first, { ...first, question: "Duplicate ID" }],
    [{ ...first, id: "getting-started" }],
    [{ ...first, question: " " }],
    [{ ...first, question: "q".repeat(201) }],
    [{ ...first, answer: " " }],
    [{ ...first, answer: "a".repeat(2001) }],
  ]) {
    expect((await save(owner.cookie, { revision: 0, questions })).status).toBe(400);
  }
  const second = question("Who can open the hall?");
  const writes = await Promise.all([first, second].map((entry) => save(owner.cookie, { revision: 0, questions: [entry] })));
  expect(writes.map(({ status }) => status).sort()).toEqual([200, 409]);
  const winner = writes[0]?.ok ? first : second;
  expect(await (await save(owner.cookie, { revision: 0, questions: [winner] })).json()).toEqual({ questions: [winner], revision: 1 });
  expect(await (await app.request(read, { cookie: owner.cookie })).json()).toEqual({ questions: [winner] });
  expect(await (await save(owner.cookie, { revision: 1, questions: many })).json()).toEqual({ questions: many, revision: 2 });
  const stale = await save(owner.cookie, { revision: 1, questions: [] });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ code: "COMMUNITY_SETTINGS_CONFLICT" });
  expect(await (await app.request(read, { cookie: owner.cookie })).json()).toEqual({ questions: many });
});

it("uses the current delegated Settings permission for both reading and saving the editor", async () => {
  const owner = person("delegating-owner");
  const editor = person("delegated-editor");
  const communityId = app.createCommunity(owner.id, "Community with editors");
  const otherId = app.createCommunity(owner.id, "Other settings");
  const editorId = app.join(communityId, editor.id, "Editor");
  app.join(otherId, editor.id, "Member");
  app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, editorId)).run();
  const { read, settings, save } = endpoints(communityId);
  const entry = question("Who has the keys?");

  expect((await app.request(settings, { cookie: editor.cookie })).status).toBe(200);
  expect((await save(editor.cookie, { revision: 0, questions: [entry] })).status).toBe(200);
  expect((await endpoints(otherId).save(editor.cookie, { revision: 0, questions: [entry] })).status).toBe(404);

  const revoked = await app.request(`/api/communities/${communityId}/settings/admin-permissions`, {
    method: "PATCH", cookie: owner.cookie, json: { permission: "settings", allowed: false, expectedAllowed: true },
  });
  expect(revoked.status).toBe(200);
  expect((await app.request(settings, { cookie: editor.cookie })).status).toBe(404);
  expect((await save(editor.cookie, { revision: 1, questions: [] })).status).toBe(404);
  expect(await (await app.request(read, { cookie: editor.cookie })).json()).toEqual({ questions: [entry] });
  expect(await (await save(owner.cookie, { revision: 1, questions: [] })).json()).toEqual({ questions: [], revision: 2 });
});
