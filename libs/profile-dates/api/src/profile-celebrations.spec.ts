import { randomUUID } from "node:crypto";
import { Inject, Injectable, Module } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  celebrationConsentSchema, celebrationSettingsSchema, profileDateSettingsSchema, selfProfileDatesSchema,
} from "#profile-dates/contracts";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community, membership, user } from "#platform/api/schema";
import { ProfileDatesModule } from "./profile-dates.module.js";
import { celebrationCandidates, celebrationCommunities, ProfileCelebrationChanges, ProfileCelebrationChangesModule } from "./profile-celebrations.js";
import { profileCelebrationConsent, profileCelebrationSettings } from "./schema.js";

// Counts how many times the change signal fires, through the one instance Profile Dates and Chat share.
const signals = { count: 0 };
@Injectable()
class SignalProbe {
  constructor(@Inject(ProfileCelebrationChanges) changes: ProfileCelebrationChanges) {
    changes.subscribe(() => { signals.count += 1; });
  }
}
@Module({ imports: [ProfileCelebrationChangesModule], providers: [SignalProbe] })
class SignalProbeModule {}

let app: FeatureTestApp;
let owner: string;
let ownerAccountId: string;
let member: string;
let memberAccountId: string;
let other: string;

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [ProfileDatesModule.register(db, auth), { module: SignalProbeModule }]);
  ownerAccountId = app.register("celebration-owner@example.test");
  memberAccountId = app.register("celebration-member@example.test");
  app.register("celebration-other@example.test");
  owner = app.signIn("celebration-owner@example.test");
  member = app.signIn("celebration-member@example.test");
  other = app.signIn("celebration-other@example.test");
});

afterAll(async () => { await app.close(); });

const base = (id: string) => "/api/communities/" + id + "/profile-dates";
const celebrationsPath = (id: string) => base(id) + "/celebrations";
const consentPath = (id: string, fieldId: string) => base(id) + "/me/" + fieldId + "/celebration";
const none = { fieldId: null } as const;
// The Celebrations feature switch is saved on the Features page, which this app does not serve, so specs set it directly.
const setCelebrations = (id: string, mode: "on" | "off", availability = "{}") =>
  app.db.update(community).set({ featureSwitches: JSON.stringify({ celebrations: mode }), featureAvailability: availability }).where(eq(community.id, id)).run();

function setup(name: string) {
  const id = app.createCommunity(ownerAccountId, name, "Organizer");
  const membershipId = app.join(id, memberAccountId, "Dana");
  const date = (fieldName: string, format: "full-date" | "month-day", archived = false) => ({
    id: randomUUID(), name: fieldName, type: "date" as const, format, helpText: "", archived, sharing: "member-chooses" as const,
  });
  const sober = date("Sober Date", "full-date");
  const anniversary = date("Anniversary", "full-date");
  const archivedDate = date("Old date", "full-date", true);
  const birthday = date("Birthday", "month-day");
  const nickname = { id: randomUUID(), name: "Nickname", type: "text" as const, format: "short" as const, helpText: "", archived: false, sharing: "community-visible" as const };
  const fields = [birthday, nickname, anniversary, sober, archivedDate];
  const layout = (hidden: string[] = []) => {
    const show = (...ids: string[]) => ids.filter((fieldId) => !hidden.includes(fieldId));
    return { sections: [
      { id: randomUUID(), name: "Recovery", icon: null, fieldIds: show(sober.id), subsections: [{ id: randomUUID(), name: "Later", fieldIds: show(anniversary.id) }] },
      { id: randomUUID(), name: "About", icon: null, fieldIds: show(birthday.id, nickname.id), subsections: [] },
    ] };
  };
  // Saves the layout (with the given fields archived) and returns the new revision.
  async function saveLayout(expectedRevision: number, archive: string[] = []) {
    const response = await app.request(base(id) + "/settings", {
      method: "PUT", cookie: owner, json: {
        expectedRevision, fields: fields.map((field) => ({ ...field, archived: field.archived || archive.includes(field.id) })), layout: layout([...archive, archivedDate.id]),
      },
    });
    expect(response.status).toBe(200);
    return profileDateSettingsSchema.parse(await response.json()).revision;
  }
  return { id, membershipId, sober, anniversary, birthday, nickname, archivedDate, saveLayout };
}

const putSettings = (id: string, json: object, cookie = owner) => app.request(celebrationsPath(id), { method: "PUT", cookie, json });
const putConsent = (id: string, fieldId: string, json: object, cookie = member) => app.request(consentPath(id, fieldId), { method: "PUT", cookie, json });
async function saveEntry(id: string, fieldId: string, value: string, expectedRevision: number, expectedVersion = 0, shared = false, cookie = member) {
  const response = await app.request(base(id) + "/me/" + fieldId, { method: "PUT", cookie, json: { expectedRevision, expectedVersion, value, shared } });
  expect(response.status).toBe(204);
}
async function ownCelebration(id: string, cookie = member) {
  const response = await app.request(base(id) + "/me", { cookie });
  expect(response.status).toBe(200);
  return selfProfileDatesSchema.parse(await response.json()).celebration;
}
const candidatesIn = (id: string) => celebrationCandidates(app.db).filter(({ communityId }) => communityId === id);

it("starts with no field and lists only active full-date fields, in layout order, to the owner", async () => {
  const { id, sober, anniversary, saveLayout } = setup("Defaults");
  const read = async () => celebrationSettingsSchema.parse(await (await app.request(celebrationsPath(id), { cookie: owner })).json());
  // Nothing is listed until the community has a layout.
  expect(await read()).toEqual({ ...none, fields: [] });
  await saveLayout(0);
  // The Sober Date is in the first section and the Anniversary in its subsection; the Birthday, the text field, and the archived date are not offered.
  expect(await read()).toEqual({ ...none, fields: [{ id: sober.id, name: "Sober Date" }, { id: anniversary.id, name: "Anniversary" }] });
  expect(app.db.select().from(profileCelebrationSettings).where(eq(profileCelebrationSettings.communityId, id)).all()).toEqual([]);
});

it("is for the owner of that community only", async () => {
  const first = setup("Owner only");
  const second = setup("Elsewhere");
  await first.saveLayout(0);
  await second.saveLayout(0);
  const turnOn = { fieldId: first.sober.id, expected: none };
  expect((await app.request(celebrationsPath(first.id))).status).toBe(401);
  expect((await app.request(celebrationsPath(first.id), { method: "PUT", json: turnOn })).status).toBe(401);
  for (const cookie of [member, other]) {
    expect((await app.request(celebrationsPath(first.id), { cookie })).status).toBe(404);
    expect((await putSettings(first.id, turnOn, cookie)).status).toBe(404);
  }
  // The owner of one community learns nothing of, and changes nothing in, another.
  const outsider = app.register("celebration-outsider@example.test");
  const outsiderCookie = app.signIn("celebration-outsider@example.test");
  app.createCommunity(outsider, "Outsider's own", "Outsider");
  expect((await app.request(celebrationsPath(first.id), { cookie: outsiderCookie })).status).toBe(404);
  expect((await putSettings(first.id, turnOn, outsiderCookie)).status).toBe(404);
  // A field of another community is not eligible here.
  const foreign = await putSettings(first.id, { fieldId: second.sober.id, expected: none });
  expect(foreign.status).toBe(400);
  expect(await (await app.request(celebrationsPath(first.id), { cookie: owner })).json()).toMatchObject(none);
  expect(app.db.select().from(profileCelebrationSettings).where(eq(profileCelebrationSettings.communityId, first.id)).all()).toEqual([]);
});

it("saves the chosen field with the expected value, whatever the switch says, and leaves the layout revision alone", async () => {
  const { id, sober, anniversary, birthday, nickname, archivedDate, saveLayout } = setup("Saving");
  const revision = await saveLayout(0);
  const layoutRevision = async () => profileDateSettingsSchema.parse(await (await app.request(base(id) + "/settings", { cookie: owner })).json()).revision;
  const before = signals.count;

  // Celebrations is off by default; the owner still chooses the date it will use.
  for (const fieldId of [birthday.id, nickname.id, archivedDate.id, randomUUID()]) {
    const refused = await putSettings(id, { fieldId, expected: none });
    expect(refused.status, fieldId).toBe(400);
  }
  expect((await putSettings(id, { fieldId: sober.id })).status).toBe(400);
  expect((await putSettings(id, { fieldId: sober.id, expected: none, extra: true })).status).toBe(400);
  expect((await putSettings(id, { celebrations: "on", fieldId: sober.id, expected: none })).status).toBe(400);
  expect(signals.count).toBe(before);

  const saved = await putSettings(id, { fieldId: sober.id, expected: none });
  expect(saved.status).toBe(200);
  expect(celebrationSettingsSchema.parse(await saved.json())).toMatchObject({ fieldId: sober.id });
  expect(signals.count).toBe(before + 1);
  expect(await layoutRevision()).toBe(revision);

  // The same value again is a no-op that succeeds, with no signal; a stale expectation conflicts.
  expect((await putSettings(id, { fieldId: sober.id, expected: none })).status).toBe(200);
  expect(signals.count).toBe(before + 1);
  const stale = await putSettings(id, { fieldId: anniversary.id, expected: none });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ code: "COMMUNITY_SETTINGS_CONFLICT" });
  expect(celebrationSettingsSchema.parse(await (await app.request(celebrationsPath(id), { cookie: owner })).json())).toMatchObject({ fieldId: sober.id });

  setCelebrations(id, "on");
  expect((await putSettings(id, { fieldId: anniversary.id, expected: { fieldId: sober.id } })).status).toBe(200);
  expect((await putSettings(id, { fieldId: null, expected: { fieldId: anniversary.id } })).status).toBe(200);
  expect(await layoutRevision()).toBe(revision);
});

it("lets a member consent only for the celebrated field, withdraw any time, and see only their own consent", async () => {
  const { id, sober, anniversary, birthday, saveLayout } = setup("Consent");
  const revision = await saveLayout(0);
  expect(await ownCelebration(id)).toBeNull();
  setCelebrations(id, "on");

  // Nothing is celebrated yet, so consent is refused, but withdrawing is always accepted.
  const refused = await putConsent(id, sober.id, { consent: true });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ code: "PROFILE_CELEBRATION_UNAVAILABLE" });
  expect(await (await putConsent(id, sober.id, { consent: false })).json()).toEqual({ consent: false });

  expect((await putSettings(id, { fieldId: sober.id, expected: none })).status).toBe(200);
  expect(await ownCelebration(id)).toEqual({ fieldId: sober.id, consent: false });
  const before = signals.count;
  const given = await putConsent(id, sober.id, { consent: true });
  expect(given.status).toBe(200);
  expect(celebrationConsentSchema.parse(await given.json())).toEqual({ consent: true });
  expect(signals.count).toBe(before + 1);
  expect(await ownCelebration(id)).toEqual({ fieldId: sober.id, consent: true });
  expect((await putConsent(id, sober.id, { consent: true })).status).toBe(200);
  expect(app.db.select().from(profileCelebrationConsent).where(eq(profileCelebrationConsent.communityId, id)).all()).toHaveLength(1);

  for (const fieldId of [anniversary.id, birthday.id]) expect((await putConsent(id, fieldId, { consent: true })).status, fieldId).toBe(409);
  expect((await putConsent(id, randomUUID(), { consent: true })).status).toBe(404);
  expect((await putConsent(id, sober.id, { consent: "yes" })).status).toBe(400);
  expect((await putConsent(id, sober.id, {})).status).toBe(400);
  expect((await putConsent(id, sober.id, { consent: true, membershipId: randomUUID() })).status).toBe(400);

  // Consent is the session's own: the owner's is separate, and nobody else reads it.
  expect(await ownCelebration(id, owner)).toEqual({ fieldId: sober.id, consent: false });
  const shared = await app.request("/api/communities/" + id + "/members/" + (app.db.select({ id: membership.id }).from(membership)
    .where(and(eq(membership.communityId, id), eq(membership.accountId, memberAccountId))).get()?.id ?? "") + "/profile", { cookie: owner });
  expect(shared.status).toBe(200);
  const texts = [
    JSON.stringify(await shared.json()),
    JSON.stringify(await (await app.request(base(id) + "/settings", { cookie: owner })).json()),
    JSON.stringify(await (await app.request(celebrationsPath(id), { cookie: owner })).json()),
    JSON.stringify(await (await app.request(base(id) + "/required-counts", { cookie: owner })).json()),
  ];
  for (const text of texts) expect(text).not.toMatch(/consent/i);
  // A date shared with the whole community is still not consent.
  await saveEntry(id, sober.id, "2020-01-05", revision, 0, true);
  expect(await ownCelebration(id)).toMatchObject({ consent: true });
  expect(JSON.stringify(await (await app.request("/api/communities/" + id + "/members/" + (app.db.select({ id: membership.id }).from(membership)
    .where(and(eq(membership.communityId, id), eq(membership.accountId, memberAccountId))).get()?.id ?? "") + "/profile", { cookie: owner })).json())).not.toMatch(/consent/i);

  const withdrawn = await putConsent(id, sober.id, { consent: false });
  expect(await withdrawn.json()).toEqual({ consent: false });
  expect((await putConsent(id, sober.id, { consent: false })).status).toBe(200);
  expect(await ownCelebration(id)).toEqual({ fieldId: sober.id, consent: false });
  // Editing or clearing the date keeps consent.
  expect((await putConsent(id, sober.id, { consent: true })).status).toBe(200);
  const cleared = await app.request(base(id) + "/me/" + sober.id, { method: "DELETE", cookie: member, json: { expectedRevision: revision, expectedVersion: 1 } });
  expect(cleared.status).toBe(204);
  expect(await ownCelebration(id)).toMatchObject({ consent: true });
});

it("offers no consent while Celebrations is off, refuses both consenting and withdrawing, and keeps every consent", async () => {
  const { id, sober, saveLayout } = setup("Consent switch");
  await saveLayout(0);
  expect((await putSettings(id, { fieldId: sober.id, expected: none })).status).toBe(200);
  // Off by default: the field is chosen, but the profile offers nothing.
  expect(await ownCelebration(id)).toBeNull();
  for (const consent of [true, false]) {
    const refused = await putConsent(id, sober.id, { consent });
    expect(refused.status).toBe(404);
    expect(await refused.json()).toMatchObject({ code: "COMMUNITY_NOT_FOUND" });
  }
  setCelebrations(id, "on");
  expect((await putConsent(id, sober.id, { consent: true })).status).toBe(200);
  const consents = () => app.db.select().from(profileCelebrationConsent).where(eq(profileCelebrationConsent.communityId, id)).all();
  expect(consents()).toHaveLength(1);
  // Off again, or held back by staff: hidden, with the choice and the consent kept.
  for (const [mode, availability] of [["off", "{}"], ["on", '{"celebrations":"unavailable"}']] as const) {
    setCelebrations(id, mode, availability);
    expect(await ownCelebration(id)).toBeNull();
    expect((await putConsent(id, sober.id, { consent: false })).status).toBe(404);
    expect(consents()).toHaveLength(1);
    expect(celebrationSettingsSchema.parse(await (await app.request(celebrationsPath(id), { cookie: owner })).json())).toMatchObject({ fieldId: sober.id });
  }
  setCelebrations(id, "on");
  expect(await ownCelebration(id)).toEqual({ fieldId: sober.id, consent: true });
});

it("keeps consent inside its community and its own member", async () => {
  const first = setup("Consent first");
  const second = setup("Consent second");
  await first.saveLayout(0);
  await second.saveLayout(0);
  for (const { id, sober } of [first, second]) {
    setCelebrations(id, "on");
    expect((await putSettings(id, { fieldId: sober.id, expected: none })).status).toBe(200);
  }
  // Another community's field is unknown here, and a non-member has no consent to give.
  expect((await putConsent(first.id, second.sober.id, { consent: true })).status).toBe(404);
  expect((await putConsent(first.id, first.sober.id, { consent: true }, other)).status).toBe(404);
  expect((await app.request(consentPath(first.id, first.sober.id), { method: "PUT", json: { consent: true } })).status).toBe(401);
  expect((await putConsent(first.id, first.sober.id, { consent: true })).status).toBe(200);
  expect(await ownCelebration(second.id)).toEqual({ fieldId: second.sober.id, consent: false });
  // Withdrawing for another community's field changes nothing there.
  expect((await putConsent(second.id, first.sober.id, { consent: false })).status).toBe(200);
  expect(await ownCelebration(first.id)).toMatchObject({ consent: true });
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, first.membershipId)).run();
  expect((await putConsent(first.id, first.sober.id, { consent: false })).status).toBe(404);
});

it("removes every consent when the celebrated field changes, and keeps them when Celebrations is turned off", async () => {
  const { id, sober, anniversary, saveLayout } = setup("Changing field");
  await saveLayout(0);
  setCelebrations(id, "on");
  expect((await putSettings(id, { fieldId: sober.id, expected: none })).status).toBe(200);
  expect((await putConsent(id, sober.id, { consent: true })).status).toBe(200);
  expect((await putConsent(id, sober.id, { consent: true }, owner)).status).toBe(200);
  const consents = () => app.db.select().from(profileCelebrationConsent).where(eq(profileCelebrationConsent.communityId, id)).all();
  expect(consents()).toHaveLength(2);

  setCelebrations(id, "off");
  expect(consents()).toHaveLength(2);
  expect(candidatesIn(id)).toEqual([]);
  setCelebrations(id, "on");

  expect((await putSettings(id, { fieldId: anniversary.id, expected: { fieldId: sober.id } })).status).toBe(200);
  expect(consents()).toEqual([]);
  // Choosing the first field again celebrates nobody until each member consents again.
  expect((await putConsent(id, anniversary.id, { consent: true })).status).toBe(200);
  expect((await putSettings(id, { fieldId: sober.id, expected: { fieldId: anniversary.id } })).status).toBe(200);
  expect(consents()).toEqual([]);
  expect(await ownCelebration(id)).toEqual({ fieldId: sober.id, consent: false });

  expect((await putConsent(id, sober.id, { consent: true })).status).toBe(200);
  expect((await putSettings(id, { fieldId: null, expected: { fieldId: sober.id } })).status).toBe(200);
  expect(consents()).toEqual([]);
  expect(await ownCelebration(id)).toBeNull();
});

it("clears the chosen field and removes consents when the layout archives it, and leaves the switch as it was", async () => {
  const { id, sober, anniversary, saveLayout } = setup("Archiving");
  let revision = await saveLayout(0);
  setCelebrations(id, "on");
  expect((await putSettings(id, { fieldId: sober.id, expected: none })).status).toBe(200);
  expect((await putConsent(id, sober.id, { consent: true })).status).toBe(200);
  const before = signals.count;

  // Archiving another field leaves celebrations as they were.
  revision = await saveLayout(revision, [anniversary.id]);
  expect(signals.count).toBe(before + 1);
  expect(celebrationSettingsSchema.parse(await (await app.request(celebrationsPath(id), { cookie: owner })).json())).toEqual({
    fieldId: sober.id, fields: [{ id: sober.id, name: "Sober Date" }],
  });
  expect(await ownCelebration(id)).toMatchObject({ consent: true });

  revision = await saveLayout(revision, [anniversary.id, sober.id]);
  expect(signals.count).toBe(before + 2);
  expect(celebrationSettingsSchema.parse(await (await app.request(celebrationsPath(id), { cookie: owner })).json())).toEqual({ ...none, fields: [] });
  expect(app.db.select({ switches: community.featureSwitches }).from(community).where(eq(community.id, id)).get()).toEqual({ switches: '{"celebrations":"on"}' });
  expect(app.db.select().from(profileCelebrationConsent).where(eq(profileCelebrationConsent.communityId, id)).all()).toEqual([]);
  expect(await ownCelebration(id)).toBeNull();
  expect(revision).toBe(3);
  // Bringing the field back does not bring celebrations or consent back.
  await saveLayout(revision);
  expect(await ownCelebration(id)).toBeNull();
  expect(candidatesIn(id)).toEqual([]);
});

it("signals once after each committed change that could make a celebration due, and not for a refused one", async () => {
  const { id, sober, saveLayout } = setup("Signals");
  const revision = await saveLayout(0);
  setCelebrations(id, "on");
  let seen = signals.count;
  const added = () => { const delta = signals.count - seen; seen = signals.count; return delta; };
  await putSettings(id, { fieldId: sober.id, expected: none });
  expect(added()).toBe(1);
  await putConsent(id, sober.id, { consent: true });
  expect(added()).toBe(1);
  await saveEntry(id, sober.id, "2020-01-05", revision);
  expect(added()).toBe(1);
  expect((await app.request(base(id) + "/me/" + sober.id, { method: "PUT", cookie: member, json: { expectedRevision: revision, expectedVersion: 99, value: "2020-01-06", shared: false } })).status).toBe(409);
  expect(added()).toBe(0);
  expect((await app.request(base(id) + "/me/" + sober.id, { method: "DELETE", cookie: member, json: { expectedRevision: revision, expectedVersion: 1 } })).status).toBe(204);
  expect(added()).toBe(1);
  expect((await putConsent(id, randomUUID(), { consent: true })).status).toBe(404);
  expect(added()).toBe(0);
});

it("finds the consenting, active members with a full date in a celebrating community, and nobody else", async () => {
  const { id, membershipId, sober, saveLayout } = setup("Eligibility");
  const revision = await saveLayout(0);
  const mine = (communityId: string) => candidatesIn(communityId).map(({ membershipId: who, fieldId, fieldName, value, timeZone }) => ({ who, fieldId, fieldName, value, timeZone }));
  await saveEntry(id, sober.id, "2020-01-05", revision, 0, true);
  const dana = { who: membershipId, fieldId: sober.id, fieldName: "Sober Date", value: "2020-01-05", timeZone: "UTC" };

  // A shared date without consent, and consent without the switch, celebrate nobody.
  expect(mine(id)).toEqual([]);
  expect(celebrationCommunities(app.db).some(({ communityId }) => communityId === id)).toBe(false);
  await putSettings(id, { fieldId: sober.id, expected: none });
  setCelebrations(id, "on");
  await putConsent(id, sober.id, { consent: true });
  setCelebrations(id, "off");
  expect(mine(id)).toEqual([]);
  expect(celebrationCommunities(app.db).some(({ communityId }) => communityId === id)).toBe(false);
  setCelebrations(id, "on", '{"celebrations":"unavailable"}');
  expect(mine(id)).toEqual([]);
  setCelebrations(id, "on");
  expect(mine(id)).toEqual([dana]);
  expect(celebrationCommunities(app.db)).toContainEqual({ communityId: id, timeZone: "UTC" });
  // The community's own choice counts, whatever Chat says, so a celebration that comes due while Chat is off is still settled.
  app.db.update(community).set({ featureSwitches: '{"chat":"off","celebrations":"on"}' }).where(eq(community.id, id)).run();
  expect(mine(id)).toEqual([dana]);
  setCelebrations(id, "on");

  // The date does not have to be shared; the zone is the community's.
  await saveEntry(id, sober.id, "2021-02-06", revision, 1, false);
  app.db.update(community).set({ timeZone: "Pacific/Auckland" }).where(eq(community.id, id)).run();
  expect(mine(id)).toEqual([{ ...dana, value: "2021-02-06", timeZone: "Pacific/Auckland" }]);

  // Cleared date, suspended or revoked membership, unverified or suspended account: no candidate.
  expect((await app.request(base(id) + "/me/" + sober.id, { method: "DELETE", cookie: member, json: { expectedRevision: revision, expectedVersion: 2 } })).status).toBe(204);
  expect(mine(id)).toEqual([]);
  await saveEntry(id, sober.id, "2021-02-06", revision, 3);
  expect(mine(id)).toHaveLength(1);
  for (const status of ["suspended", "revoked"] as const) {
    app.db.update(membership).set({ status }).where(eq(membership.id, membershipId)).run();
    expect(mine(id), status).toEqual([]);
  }
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, membershipId)).run();
  expect(mine(id)).toHaveLength(1);
  app.db.update(user).set({ emailVerified: false }).where(eq(user.id, memberAccountId)).run();
  expect(mine(id)).toEqual([]);
  app.db.update(user).set({ emailVerified: true, status: "suspended" }).where(eq(user.id, memberAccountId)).run();
  expect(mine(id)).toEqual([]);
  app.db.update(user).set({ status: "active" }).where(eq(user.id, memberAccountId)).run();
  expect(mine(id)).toHaveLength(1);

  // Another community with the same member is unaffected by this one.
  const elsewhere = setup("Eligibility elsewhere");
  await elsewhere.saveLayout(0);
  await saveEntry(elsewhere.id, elsewhere.sober.id, "2020-01-05", revision);
  expect(mine(elsewhere.id)).toEqual([]);
});
