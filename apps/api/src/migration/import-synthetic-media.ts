import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { CommunityPhotoFiles } from "#platform/api";
import type { Database } from "#platform/api";
import { importIdentities } from "./import-identities.js";
import { prepareProfiles } from "./prepare-profiles.js";
import { prepareProtectedHistory } from "./prepare-protected-history.js";
import type { SyntheticProtectedHistory } from "./protected-history-fixture.js";
import type { SyntheticCommunity } from "./synthetic-fixtures.js";
import type { SyntheticProfiles } from "./synthetic-profiles.js";

interface MediaFixture {
  source: SyntheticCommunity;
  profiles?: SyntheticProfiles;
  protection?: SyntheticProtectedHistory;
}

function photoStage(databasePath: string, directory: "profile-photos" | "chat-photos", communityId: string) {
  const root = resolve(dirname(databasePath), directory);
  const scope = resolve(root, communityId);
  if (dirname(scope) !== root) throw new Error("Invalid synthetic photo directory");
  const files = new CommunityPhotoFiles(databasePath, directory, () => new Error("Missing synthetic photo"));
  const keys = new Map<number, string>();
  let ownsScope = false;
  return {
    keys,
    async write(photos: ReadonlyMap<number, Buffer>) {
      if (!photos.size) return true;
      try {
        await mkdir(root, { recursive: true });
        await mkdir(scope);
        ownsScope = true;
        for (const [id, encoded] of photos) keys.set(id, await files.store(communityId, encoded));
        return true;
      } catch {
        return false;
      }
    },
    async discard() {
      // Remove the owned scope even if an interrupted write left a file whose storage key was never returned.
      if (ownsScope) await rm(scope, { recursive: true, force: true });
    },
  };
}

/** Prepares both media domains, then commits all imported identities and history in one synchronous transaction. */
export async function importSyntheticMedia(
  db: Pick<Database, "transaction">, databasePath: string, { source, profiles, protection }: MediaFixture, mode: "commit" | "dry-run",
) {
  if (protection && (!source.chatHistory || !source.meetupHistory)) throw new Error("Protected history requires Chat and Meetups");
  const [profile, protectedHistory] = await Promise.all([
    profiles && prepareProfiles(source, profiles),
    protection && prepareProtectedHistory(source, protection),
  ]);
  const withNotices = protectedHistory && source.chatHistory ? {
    ...source,
    chatHistory: { ...source.chatHistory, messages: [
      ...source.chatHistory.messages, ...protectedHistory.notices.map(({ message }) => message),
    ] },
  } : source;
  const communityId = randomUUID();
  const chatPhotos = photoStage(databasePath, "chat-photos", communityId);
  const profilePhotos = photoStage(databasePath, "profile-photos", communityId);
  let committed = false;
  try {
    if (!profile?.fatal && !protectedHistory?.invalid) {
      if (protectedHistory && !await chatPhotos.write(new Map([...protectedHistory.photos].map(([id, photo]) => [id, photo.encoded])))) {
        protectedHistory.issues.push({ reason: "photo-storage-failed" });
        protectedHistory.invalid = true;
      }
      if (profile && !protectedHistory?.invalid && !await profilePhotos.write(new Map(profile.photos.map(({ memberId, encoded }) => [memberId, encoded])))) {
        profile.issues.push({ reason: "profile-photo-stage-failed" });
        profile.fatal = true;
      }
    }
    const report = importIdentities(db, withNotices, mode, {
      communityId,
      profiles: profile && { prepared: profile, photoKeys: profilePhotos.keys },
      protection: protectedHistory && { prepared: protectedHistory, storageKeys: chatPhotos.keys },
    });
    committed = report.outcome === "committed";
    return report;
  } finally {
    if (!committed) {
      const removed = await Promise.allSettled([chatPhotos.discard(), profilePhotos.discard()]);
      if (removed.some(({ status }) => status === "rejected")) throw new Error("Could not discard staged import photos");
    }
  }
}
