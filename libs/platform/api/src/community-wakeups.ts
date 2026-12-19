import { EventEmitter } from "node:events";
import { Injectable, Module } from "@nestjs/common";
import type { CommunityLiveTopic } from "#contracts/community-live";

interface Wakeup {
  topic: CommunityLiveTopic;
  /** The only memberships that may hear it, or null for everyone in the community. */
  audience: ReadonlySet<string> | null;
}

/**
 * In-process wakeups for the pages members have open, published after a commit. A wakeup carries only its topic. A change
 * that only some members may know about goes to those members through `notifyMembers`, never to the whole community.
 */
@Injectable()
export class CommunityWakeups {
  private readonly events = new EventEmitter().setMaxListeners(0);

  subscribe(communityId: string, membershipId: string, listener: (topic: CommunityLiveTopic) => void) {
    const hear = ({ topic, audience }: Wakeup) => {
      if (audience === null || audience.has(membershipId)) listener(topic);
    };
    this.events.on(communityId, hear);
    return () => { this.events.off(communityId, hear); };
  }

  notify(communityId: string, ...topics: CommunityLiveTopic[]) {
    this.publish(communityId, topics, null);
  }

  notifyMembers(communityId: string, membershipIds: readonly string[], ...topics: CommunityLiveTopic[]) {
    if (membershipIds.length > 0) this.publish(communityId, topics, new Set(membershipIds));
  }

  private publish(communityId: string, topics: readonly CommunityLiveTopic[], audience: Wakeup["audience"]) {
    for (const topic of topics) this.events.emit(communityId, { topic, audience } satisfies Wakeup);
  }
}

// A static module, so core's stream and every feature that publishes share one app-wide instance.
@Module({ providers: [CommunityWakeups], exports: [CommunityWakeups] })
export class CommunityWakeupsModule {}
