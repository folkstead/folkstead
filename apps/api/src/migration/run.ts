import { parseArgs } from "node:util";
import { openDatabase } from "../db/database.js";
import { chatHistoryFixture, crewHistoryFixture } from "./chat-history-fixture.js";
import { importIdentities } from "./import-identities.js";
import { crewDemoFixture, identityFixture } from "./synthetic-fixtures.js";
import { meetupCrewDemoFixture, meetupHistoryFixture } from "./synthetic-meetups.js";

const fixtures = {
  identities: identityFixture, "crew-demo": crewDemoFixture, meetups: meetupHistoryFixture, "meetups-crew-demo": meetupCrewDemoFixture,
  "chat-history": chatHistoryFixture, "crew-history": crewHistoryFixture,
};

function options(): { fixture: keyof typeof fixtures; mode: "commit" | "dry-run" } | undefined {
  try {
    const { values } = parseArgs({ options: { fixture: { type: "string" }, mode: { type: "string" } } });
    const { fixture = "identities", mode = "dry-run" } = values;
    if ((fixture === "identities" || fixture === "crew-demo" || fixture === "meetups" || fixture === "meetups-crew-demo"
      || fixture === "chat-history" || fixture === "crew-history")
      && (mode === "commit" || mode === "dry-run")) return { fixture, mode };
  } catch {
    // Argument values can contain paths or other private text.
  }
}

function main() {
  const parsed = options();
  if (!parsed) {
    console.error(JSON.stringify({ outcome: "refused", issues: [{ reason: "invalid-options" }] }));
    return 2;
  }
  try {
    const storage = openDatabase(":memory:");
    try {
      const source = fixtures[parsed.fixture]();
      const report = importIdentities(storage.db, source, parsed.mode);
      console.log(JSON.stringify(report));
      return report.outcome === "refused" ? 1 : 0;
    } finally {
      storage.close();
    }
  } catch {
    console.error(JSON.stringify({ outcome: "refused", issues: [{ reason: "destination-unavailable" }] }));
    return 1;
  }
}

process.exitCode = main();
