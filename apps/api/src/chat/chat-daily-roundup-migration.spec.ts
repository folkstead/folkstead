import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { asc, eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { chatDailyRoundupSettings, chatDailyTipSettings, chatMessage, chatPollVote } from "#chat/api";
import { quickInvite } from "#meetups/api";
import { communityActivity } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import { virtueCrewMeetup, virtueCrewMessage } from "../db/schema.js";

const triggers = (sqlite: Sqlite.Database) => sqlite.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name <> 'meetup_welcome_blocked_pair' ORDER BY name").all();

it("adds the roundup without rewriting populated Chat, polls, tips or Quick Invites", () => {
  const migrationsFolder = "apps/api/migrations";
  const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journal.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgradeIndex = entries.findIndex(({ tag }) => tag.endsWith("_chat_daily_roundup"));
  expect(upgradeIndex).toBeGreaterThan(0);
  const directory = mkdtempSync(join(tmpdir(), "folkstead-roundup-upgrade-"));
  const path = join(directory, "before-roundup.sqlite");
  const sqlite = new Sqlite(path);
  let upgraded: ReturnType<typeof openDatabase> | undefined;
  try {
    sqlite.pragma("foreign_keys = ON");
    sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
    const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
    for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, upgradeIndex)) {
      for (const statement of migration.sql) sqlite.exec(statement);
      record.run(migration.hash, migration.folderMillis);
    }
    sqlite.exec(`
      INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
        VALUES ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 0);
      INSERT INTO user (id, name, email, created_at, updated_at)
        VALUES ('owner', 'Owner', 'owner@example.test', 0, 0);
      INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
        VALUES ('member', 'garden', 'owner', 'Owner', 'owner', 0);
      INSERT INTO chat_message (id, community_id, feed, author_id, create_operation_key, create_fingerprint,
        sequence, body, notice_kind, daily_tip_day, created_at, updated_at)
        VALUES ('message', 'garden', 'community', 'member', 'message', 'message', 1, 'Hello', NULL, NULL, 0, 0),
               ('notice', 'garden', 'community', 'member', 'notice', 'notice', 2, NULL, 'member-joined', NULL, 0, 0),
               ('tip', 'garden', 'community', 'member', 'tip', 'tip', 3, 'Say hello', NULL, '2026-12-14', 0, 0);
      INSERT INTO chat_daily_tip_settings (community_id, tips, revision) VALUES ('garden', '["Say hello"]', 2);
      INSERT INTO quick_invite (id, community_id, organizer_id, create_operation_key, create_fingerprint, title, start_at, mode, place, address)
        VALUES ('invite', 'garden', 'member', 'invite', 'invite', 'Seed swap', 90000, 'in-person', 'Patio', '12 Garden Lane');
      INSERT INTO chat_message (id, community_id, feed, author_id, create_operation_key, create_fingerprint,
        sequence, body, poll, poll_revision, quick_invite_id, created_at, updated_at)
        VALUES ('poll', 'garden', 'community', 'member', 'poll', 'poll', 4, 'Which seeds?',
          '{"options":["Peas","Beans"],"showResultsWhileOpen":false,"closed":false}', 1, NULL, 0, 0),
          ('quick-card', 'garden', 'community', 'member', 'quick-card', 'quick-card', 5, NULL, NULL, 0, 'invite', 0, 0);
      INSERT INTO chat_poll_vote (community_id, feed, message_id, member_id, option_index, revision)
        VALUES ('garden', 'community', 'poll', 'member', 1, 1);
      INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint, title,
        description, start_at, planning_zone, duration_minutes, mode, location, meeting_url, created_at, updated_at)
        VALUES ('meetup', 'garden', 'member', 'meetup', 'meetup', 'Seed library', '', 90000, 'UTC', 60, 'in-person', 'Library', '', 0, 0);
      INSERT INTO virtue_crew_import_meetup (community_id, source_id, meetup_id) VALUES ('garden', 1, 'meetup');
      INSERT INTO virtue_crew_import_message (community_id, source_id, message_id, feed) VALUES ('garden', 2, 'message', 'community');
    `);
    const priorTriggers = triggers(sqlite);
    expect(priorTriggers.length).toBeGreaterThan(0);
    sqlite.close();
    upgraded = openDatabase(path);
    const { db } = upgraded;
    const columns = { body: chatMessage.body, notice: chatMessage.noticeKind, tipDay: chatMessage.dailyTipDay,
      roundupDay: chatMessage.dailyRoundupDay, roundup: chatMessage.dailyRoundup, endsAt: chatMessage.dailyRoundupEndsAt };
    expect(db.select(columns).from(chatMessage).orderBy(asc(chatMessage.sequence)).all()).toEqual([
      { body: "Hello", notice: null, tipDay: null, roundupDay: null, roundup: null, endsAt: null },
      { body: null, notice: "member-joined", tipDay: null, roundupDay: null, roundup: null, endsAt: null },
      { body: "Say hello", notice: null, tipDay: "2026-12-14", roundupDay: null, roundup: null, endsAt: null },
      { body: "Which seeds?", notice: null, tipDay: null, roundupDay: null, roundup: null, endsAt: null },
      { body: null, notice: null, tipDay: null, roundupDay: null, roundup: null, endsAt: null },
    ]);
    expect(db.select().from(chatMessage).where(eq(chatMessage.id, "poll")).get()).toMatchObject({
      poll: { options: ["Peas", "Beans"], showResultsWhileOpen: false, closed: false }, pollRevision: 1,
    });
    expect(db.select().from(chatPollVote).all()).toMatchObject([{ messageId: "poll", memberId: "member", optionIndex: 1, revision: 1 }]);
    expect(db.select().from(chatMessage).where(eq(chatMessage.id, "quick-card")).get()).toMatchObject({ quickInviteId: "invite" });
    expect(db.select().from(quickInvite).all()).toMatchObject([{ id: "invite", title: "Seed swap", place: "Patio" }]);
    expect(db.select().from(chatDailyTipSettings).all()).toEqual([{ communityId: "garden", tips: ["Say hello"], revision: 2 }]);
    expect(db.select().from(chatDailyRoundupSettings).all()).toEqual([]);
    expect(db.select().from(virtueCrewMeetup).all()).toEqual([
      { communityId: "garden", sourceId: 1, meetupId: "meetup", seriesAdjusted: null },
    ]);
    expect(db.select().from(virtueCrewMessage).all()).toEqual([{
      communityId: "garden", sourceId: 2, messageId: "message", feed: "community", conversationId: null,
    }]);
    expect(triggers(db.$client)).toEqual(expect.arrayContaining(priorTriggers));
    db.$client.exec("UPDATE membership SET display_name = 'New name' WHERE id = 'member'");
    expect(db.select().from(communityActivity).all()).toMatchObject([{
      kind: "name-changed", subjectName: "New name", previousName: "Owner",
    }]);
    expect(db.$client.pragma("foreign_key_check")).toEqual([]);
  } finally {
    if (sqlite.open) sqlite.close();
    upgraded?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
