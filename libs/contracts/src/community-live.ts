import { z } from "zod";

/**
 * What changed in a community, for pages that are open now. A wakeup names only the topic, never an item or a person, since
 * every member may hear it, including one who cannot see what changed.
 */
export const communityLiveTopicSchema = z.enum(["meetups", "home", "quick-invites", "activity-ideas", "discussions"]);
export type CommunityLiveTopic = z.infer<typeof communityLiveTopicSchema>;

/** One event on a community's live stream. The first names no topic: the stream is open. */
export const communityLiveEventSchema = z.strictObject({ topic: communityLiveTopicSchema.nullable() });
export type CommunityLiveEvent = z.infer<typeof communityLiveEventSchema>;
