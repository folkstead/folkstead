import { communityHomeSchema } from "#communities/contracts";
import { meetupPrioritiesSchema } from "../../../../libs/contracts/src/meetup.js";

/** Core's Home route for a community; the Meetups entry of it is what `/meetups/priorities` used to answer. */
export const homePath = (communityId: string) => "/api/communities/" + communityId + "/home";

/** The `meetups` entry of a `/home` response body, parsed as Meetups' own contract. Throws when the entry is missing. */
export function meetupsHome(body: unknown) {
  const entry = communityHomeSchema.parse(body).areas.find(({ id }) => id === "meetups");
  if (!entry) throw new Error("Home has no meetups entry");
  return meetupPrioritiesSchema.parse(entry.data);
}
