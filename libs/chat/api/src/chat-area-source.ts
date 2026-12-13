import { Injectable } from "@nestjs/common";
import type { AreaMember, AreaSource, AreaTransaction } from "#communities/api";
import { featureEnabled } from "#platform/api";
import { unreadCommunities, unreadCounts } from "./chat.service.js";

/** What Community Chat gives core: its unread summary for Home, Announcements plus Community Chat unread for the switcher, and the communities with unread in each feed for the Communities Dashboard. */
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

  // Announcements is a sub-feature, so its feed leaves out communities where that switch is off (featureEnabled also checks Chat above it).
  dashboard(tx: AreaTransaction, members: readonly AreaMember[]) {
    const announcements = members.filter(({ community }) => featureEnabled(community, "announcements"));
    return {
      unreadAnnouncements: unreadCommunities(tx, announcements.map(({ id }) => id), "announcements"),
      unreadCommunityChat: unreadCommunities(tx, members.map(({ id }) => id), "community"),
    };
  }
}
