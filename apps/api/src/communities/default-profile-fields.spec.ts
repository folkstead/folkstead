import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { seedDefaultProfileFields } from "#profile-dates/api";
import { profileDateSettingsSchema } from "#profile-dates/contracts";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;

beforeAll(async () => {
  app = await openTestApp();
  await app.register("default-fields-owner@example.test");
});

afterAll(async () => app?.close());

it("seeds default About and Dates profile sections and fields when creating a community", async () => {
  const cookie = await app.signIn("default-fields-owner@example.test");
  const created = await app.request("/api/communities", {
    cookie,
    headers: { "idempotency-key": randomUUID() },
    json: { name: "Fresh Garden", purpose: "Meet neighbors", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
  });
  expect(created.status).toBe(201);
  const { id } = communitySchema.parse(await created.json());

  const settingsResponse = await app.request(`/api/communities/${id}/profile-dates/settings`, { cookie });
  expect(settingsResponse.status).toBe(200);
  const settings = profileDateSettingsSchema.parse(await settingsResponse.json());
  expect(settings.revision).toBe(1);

  expect(settings.layout.sections.map(({ name, icon }) => ({ name, icon }))).toEqual([
    { name: "About", icon: "info" },
    { name: "Dates", icon: null },
  ]);

  const byId = new Map(settings.fields.map((field) => [field.id, field]));
  const [about, dates] = settings.layout.sections;
  expect(about?.fieldIds.map((fieldId) => byId.get(fieldId)?.name)).toEqual([
    "About Me",
    "Interests",
    "Town or Region",
    "Website",
  ]);
  expect(dates?.fieldIds.map((fieldId) => byId.get(fieldId)?.name)).toEqual(["Birthday"]);

  expect(settings.fields).toHaveLength(5);
  expect(settings.fields).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "About Me", type: "text", format: "multiline", sharing: "community-visible", required: false, archived: false }),
    expect.objectContaining({ name: "Interests", type: "text", format: "short", sharing: "community-visible", required: false, archived: false }),
    expect.objectContaining({ name: "Town or Region", type: "text", format: "short", sharing: "community-visible", required: false, archived: false }),
    expect.objectContaining({ name: "Website", type: "link", sharing: "community-visible", required: false, archived: false }),
    expect.objectContaining({ name: "Birthday", type: "date", format: "month-day", sharing: "selected-or-community", required: false, archived: false }),
  ]));

  // Calling the seeder again leaves existing settings untouched.
  app.db.transaction((tx) => seedDefaultProfileFields(tx, id));
  const afterSecond = profileDateSettingsSchema.parse(await (await app.request(`/api/communities/${id}/profile-dates/settings`, { cookie })).json());
  expect(afterSecond).toEqual(settings);
});
