import { EventEmitter } from "node:events";
import { Injectable, Module } from "@nestjs/common";

// A new message from a member, published after commit. Only shared feeds and direct messages publish; automated notices do not.
export interface ChatArrival {
  communityId: string;
  messageId: string;
  authorMemberId: string;
  // Set for a direct message: the conversation and its two participants.
  conversation: null | { id: string; memberIds: readonly [string, string] };
}

@Injectable()
export class ChatArrivals {
  private readonly events = new EventEmitter().setMaxListeners(0);

  subscribe(communityId: string, listener: (arrival: ChatArrival) => void) {
    this.events.on(communityId, listener);
    return () => this.events.off(communityId, listener);
  }

  publish(arrival: ChatArrival) {
    this.events.emit(arrival.communityId, arrival);
  }
}

// A static module, so every importer (Chat and Direct Messages) shares one app-wide instance.
@Module({ providers: [ChatArrivals], exports: [ChatArrivals] })
export class ChatArrivalsModule {}
