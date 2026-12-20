import { Inject, Injectable } from "@nestjs/common";
import type { AreaMember, AreaSource, AreaTransaction } from "#communities/api";
import { MEMBER_BLOCKS } from "#platform/api";
import type { MemberBlocks } from "#platform/api";
import { MeetupsActivity } from "./meetups-activity.js";
import { QuickInvitesService } from "./quick-invites.service.js";
import { meetupsOverview } from "./meetups-overview.js";
import { MeetupsService } from "./meetups.service.js";

/** What Meetups gives core: the member's next Meetup, Meetups awaiting a reply, unseen change notices, and recent activity, for Home; and the upcoming and awaiting-a-reply Meetups across communities, for the Communities Dashboard; and what waits in each community, for the overview. */
@Injectable()
export class MeetupsAreaSource implements AreaSource {
  readonly area = "meetups" as const;

  constructor(
    @Inject(MeetupsService) private readonly meetups: MeetupsService,
    @Inject(QuickInvitesService) private readonly quickInvites: QuickInvitesService,
    @Inject(MeetupsActivity) private readonly recent: MeetupsActivity,
    @Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks,
  ) {}

  home(tx: AreaTransaction, viewer: AreaMember) {
    const quickInvites = this.quickInvites.home(tx, viewer);
    return { ...this.meetups.priorities(tx, viewer), ...(quickInvites.length ? { quickInvites } : {}) };
  }

  activity(tx: AreaTransaction, viewer: AreaMember, since: Date, limit: number) {
    return this.recent.activity(tx, viewer, since, limit);
  }

  dashboard(tx: AreaTransaction, members: readonly AreaMember[], sessionId: string) {
    return this.meetups.dashboard(tx, members, sessionId);
  }

  overview(tx: AreaTransaction, members: readonly AreaMember[]) {
    return meetupsOverview(tx, members, this.blocks);
  }
}
