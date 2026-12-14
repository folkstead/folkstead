import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { communityPagesSettingsSchema } from "#contracts/community-pages";
import { membership } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { CommunitiesModule } from "./communities.module.js";

let app: FeatureTestApp;

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [CommunitiesModule.register(db, auth, join(tmpdir(), "folkstead-pages-" + randomUUID()))]);
});

afterAll(async () => app?.close());

function person(name: string) {
  const email = `${name}@example.test`;
  const id = app.register(email);
  return { id, cookie: app.signIn(email) };
}

function endpoints(communityId: string) {
  const prefix = `/api/communities/${communityId}`;
  const read = prefix + "/pages";
  const settings = prefix + "/settings/pages";
  return {
    read, settings,
    page: (id: string) => read + "/" + id,
    save: (cookie: string, json: object) => app.request(settings, { method: "PUT", cookie, json }),
  };
}

function page(title: string, body = "Ask at the welcome table.") {
  return { id: randomUUID(), title, body };
}

it("publishes ordered pages and keeps a stable, members-only address through edits and moves", async () => {
  const owner = person("page-author");
  const member = person("page-reader");
  const outsider = person("other-community-owner");
  const communityId = app.createCommunity(owner.id, "Garden");
  const otherId = app.createCommunity(outsider.id, "Lakeside");
  const memberId = app.join(communityId, member.id, "Reader");
  app.join(otherId, owner.id, "Visitor");
  const { read, settings, page: address, save } = endpoints(communityId);
  const first = page("Volunteering", "First line\n<strong>Second line</strong>");
  const second = page("Expenses");
  const firstLink = address(first.id);

  expect(await (await app.request(settings, { cookie: owner.cookie })).json()).toEqual({ pages: [], revision: 0 });
  expect(await (await app.request(read, { cookie: member.cookie })).json()).toEqual({ pages: [] });
  expect((await save(owner.cookie, { pages: [first, second], revision: 0 })).status).toBe(200);
  const edited = { ...first, title: "Saturday volunteering" };
  expect((await save(owner.cookie, { pages: [second, edited], revision: 1 })).status).toBe(200);
  expect(await (await app.request(read, { cookie: member.cookie })).json()).toEqual({
    pages: [{ id: second.id, title: second.title }, { id: edited.id, title: edited.title }],
  });
  expect(await (await app.request(firstLink, { cookie: member.cookie })).json()).toEqual(edited);
  expect((await app.request(endpoints(otherId).page(first.id), { cookie: owner.cookie })).status).toBe(404);
  for (const path of [read, firstLink, settings]) {
    expect((await app.request(path)).status).toBe(401);
    expect((await app.request(path, { cookie: outsider.cookie })).status).toBe(404);
  }
  expect((await app.request(settings, { cookie: member.cookie })).status).toBe(404);
  expect((await save(member.cookie, { pages: [], revision: 2 })).status).toBe(404);
  expect((await endpoints(otherId).save(owner.cookie, { pages: [edited], revision: 0 })).status).toBe(404);

  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberId)).run();
  expect((await app.request(read, { cookie: member.cookie })).status).toBe(404);
  expect((await app.request(firstLink, { cookie: member.cookie })).status).toBe(404);
  expect((await save(owner.cookie, { pages: [second], revision: 2 })).status).toBe(200);
  expect((await app.request(firstLink, { cookie: owner.cookie })).status).toBe(404);
});

it("validates limits and IDs and protects the ordered list and content timestamps from stale saves", async () => {
  const owner = person("page-revision-author");
  const { save } = endpoints(app.createCommunity(owner.id, "Orchard"));
  const first = page("Garden rules");
  const second = page("Tool shed");
  const many = Array.from({ length: 10 }, (_, index) => page(`Page ${index + 1}`, "a".repeat(10_000)));
  for (const pages of [
    [...many, first], [first, { ...first, title: "Duplicate ID" }], [{ ...first, id: "purpose" }],
    [{ ...first, title: " " }], [{ ...first, title: "t".repeat(81) }],
    [{ ...first, body: " " }], [{ ...first, body: "b".repeat(10_001) }],
    [{ ...first, updatedAt: "2000-01-01T00:00:00.000Z" }],
  ]) {
    expect((await save(owner.cookie, { revision: 0, pages })).status).toBe(400);
  }
  const writes = await Promise.all([[first], [second]].map((pages) => save(owner.cookie, { revision: 0, pages })));
  expect(writes.map(({ status }) => status).sort()).toEqual([200, 409]);
  const winner = writes[0]?.ok ? first : second;
  const winningResponse = writes.find((response) => response.ok);
  const published = communityPagesSettingsSchema.parse(await winningResponse?.json());
  expect(published.revision).toBe(1);
  expect(published.pages).toHaveLength(1);
  expect(published.pages[0]).toMatchObject(winner);
  expect(await (await save(owner.cookie, { revision: 0, pages: [winner] })).json()).toEqual(published);
  const stale = await save(owner.cookie, { revision: 0, pages: [] });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ code: "COMMUNITY_SETTINGS_CONFLICT" });
  const otherPages = many.slice(1);
  const ordered = communityPagesSettingsSchema.parse(await (await save(owner.cookie, { revision: 1, pages: [winner, ...otherPages] })).json());
  expect(ordered.revision).toBe(2);
  expect(ordered.pages[0]).toEqual(published.pages[0]);
  const reordered: unknown = await (await save(owner.cookie, { revision: 2, pages: [...otherPages, winner] })).json();
  expect(reordered).toEqual({ pages: [...ordered.pages.slice(1), ordered.pages[0]], revision: 3 });
  const changed = { ...winner, body: "Bring spare tools." };
  const later = new Date(Date.now() + 10_000);
  vi.setSystemTime(later);
  try {
    const edited: unknown = await (await save(owner.cookie, { revision: 3, pages: [...otherPages, changed] })).json();
    expect(edited).toEqual({ pages: [...ordered.pages.slice(1), { ...changed, updatedAt: later.toISOString() }], revision: 4 });
  } finally {
    vi.useRealTimers();
  }
});

it("requires the current delegated Settings permission on every editor request", async () => {
  const owner = person("pages-delegating-owner");
  const editor = person("pages-delegated-editor");
  const communityId = app.createCommunity(owner.id, "Community with page editors");
  const editorId = app.join(communityId, editor.id, "Editor");
  app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, editorId)).run();
  const { page: address, settings, save } = endpoints(communityId);
  const entry = page("Who has the keys?");

  expect((await app.request(settings, { cookie: editor.cookie })).status).toBe(200);
  expect((await save(editor.cookie, { revision: 0, pages: [entry] })).status).toBe(200);
  const revoked = await app.request(`/api/communities/${communityId}/settings/admin-permissions`, {
    method: "PATCH", cookie: owner.cookie, json: { permission: "settings", allowed: false, expectedAllowed: true },
  });
  expect(revoked.status).toBe(200);
  expect((await app.request(settings, { cookie: editor.cookie })).status).toBe(404);
  expect((await save(editor.cookie, { revision: 1, pages: [] })).status).toBe(404);
  expect(await (await app.request(address(entry.id), { cookie: editor.cookie })).json()).toEqual(entry);
  expect((await save(owner.cookie, { revision: 1, pages: [] })).status).toBe(200);
});
