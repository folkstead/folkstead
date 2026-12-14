import { Inject, Injectable } from "@nestjs/common";
import type { AreaMember, AreaSource, AreaTransaction } from "#communities/api";
import { QuickInvitesService } from "./quick-invites.service.js";
import { MeetupsService } from "./meetups.service.js";

/** What Meetups gives core: the member's next Meetup, Meetups awaiting a reply, and unseen change notices, for Home; and the upcoming and awaiting-a-reply Meetups across communities, for the Communities Dashboard. */
@Injectable()
export class MeetupsAreaSource implements AreaSource {
  readonly area = "meetups" as const;

  constructor(
    @Inject(MeetupsService) private readonly meetups: MeetupsService,
    @Inject(QuickInvitesService) private readonly quickInvites: QuickInvitesService,
  ) {}

  home(tx: AreaTransaction, viewer: AreaMember) {
    const quickInvites = this.quickInvites.home(tx, viewer);
    return { ...this.meetups.priorities(tx, viewer), ...(quickInvites.length ? { quickInvites } : {}) };
  }

  dashboard(tx: AreaTransaction, members: readonly AreaMember[]) {
    return this.meetups.dashboard(tx, members);
  }
}
