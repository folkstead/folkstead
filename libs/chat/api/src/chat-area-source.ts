import { Inject, Injectable } from "@nestjs/common";
import type { AreaMember, AreaSource, AreaTransaction } from "#communities/api";
import { featureEnabled, MEMBER_BLOCKS } from "#platform/api";
import type { MemberBlocks } from "#platform/api";
import { chatActivity } from "./chat-activity.js";
import { unreadCommunities, unreadCounts } from "./chat.service.js";

/** What Community Chat gives core: its unread summary for Home, Announcements plus Community Chat unread for the switcher, its recent activity for Home, and the communities with unread in each feed for the Communities Dashboard. */
@Injectable()
export class ChatAreaSource implements AreaSource {
  readonly area = "chat" as const;

  constructor(@Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks) {}

  home(tx: AreaTransaction, viewer: AreaMember) {
    return unreadCounts(tx, viewer);
  }

  unread(tx: AreaTransaction, members: readonly AreaMember[]) {
    return new Map(members.map((member) => {
      const { announcements, community } = unreadCounts(tx, member);
      return [member.id, announcements + community];
    }));
  }

  activity(tx: AreaTransaction, viewer: AreaMember, since: Date, limit: number) {
    return chatActivity(tx, viewer, this.blocks.blockedWith(tx, viewer.communityId, viewer.id), since, limit);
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
