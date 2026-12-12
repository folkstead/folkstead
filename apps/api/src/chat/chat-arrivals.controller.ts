import { Controller, Get, Head, HttpCode, Inject, Param, Req, Res, UseGuards } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { Request, Response } from "express";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { directMute } from "../db/schema.js";
import { ChatService } from "./chat.service.js";
import { ChatArrivals } from "./feed-changes.js";
import type { ChatArrival } from "./feed-changes.js";
import { streamWakeups } from "./wakeup-stream.js";

// One stream per member per community. It names only the id of a new message from someone else that the member
// could be notified about, so a sound never needs the message content.
@Controller("api/communities/:id/chat-arrivals")
@UseGuards(SessionGuard)
export class ChatArrivalsController implements OnModuleDestroy {
  private readonly closeStreams = new Set<() => void>();

  constructor(
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(ChatArrivals) private readonly arrivals: ChatArrivals,
    @Inject(AUTH) private readonly auth: PlatformAuth,
    @Inject(DATABASE) private readonly db: AppDatabase,
  ) {}

  @Head()
  @HttpCode(204)
  head(@Req() request: Request, @Param("id") communityId: string) {
    this.chat.access(platformAccount(request).id, communityId);
  }

  @Get()
  stream(@Req() request: Request, @Res() response: Response, @Param("id") communityId: string) {
    const accountId = platformAccount(request).id;
    const member = this.chat.access(accountId, communityId);
    streamWakeups({
      request, response, auth: this.auth, db: this.db, accountId, streams: this.closeStreams,
      authorize: () => {
        if (this.chat.access(accountId, communityId).id !== member.id) throw new Error("Membership changed");
      },
      head: () => 0,
      subscribe: (wake) => this.arrivals.subscribe(communityId, (arrival) => {
        if (this.audible(arrival, member.id)) wake(arrival.messageId);
      }),
      data: (_head, messageId) => ({ messageId }),
    });
  }

  // Not the author's own message, and for a direct message only its participants who have not muted it.
  private audible({ communityId, authorMemberId, conversation }: ChatArrival, memberId: string) {
    if (authorMemberId === memberId) return false;
    if (!conversation) return true;
    if (!conversation.memberIds.includes(memberId)) return false;
    return !this.db.select({ one: directMute.memberId }).from(directMute).where(and(
      eq(directMute.communityId, communityId), eq(directMute.conversationId, conversation.id), eq(directMute.memberId, memberId),
    )).get();
  }

  onModuleDestroy() {
    for (const close of [...this.closeStreams]) close();
  }
}
