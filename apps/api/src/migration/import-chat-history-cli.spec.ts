import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

function runFixture(fixture: string) {
  const command = spawnSync(process.execPath, [
    "--import", "tsx", "apps/api/src/migration/run.ts", "--fixture", fixture,
  ], {
    encoding: "utf8", timeout: 15_000,
    env: { ...process.env, FORCE_COLOR: undefined, NO_COLOR: undefined, TSX_TSCONFIG_PATH: "apps/api/tsconfig.json" },
  });
  if (command.error) throw command.error;
  expect(command.stderr).toBe("");
  expect(command.status).toBe(0);
  return command.stdout;
}

it("exercises the built-in Chat history fixture through the offline dry run", () => {
  expect(JSON.parse(runFixture("chat-history"))).toMatchObject({
    outcome: "dry-run", issues: [],
    counts: { communityMessages: { source: 4, mapped: 4 }, directMessages: { source: 4, mapped: 4 },
      communityChatMutes: { source: 2, mapped: 2 }, announcementMutes: { source: 2, mapped: 2 } },
    checkedDestination: { communityMessages: 4, directMessages: 4, communityChatMutes: 2, announcementMutes: 2, pushJobs: 0, messageChanges: 0 },
    destination: { communityMessages: 0, directMessages: 0, communityChatMutes: 0, announcementMutes: 0 },
  });
}, 20_000);

it("reconciles Chat and Meetup history in one combined offline dry run", () => {
  expect(JSON.parse(runFixture("crew-history"))).toMatchObject({
    outcome: "dry-run",
    counts: {
      communityMessages: { source: 4, mapped: 4 }, directMessages: { source: 4, mapped: 4 },
      meetups: { source: 6, mapped: 3, omitted: 1, unresolved: 2 },
      meetupReplies: { source: 7, mapped: 4, omitted: 1, unresolved: 2 },
    },
    checkedDestination: { communities: 1, memberships: 4, messageMappings: 10, meetupMappings: 3, meetupAttendanceNoticesDue: 0, pushJobs: 0 },
    destination: { communities: 0, messageMappings: 0, meetupMappings: 0 },
  });
}, 20_000);

it("reconciles protected attachments and attendance without retaining dry-run files or rows", () => {
  expect(JSON.parse(runFixture("protected-history"))).toMatchObject({
    outcome: "dry-run",
    counts: {
      messagePhotos: { source: 4, mapped: 3, omitted: 1, unresolved: 0 },
      meetupLinks: { source: 5, mapped: 3, omitted: 1, unresolved: 1 },
      attendanceNotices: { source: 4, mapped: 2, omitted: 1, unresolved: 1, redacted: 1 },
    },
    checkedDestination: { messagePhotos: 3, meetupLinks: 3, attendanceNotices: 2, pushJobs: 0, messageChanges: 0 },
    destination: { messagePhotos: 0, meetupLinks: 0, attendanceNotices: 0 },
  });
}, 20_000);

it("reconciles both kinds of media and both shared feed mutes in one isolated import", () => {
  expect(JSON.parse(runFixture("crew-media"))).toMatchObject({
    outcome: "dry-run",
    counts: { profilePhotos: { mapped: 2 }, messagePhotos: { mapped: 3 },
      communityChatMutes: { mapped: 2 }, announcementMutes: { mapped: 2 } },
    checkedDestination: { communities: 1, meetupMappings: 3, messageMappings: 16, profilePhotos: 2,
      messagePhotos: 3, communityChatMutes: 2, announcementMutes: 2, directMutes: 1, pushJobs: 0, messageChanges: 0 },
    destination: { communities: 0, profilePhotos: 0, messagePhotos: 0, communityChatMutes: 0, announcementMutes: 0 },
  });
}, 20_000);
