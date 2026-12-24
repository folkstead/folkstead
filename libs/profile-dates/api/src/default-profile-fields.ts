import { randomUUID } from "node:crypto";
import type { Database } from "#platform/api";
import { profileDateField, profileDateSection, profileDateSettings } from "./schema.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Seeds a newly created community with sensible default profile sections and fields
 * (an About section with About Me, Interests, Town or Region, and Website, plus a Dates
 * section with Birthday). Safe to call more than once: leaves existing settings alone.
 * Each field gets a stable default key, which is all that lets a copy from Your Details find it.
 */
export function seedDefaultProfileFields(tx: Transaction, communityId: string): void {
  const result = tx.insert(profileDateSettings).values({ communityId, revision: 1 })
    .onConflictDoNothing({ target: profileDateSettings.communityId }).run();
  if (!result.changes) return;

  const aboutId = randomUUID();
  const datesId = randomUUID();
  tx.insert(profileDateSection).values([
    { id: aboutId, communityId, name: "About", icon: "info", position: 0 },
    { id: datesId, communityId, name: "Dates", icon: null, position: 1 },
  ]).run();

  tx.insert(profileDateField).values([
    {
      id: randomUUID(),
      communityId,
      sectionId: aboutId,
      name: "About Me",
      defaultKey: "about-me",
      helpText: "Share as much or as little as you like.",
      type: "text",
      format: "multiline",
      archived: false,
      required: false,
      sharing: "community-visible",
      position: 0,
    },
    {
      id: randomUUID(),
      communityId,
      sectionId: aboutId,
      name: "Interests",
      defaultKey: "interests",
      helpText: "What do you enjoy?",
      type: "text",
      format: "short",
      archived: false,
      required: false,
      sharing: "community-visible",
      position: 1,
    },
    {
      id: randomUUID(),
      communityId,
      sectionId: aboutId,
      name: "Town or Region",
      defaultKey: "town",
      helpText: "A few words.",
      type: "text",
      format: "short",
      archived: false,
      required: false,
      sharing: "community-visible",
      position: 2,
    },
    {
      id: randomUUID(),
      communityId,
      sectionId: aboutId,
      name: "Website",
      defaultKey: "website",
      helpText: "A page you would like to share.",
      type: "link",
      format: "https",
      archived: false,
      required: false,
      sharing: "community-visible",
      position: 3,
    },
    {
      id: randomUUID(),
      communityId,
      sectionId: datesId,
      name: "Birthday",
      defaultKey: "birthday",
      helpText: "",
      type: "date",
      format: "month-day",
      archived: false,
      required: false,
      sharing: "selected-or-community",
      position: 0,
    },
  ]).run();
}
