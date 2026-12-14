import { Injectable, NotFoundException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { parseProjectedMeetupDate } from "#contracts/meetup";
import type { ChatShareable, ChatShareViewer } from "#messaging/api";
import { featureEnabled, requireFeature } from "#platform/api";
import { savedMeetupSeriesDate, useMeetupSeriesDate } from "./meetup-series-dates.js";
import { meetup } from "./schema.js";

type Reading = Parameters<ChatShareable<"meetup">["shared"]>[0];
type Writing = Parameters<ChatShareable<"meetup">["requireShareable"]>[0];

/** A Meetup shared into Chat. Both calls check the Meetups switch, and read only this community's Meetups. */
@Injectable()
export class MeetupsShareable implements ChatShareable<"meetup"> {
  readonly kind = "meetup";

  requireShareable(tx: Writing, { community }: ChatShareViewer, meetupId: string) {
    requireFeature(community, "meetups");
    const target = parseProjectedMeetupDate(meetupId);
    if (target) {
      const saved = savedMeetupSeriesDate(tx, community.id, target);
      return useMeetupSeriesDate(tx, community.id, target, new Date(), saved).id;
    }
    if (!this.row(tx, community.id, meetupId)) throw new NotFoundException({ code: "MEETUP_NOT_FOUND" });
    return meetupId;
  }

  shared(db: Reading, { community }: ChatShareViewer, meetupId: string) {
    return featureEnabled(community, "meetups") ? this.row(db, community.id, meetupId) ?? null : null;
  }

  private row(db: Reading, communityId: string, meetupId: string) {
    const row = db.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.id, meetupId))).get();
    if (!row) return undefined;
    return {
      id: row.id, title: row.title, startAt: row.startAt.toISOString(), durationMinutes: row.durationMinutes,
      mode: row.mode, status: row.status, planningZone: row.planningZone, version: row.version,
    };
  }
}
