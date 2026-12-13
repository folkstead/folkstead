import { Inject, Injectable } from "@nestjs/common";
import type { AreaMember, AreaSource, AreaTransaction } from "#communities/api";
import { MeetupsService } from "./meetups.service.js";

/** What Meetups gives core: the member's next Meetup, Meetups awaiting a reply, and unseen change notices, for Home; and the upcoming and awaiting-a-reply Meetups across communities, for the Communities Dashboard. */
@Injectable()
export class MeetupsAreaSource implements AreaSource {
  readonly area = "meetups" as const;

  constructor(@Inject(MeetupsService) private readonly meetups: MeetupsService) {}

  home(tx: AreaTransaction, viewer: AreaMember) {
    return this.meetups.priorities(tx, viewer);
  }

  dashboard(tx: AreaTransaction, members: readonly AreaMember[]) {
    return this.meetups.dashboard(tx, members);
  }
}
