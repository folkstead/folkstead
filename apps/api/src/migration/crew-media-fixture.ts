import { protectedHistoryFixture } from "./protected-history-fixture.js";
import { profileHistoryFixture } from "./synthetic-profiles.js";

export async function crewMediaFixture() {
  const [{ source, protection }, { profiles }] = await Promise.all([protectedHistoryFixture(), profileHistoryFixture()]);
  return { source: { ...source, slug: "synthetic-crew-media", name: "Synthetic crew media" }, profiles, protection };
}
