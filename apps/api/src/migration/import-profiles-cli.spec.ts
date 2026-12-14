import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("reconciles the built-in profile, Chat, and Meetup fixture in one offline dry run", () => {
  const command = spawnSync(process.execPath, [
    "--import", "tsx", "apps/api/src/migration/run.ts", "--fixture", "profiles",
  ], {
    encoding: "utf8", timeout: 15_000,
    env: { ...process.env, FORCE_COLOR: undefined, NO_COLOR: undefined, TSX_TSCONFIG_PATH: "apps/api/tsconfig.json" },
  });
  if (command.error) throw command.error;
  expect(command.status, command.stderr).toBe(0);
  expect(command.stderr).toBe("");
  expect(JSON.parse(command.stdout)).toMatchObject({
    outcome: "dry-run",
    counts: {
      profileChoices: { source: 3, mapped: 2, unresolved: 1 },
      contactAudiences: { source: 5, mapped: 4, unresolved: 1 },
      contactGrants: { source: 6, mapped: 1, omitted: 4, unresolved: 1 },
      profileDateShares: { source: 2, mapped: 1, unresolved: 1 },
      celebrationConsents: { source: 2, mapped: 1, unresolved: 1 },
      profileBlocks: { source: 2, mapped: 2 }, profilePhotos: { source: 2, mapped: 2 },
      communityMessages: { source: 4, mapped: 4 }, directMessages: { source: 4, mapped: 4 },
      communityChatMutes: { source: 2, mapped: 2 }, announcementMutes: { source: 2, mapped: 2 },
      meetups: { source: 6, mapped: 3, omitted: 1, unresolved: 2 },
    },
    checkedDestination: {
      profileFields: 5, profileOptions: 6, profilePhotos: 2, profileBlocks: 2, blockOnlyConversations: 1,
      directConversations: 3, pushJobs: 0, messageChanges: 0, meetupMappings: 3, meetupAttendanceNoticesDue: 0,
      communityChatMutes: 2, announcementMutes: 2,
    },
    destination: {
      communities: 0, profilePhotos: 0, profileBlocks: 0, directConversations: 0, meetupMappings: 0,
      communityChatMutes: 0, announcementMutes: 0,
    },
  });
  expect(command.stdout).not.toMatch(/synthetic bio|example\.test|\+1415|\.webp|Northwest/);
}, 20_000);
