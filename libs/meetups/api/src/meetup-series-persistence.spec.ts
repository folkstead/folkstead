import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { comparableDisplayName, openDatabase } from "#platform/api";
import { loadMeetupSeriesSchedule, projectMeetupSeries } from "./meetup-series.js";
import { refillMeetupSeries } from "./meetup-series-dates.js";
import { meetup, meetupSeries, meetupSeriesRule } from "./schema.js";

function seedCommunities(sqlite: Sqlite.Database) {
  sqlite.exec(`
    INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('account', 'Member', 'series@example.test', 0, 0);
    INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at) VALUES
      ('first', 'first', 'First', '', '', 'grove', 0), ('second', 'second', 'Second', '', '', 'grove', 0);
    INSERT INTO membership (id, community_id, account_id, display_name, role, created_at) VALUES
      ('first-owner', 'first', 'account', 'First organizer', 'owner', 0),
      ('second-owner', 'second', 'account', 'Second organizer', 'owner', 0);
  `);
}

function insertOrdinaryMeetup(sqlite: Sqlite.Database, id: string, communityId: string) {
  sqlite.prepare(`INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint,
    title, description, start_at, planning_zone, duration_minutes, mode, location, meeting_url, status, version,
    proposal_revision, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'fingerprint', 'Walk', '', 100, 'UTC', 60, 'in-person', 'Park', '', 'confirmed', 4, 2, 0, 0)`)
    .run(id, communityId, `${communityId}-owner`, id);
}

function seedRelatedRecords(sqlite: Sqlite.Database) {
  const account = sqlite.prepare("INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, 0, 0)");
  const membership = sqlite.prepare(`INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
    VALUES (?, 'first', ?, ?, 'member', 0)`);
  const offer = sqlite.prepare(`INSERT INTO meetup_welcome_offer (id, community_id, meetup_id, member_id, proposal_revision)
    VALUES (?, 'first', ?, ?, 2)`);
  const request = sqlite.prepare(`INSERT INTO meetup_welcome_request
    (id, community_id, meetup_id, requester_id, volunteer_id, proposal_revision, status, created_at)
    VALUES (?, 'first', ?, 'first-owner', ?, 2, 'accepted', 0)`);
  for (const kind of ["member", "account", "block"]) {
    account.run(`${kind}-account`, kind, `${kind}@example.test`);
    membership.run(`${kind}-volunteer`, `${kind}-account`, kind);
    insertOrdinaryMeetup(sqlite, `${kind}-meetup`, "first");
    offer.run(`${kind}-offer`, `${kind}-meetup`, `${kind}-volunteer`);
    request.run(`${kind}-request`, `${kind}-meetup`, `${kind}-volunteer`);
  }

  const poll = JSON.stringify({ options: ["Saturday", "Sunday"], showResultsWhileOpen: false, closed: false });
  sqlite.exec(`INSERT INTO activity_idea
      (id, community_id, author_id, organizer_id, title, description, created_at, expires_at, closed_at, meetup_id, create_operation_key, create_fingerprint)
    VALUES ('idea', 'first', 'first-owner', 'first-owner', 'Park walk', '', 0, 200, 100, 'existing', 'idea', 'fingerprint');
    INSERT INTO activity_idea_interest (community_id, idea_id, member_id) VALUES ('first', 'idea', 'member-volunteer');
    INSERT INTO virtue_crew_import_meetup (community_id, source_id, meetup_id) VALUES ('first', 101, 'existing');
    INSERT INTO direct_conversation
      (id, community_id, low_member_id, high_member_id, created_by_id, create_operation_key, create_fingerprint, created_at, last_activity_at)
    VALUES ('direct', 'first', 'block-volunteer', 'first-owner', 'first-owner', 'direct', 'fingerprint', 0, 0);`);
  const questions = JSON.stringify([{ id: "4b1df527-fc8d-404f-8a26-58230c32da1d", question: "Where is the park?", answer: "By the river." }]);
  sqlite.prepare("INSERT INTO community_help (community_id, revision, questions) VALUES ('first', 2, ?)").run(questions);
  sqlite.prepare(`INSERT INTO chat_message
      (id, community_id, feed, author_id, create_operation_key, create_fingerprint, sequence, body, poll, poll_revision, created_at, updated_at)
    VALUES ('chat-poll', 'first', 'community', 'first-owner', 'chat', 'fingerprint', 1, 'Which day?', ?, 2, 0, 0)`).run(poll);
  sqlite.prepare(`INSERT INTO direct_message
      (id, community_id, conversation_id, author_id, create_operation_key, create_fingerprint, sequence, body, poll, poll_revision, created_at, updated_at)
    VALUES ('direct-poll', 'first', 'direct', 'first-owner', 'message', 'fingerprint', 1, 'Which day?', ?, 2, 0, 0)`).run(poll);
  sqlite.exec(`INSERT INTO chat_poll_vote (community_id, feed, message_id, member_id, option_index, revision)
      VALUES ('first', 'community', 'chat-poll', 'member-volunteer', 0, 2);
    INSERT INTO direct_poll_vote (community_id, conversation_id, message_id, member_id, option_index, revision)
      VALUES ('first', 'direct', 'direct-poll', 'block-volunteer', 1, 2);
    INSERT INTO chat_message (id, community_id, feed, author_id, create_operation_key, create_fingerprint, sequence, created_at, updated_at)
      VALUES ('meetup-card', 'first', 'community', 'first-owner', 'share-meetup', 'fingerprint', 2, 0, 0);
    INSERT INTO chat_message_meetup (community_id, feed, message_id, meetup_id)
      VALUES ('first', 'community', 'meetup-card', 'existing');
    INSERT INTO virtue_crew_import_message (community_id, source_id, message_id, feed)
      VALUES ('first', 102, 'meetup-card', 'community');
    INSERT INTO chat_daily_roundup_settings (community_id, hour, revision) VALUES ('first', 9, 3);`);
}

function relatedRecords(sqlite: Sqlite.Database) {
  return {
    help: sqlite.prepare("SELECT * FROM community_help WHERE community_id = 'first'").get(),
    idea: sqlite.prepare("SELECT * FROM activity_idea WHERE id = 'idea'").get(),
    ideaInterest: sqlite.prepare("SELECT * FROM activity_idea_interest WHERE idea_id = 'idea'").get(),
    meetupImportLink: sqlite.prepare("SELECT * FROM virtue_crew_import_meetup WHERE meetup_id = 'existing'").get(),
    meetupCardLink: sqlite.prepare("SELECT * FROM chat_message_meetup WHERE message_id = 'meetup-card'").get(),
    messageImportLink: sqlite.prepare("SELECT * FROM virtue_crew_import_message WHERE message_id = 'meetup-card'").get(),
    roundup: sqlite.prepare("SELECT * FROM chat_daily_roundup_settings WHERE community_id = 'first'").get(),
    chatPoll: sqlite.prepare("SELECT * FROM chat_message WHERE id = 'chat-poll'").get(),
    chatVote: sqlite.prepare("SELECT * FROM chat_poll_vote WHERE message_id = 'chat-poll'").get(),
    directPoll: sqlite.prepare("SELECT * FROM direct_message WHERE id = 'direct-poll'").get(),
    directVote: sqlite.prepare("SELECT * FROM direct_poll_vote WHERE message_id = 'direct-poll'").get(),
    offers: sqlite.prepare("SELECT * FROM meetup_welcome_offer ORDER BY id").all(),
    requests: sqlite.prepare("SELECT * FROM meetup_welcome_request ORDER BY id").all(),
  };
}

function triggers(sqlite: Sqlite.Database) {
  return z.array(z.object({ name: z.string(), sql: z.string().nullable() }))
    .parse(sqlite.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' ORDER BY name").all());
}

function expectWelcomeTriggers(sqlite: Sqlite.Database) {
  const request = sqlite.prepare("SELECT status FROM meetup_welcome_request WHERE id = ?");
  const offer = sqlite.prepare("SELECT id FROM meetup_welcome_offer WHERE id = ?");
  for (const [kind, change] of [
    ["member", "UPDATE membership SET status = 'suspended' WHERE id = 'member-volunteer'"],
    ["account", "UPDATE user SET email_verified = 0 WHERE id = 'account-account'"],
  ] as const) {
    expect(request.get(`${kind}-request`)).toEqual({ status: "accepted" });
    expect(offer.get(`${kind}-offer`)).toEqual({ id: `${kind}-offer` });
    sqlite.exec(change);
    expect(request.get(`${kind}-request`)).toEqual({ status: "ended" });
    expect(offer.get(`${kind}-offer`)).toEqual(undefined);
  }
}

it("upgrades populated Meetup history and related records with access triggers intact", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-series-migration-"));
  const path = join(directory, "before-series.sqlite");
  try {
    const legacy = new Sqlite(path);
    let saved: ReturnType<typeof relatedRecords>;
    let savedTriggers: ReturnType<typeof triggers>;
    try {
      legacy.pragma("foreign_keys = ON");
      legacy.function("activity_name", { deterministic: true }, (name: unknown) => typeof name === "string" ? comparableDisplayName(name) : null);
      legacy.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = legacy.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const { entries } = z.object({ entries: z.array(z.object({ tag: z.string() })) })
        .parse(JSON.parse(readFileSync("apps/api/migrations/meta/_journal.json", "utf8")));
      const seriesMigration = entries.findIndex(({ tag }) => tag.endsWith("_meetup_series"));
      expect(seriesMigration).toBeGreaterThan(0);
      const migrations = readMigrationFiles({ migrationsFolder: "apps/api/migrations" });
      legacy.transaction(() => {
        for (const migration of migrations.slice(0, seriesMigration)) {
          for (const statement of migration.sql) legacy.exec(statement);
          record.run(migration.hash, migration.folderMillis);
        }
        seedCommunities(legacy);
        insertOrdinaryMeetup(legacy, "existing", "first");
        legacy.exec(`INSERT INTO meetup_rsvp (community_id, meetup_id, member_id, proposal_revision, answer, version)
          VALUES ('first', 'existing', 'first-owner', 2, 'yes', 3);
          INSERT INTO meetup_feedback (community_id, meetup_id, author_id, body, version, created_at, updated_at)
          VALUES ('first', 'existing', 'first-owner', 'Nice walk', 1, 0, 0);`);
        seedRelatedRecords(legacy);
      })();
      saved = relatedRecords(legacy);
      savedTriggers = triggers(legacy);
    } finally {
      legacy.close();
    }

    const upgraded = openDatabase(path, {});
    try {
      const sqlite = upgraded.db.$client;
      expect(sqlite.prepare("SELECT * FROM meetup WHERE id = 'existing'").get()).toMatchObject({
        id: "existing", version: 4, proposal_revision: 2, series_id: null, series_ordinal: null,
      });
      expect(sqlite.prepare("SELECT * FROM meetup_rsvp WHERE meetup_id = 'existing'").get())
        .toMatchObject({ version: 3, proposal_revision: 2, answer: "yes" });
      expect(sqlite.prepare("SELECT * FROM meetup_feedback WHERE meetup_id = 'existing'").get())
        .toMatchObject({ body: "Nice walk" });
      expect(relatedRecords(sqlite)).toMatchObject(saved);
      expect(sqlite.prepare("SELECT meetup_photo_id FROM chat_message WHERE id IN ('chat-poll', 'meetup-card')").all())
        .toEqual([{ meetup_photo_id: null }, { meetup_photo_id: null }]);
      const expectedTriggers = savedTriggers.filter(({ name }) => name !== "meetup_welcome_blocked_pair");
      expect(triggers(sqlite)).toEqual(expect.arrayContaining(expectedTriggers));
      expect(triggers(sqlite).some(({ name }) => name === "meetup_welcome_blocked_pair")).toBe(false);
      expectWelcomeTriggers(sqlite);
      expect(sqlite.pragma("foreign_key_check")).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("stores only complete monthly patterns and keeps other frequencies free of monthly fields", () => {
  const fresh = openDatabase(":memory:", {});
  try {
    const sqlite = fresh.db.$client;
    seedCommunities(sqlite);
    sqlite.exec(`INSERT INTO meetup_series (id, community_id, organizer_id, planning_zone)
      VALUES ('monthly', 'first', 'first-owner', 'America/New_York')`);
    const insert = sqlite.prepare(`INSERT INTO meetup_series_rule
      (community_id, series_id, from_ordinal, local_start, frequency, duration_minutes, monthly_weekday, monthly_position)
      VALUES ('first', 'monthly', 0, '2024-01-25T18:00', ?, 60, ?, ?)`);
    for (const args of [["daily", 4, null], ["weekly", null, -1], ["monthly", 4, null], ["monthly", null, 2],
      ["monthly", 7, 1], ["monthly", 1.5, 1], ["monthly", 4, 5], ["monthly", 4, 0]]) {
      expect(() => insert.run(...args)).toThrow(/CHECK/);
    }
    insert.run("monthly", 4, -1);
    const schedule = loadMeetupSeriesSchedule(fresh.db, "first", "monthly");
    if (!schedule) throw new Error("Missing monthly schedule");
    expect(projectMeetupSeries(schedule, new Date("2024-02-01T12:00Z"))[0])
      .toMatchObject({ ordinal: 1, startAt: new Date("2024-02-29T23:00Z") });
  } finally {
    fresh.close();
  }
});

it.each([
  { position: 3, dates: [18, 15, 21, 18, 16, 20, 18, 15, 19, 17, 21, 19] },
  { position: -1, dates: [25, 29, 28, 25, 30, 27, 25, 29, 26, 31, 28, 26] },
])("saves one monthly Thursday at position $position per rollover through 2024", ({ position, dates }) => {
  const { db, close } = openDatabase(":memory:", {});
  try {
    seedCommunities(db.$client);
    db.$client.exec("UPDATE user SET email_verified = 1 WHERE id = 'account'");
    db.insert(meetupSeries).values({ id: "series", communityId: "first", organizerId: "first-owner", planningZone: "America/New_York" }).run();
    db.insert(meetupSeriesRule).values({
      communityId: "first", seriesId: "series", fromOrdinal: 0, frequency: "monthly", monthlyWeekday: 4, monthlyPosition: position,
      localStart: `2024-01-${dates[0]}T18:00`, durationMinutes: 45, endDate: "2024-12-31",
      template: { title: "Walk", description: "", mode: "in-person", location: "Park", meetingUrl: "", arrivalNote: "" },
    }).run();
    for (let month = 0; month <= 12; month++) {
      const now = new Date(Date.UTC(2024, month, 1, 12));
      const refill = () => db.transaction((tx) => refillMeetupSeries(tx, "first", "series", now), { behavior: "immediate" });
      refill();
      refill();
      expect(db.select().from(meetup).orderBy(meetup.seriesOrdinal).all()).toMatchObject(
        dates.slice(0, month + 1).map((date, ordinal) => ({
          seriesOrdinal: ordinal, startAt: new Date(Date.UTC(2024, ordinal, date, ordinal >= 2 && ordinal <= 9 ? 22 : 23)),
        })),
      );
    }
  } finally {
    close();
  }
});

it("keeps saved and cancelled ordinals, rules, and organizers within each community", () => {
  const fresh = openDatabase(":memory:", {});
  try {
    const sqlite = fresh.db.$client;
    seedCommunities(sqlite);
    sqlite.exec(`INSERT INTO meetup_series (id, community_id, organizer_id, planning_zone) VALUES
      ('first-series', 'first', 'first-owner', 'UTC'), ('second-series', 'second', 'second-owner', 'UTC');
      INSERT INTO meetup_series_rule (community_id, series_id, from_ordinal, local_start, frequency, duration_minutes) VALUES
      ('first', 'first-series', 3, '2026-01-10T18:00', 'weekly', 60),
      ('first', 'first-series', 0, '2026-01-01T18:00', 'daily', 60),
      ('second', 'second-series', 0, '2026-01-01T18:00', 'daily', 60);
      INSERT INTO meetup_series_cancellation (community_id, series_id, ordinal) VALUES ('first', 'first-series', 1);`);

    const now = new Date("2025-12-31T00:00Z");
    expect(loadMeetupSeriesSchedule(fresh.db, "second", "first-series")).toBeUndefined();
    expect(loadMeetupSeriesSchedule(fresh.db, "first", "second-series")).toBeUndefined();
    const rule = sqlite.prepare(`INSERT INTO meetup_series_rule
      (community_id, series_id, from_ordinal, local_start, frequency, duration_minutes) VALUES (?, ?, ?, '2026-01-01T18:00', 'daily', 60)`);
    expect(() => rule.run("second", "first-series", 1)).toThrow(/FOREIGN KEY/);
    expect(() => rule.run("first", "first-series", 0)).toThrow(/UNIQUE/);
    expect(() => sqlite.exec("INSERT INTO meetup_series_cancellation VALUES ('second', 'first-series', 1)")).toThrow(/FOREIGN KEY/);
    expect(() => sqlite.exec("INSERT INTO meetup_series (id, community_id, organizer_id, planning_zone) VALUES ('wrong', 'second', 'first-owner', 'UTC')"))
      .toThrow(/FOREIGN KEY/);

    for (const [id, communityId] of [["first-date", "first"], ["other-date", "first"], ["second-date", "second"]] as const) {
      insertOrdinaryMeetup(sqlite, id, communityId);
    }
    const attach = sqlite.prepare("UPDATE meetup SET series_id = ?, series_ordinal = ? WHERE id = ?");
    attach.run("first-series", 2, "first-date");
    expect(() => attach.run("first-series", 2, "other-date")).toThrow(/UNIQUE/);
    expect(() => attach.run("first-series", -1, "other-date")).toThrow(/CHECK/);
    expect(() => attach.run(null, 3, "other-date")).toThrow(/CHECK/);
    expect(() => attach.run("first-series", null, "other-date")).toThrow(/CHECK/);
    expect(() => attach.run("second-series", 2, "other-date")).toThrow(/community/);
    expect(() => attach.run("first-series", 7, "first-date")).toThrow(/immutable/);
    expect(() => attach.run(null, null, "first-date")).toThrow(/immutable/);
    expect(() => sqlite.exec("UPDATE meetup SET community_id = 'second', organizer_id = 'second-owner' WHERE id = 'first-date'")).toThrow(/immutable/);
    expect(() => sqlite.exec("UPDATE meetup_series SET community_id = 'second', organizer_id = 'second-owner' WHERE id = 'first-series'")).toThrow(/immutable/);
    expect(() => sqlite.exec(`INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint,
      title, description, start_at, planning_zone, duration_minutes, mode, location, meeting_url, created_at, updated_at, series_id, series_ordinal)
      VALUES ('wrong-date', 'second', 'second-owner', 'wrong', 'f', 'Walk', '', 0, 'UTC', 60, 'in-person', '', '', 0, 0, 'first-series', 5)`))
      .toThrow(/community/);
    attach.run("second-series", 2, "second-date");
    sqlite.exec("UPDATE meetup SET start_at = 300, version = 5 WHERE id = 'first-date'");

    const first = loadMeetupSeriesSchedule(fresh.db, "first", "first-series");
    const second = loadMeetupSeriesSchedule(fresh.db, "second", "second-series");
    if (!first || !second) throw new Error("Expected both schedules in their own communities");
    expect(projectMeetupSeries(first, now).slice(0, 3).map(({ ordinal, localStart }) => [ordinal, localStart]))
      .toEqual([[0, "2026-01-01T18:00"], [3, "2026-01-10T18:00"], [4, "2026-01-17T18:00"]]);
    expect(projectMeetupSeries(second, now).slice(0, 3).map(({ ordinal }) => ordinal)).toEqual([0, 1, 3]);
    expect(sqlite.pragma("foreign_key_check")).toEqual([]);
  } finally {
    fresh.close();
  }
});
