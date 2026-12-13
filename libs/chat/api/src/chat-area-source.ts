import { Injectable } from "@nestjs/common";
import type { AreaMember, AreaSource, AreaTransaction } from "#communities/api";
import { unreadCounts } from "./chat.service.js";

/** What Community Chat gives core: its unread summary for Home, and Announcements plus Community Chat unread for the switcher. */
@Injectable()
export class ChatAreaSource implements AreaSource {
  readonly area = "chat" as const;

  home(tx: AreaTransaction, viewer: AreaMember) {
    return unreadCounts(tx, viewer);
  }

  unread(tx: AreaTransaction, members: readonly AreaMember[]) {
    return new Map(members.map((member) => {
      const { announcements, community } = unreadCounts(tx, member);
      return [member.id, announcements + community];
    }));
  }
}
