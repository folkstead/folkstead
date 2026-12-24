import "reflect-metadata";
import { demoAdmission } from "./demo/admission.js";
import { mountDemo } from "./demo/demo.js";
import { Body, Controller, Get, HttpCode, Inject, Module, Post, Req, UseGuards } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { DynamicModule } from "@nestjs/common";
import { dirname, resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter } from "@nestjs/platform-express";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { toNodeHandler } from "better-auth/node";
import express from "express";
import type { Request } from "express";
import { z } from "zod";
import type { AppConfig } from "./config.js";
import { demoPasskeyOrigin } from "./config.js";
import { accountChangedCode, accountHeader, passwordResetNoticeSchema } from "../../../libs/contracts/src/account.js";
import { cloudflareClientAddressHeader, createAuth } from "./auth/auth.js";
import type { PlatformAuth } from "./auth/auth.js";
import { purgeSignupContinuations } from "./auth/signup-continuation.js";
import { InvitationEnrollment } from "./auth/invitation-enrollment.js";
import { InvitationEnrollmentController } from "./auth/invitation-enrollment.controller.js";
import { CommunityPasswordResetController } from "./auth/community-password-reset.controller.js";
import { areaSourcesFrom, CommunitiesModule, logoMaxBytes } from "#communities/api";
import { ConversationsModule, DiscussionsShareable } from "#discussions/api";
import { chatShareablesFrom } from "#messaging/api";
import { chatPhotoMaxBytes } from "#chat/contracts";
import { profilePhotoMaxBytes } from "#contracts/profile-photo";
import { communityHelpBodyLimit } from "#contracts/community-help";
import { communityPagesBodyLimit } from "#contracts/community-pages";
import { openDatabase } from "./db/database.js";
import { InvitationsModule } from "#invitations/api";
import { activityIdeasLifecycle, meetupMemberLifecycle, MeetupsAreaSource, MeetupsModule, MeetupPhotosShareable, MeetupsShareable, quickInviteLifecycle, QuickInviteShareable } from "#meetups/api";
import { profileDatesLifecycle, ProfileDatesModule, seedDefaultProfileFields } from "#profile-dates/api";
import { availableToCallBadge, availableToCallLifecycle, usualTimesAccessStatus, UsualTimesModule } from "#usual-times/api";
import { accountDetailsLifecycle, accountPhotoLifecycle, AccountPhotoService, MembersModule, ProfilePhotoService } from "#members/api";
import { memberRemovalLifecycle } from "./members/member-removal-lifecycle.js";
import type { TestInbox } from "./mail/mail.service.js";
import { ChatAreaSource, ChatFeedWakeupsModule, chatLifecycle, ChatModule, ChatPhotoFiles, ChatPostsModule, MessagePhotosModule, purgeExpiredChatReports } from "#chat/api";
import { StaffModule } from "./staff/staff.module.js";
import type { MailService } from "#platform/api";
import type { Database } from "#platform/api";
import { user } from "#platform/api/schema";
import { APP_CONFIG, AUTH, MAIL, SessionGuard, platformAccount, readPlatformSession, MembershipGuard, DATABASE, memberExtensions, ScheduledPostsModule, validation } from "#platform/api";
import { DirectMessagesModule, directMessageBlocks, directMessageLifecycle } from "#direct-messages/api";
import { NotificationPreferences } from "./notifications/notification-preferences.js";
import { NotificationsController } from "./notifications/notifications.controller.js";
import { PushDevices } from "./notifications/push-devices.js";
import { PushFocus } from "./notifications/push-focus.js";
import { syntheticPushProvider, webPushProvider } from "./notifications/push-provider.js";
import { notificationsAccessStatus, NotificationTools } from "./notifications/notification-tools.js";
import type { PushProvider } from "./notifications/push-provider.js";
import { queueQuickInvitePush } from "./notifications/quick-invite-alert.js";
import { queueChatPostPush, queueReactionPush } from "./notifications/chat-alert.js";
import { PushQueue, queueDirectMessagePush } from "./notifications/push-queue.js";
import { queueMeetupPush } from "./notifications/meetup-push.js";
import { ActivityLogController } from "./activity-log.controller.js";
import { SetupController } from "./setup/setup.controller.js";
import { SetupService } from "./setup/setup.service.js";
import { purgeCommunityActivity } from "#platform/api";

@Controller("api")
class PlatformController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get("health")
  health() {
    return { status: "ok" };
  }

  @Get("session")
  @UseGuards(SessionGuard)
  session(@Req() request: Request) {
    const { id, email } = platformAccount(request);
    const account = this.db.select({ emailFree: user.emailFree, passwordResetNotice: user.passwordResetNotice }).from(user).where(eq(user.id, id)).get();
    // An account that joined without email already has device preferences keyed by its ID.
    return { id, email, ...(email !== null && account?.emailFree ? { useAccountIdForStorage: true } : {}),
      ...(account?.passwordResetNotice ? { passwordResetNotice: account.passwordResetNotice } : {}) };
  }

  @Post("session/password-reset-notice/acknowledge")
  @UseGuards(SessionGuard)
  @HttpCode(200)
  acknowledgePasswordReset(@Req() request: Request, @Body() body: unknown) {
    const { noticeId } = validation(passwordResetNoticeSchema, body);
    this.db.update(user).set({ passwordResetNotice: null }).where(and(
      eq(user.id, platformAccount(request).id), eq(user.passwordResetNotice, noticeId),
    )).run();
    return { status: true };
  }
}

@Module({})
class AppModule {
  static register(
    database: ReturnType<typeof openDatabase>,
    config: AppConfig,
    mail: MailService,
    auth: PlatformAuth,
    testPush?: PushProvider,
  ): DynamicModule {
    const pushDevices = new PushDevices(database.db, config);
    // What features add to members, bound once: who blocks whom, the badges beside a name, the statuses in Member Access, and what a
    // feature does when a member's access changes.
    const members = memberExtensions({
      blocks: directMessageBlocks, badges: [availableToCallBadge],
      accessStatus: [usualTimesAccessStatus, notificationsAccessStatus(pushDevices)],
      lifecycle: [profileDatesLifecycle, availableToCallLifecycle, chatLifecycle, directMessageLifecycle, activityIdeasLifecycle,
        meetupMemberLifecycle, quickInviteLifecycle, memberRemovalLifecycle, accountDetailsLifecycle,
        accountPhotoLifecycle],
    });
    // Chat implements the automatic posts (join notices, attendance notices, celebrations) and MEETUP_CHAT. The one scheduled-posts
    // timer brings the automatic posts with it to the features whose posts come due later.
    const chatPosts = ChatPostsModule.register();
    const scheduled = ScheduledPostsModule.register(database.db, chatPosts);
    const photos = MessagePhotosModule.register(database.db, config);
    const conversations = ConversationsModule.register(database.db, auth, photos);
    const pushFocus = new PushFocus();
    const push = pushDevices.availability() === "available"
      ? testPush ?? (config.webPush === "web" ? webPushProvider(config.origin) : syntheticPushProvider)
      : undefined;
    const meetups = MeetupsModule.register(database.db, auth, chatPosts, members, scheduled, config.attendanceNoticeDelayMs,
      push && queueQuickInvitePush(pushFocus), photos, push && queueMeetupPush(pushFocus));
    const reactionPush = push ? queueReactionPush(pushFocus) : undefined;
    const directMessages = DirectMessagesModule.register(database.db, auth, photos, push && queueDirectMessagePush(pushFocus), reactionPush, members);
    // What a Chat message can carry is listed here, not imported by Chat.
    const shareables = chatShareablesFrom([conversations, meetups], [DiscussionsShareable, MeetupsShareable, QuickInviteShareable, MeetupPhotosShareable]);
    const chat = ChatModule.register(database.db, auth, config, shareables, scheduled, members,
      push && reactionPush ? { post: queueChatPostPush(pushFocus), reaction: reactionPush } : {});
    // Core reads Home, unread totals, and the Communities Dashboard through the areas' sources; the same module objects are reused so Nest builds each once.
    const areaSources = areaSourcesFrom([chat, meetups], [ChatAreaSource, MeetupsAreaSource]);
    const communities = CommunitiesModule.register(
      database.db, auth, resolve(dirname(config.databasePath), "logos"), areaSources, scheduled, [seedDefaultProfileFields],
    );
    return {
      module: AppModule,
      imports: [ChatFeedWakeupsModule, meetups, conversations, chat,
        directMessages, StaffModule.register(database.db, auth, config, scheduled),
        UsualTimesModule.register(database.db, auth), ProfileDatesModule.register(database.db, auth, members, scheduled),
        communities, InvitationsModule.register(database.db, auth, config, mail, communities, members, chatPosts),
        MembersModule.register(database.db, auth, config, members, photos)],
      controllers: [PlatformController, NotificationsController, ActivityLogController, SetupController, InvitationEnrollmentController, CommunityPasswordResetController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: DATABASE, useValue: database.db },
        { provide: AUTH, useValue: auth },
        { provide: MAIL, useValue: mail },
        SessionGuard,
        MembershipGuard,
        InvitationEnrollment,
        NotificationPreferences,
        NotificationTools,
        SetupService,
        { provide: PushDevices, useValue: pushDevices },
        { provide: PushFocus, useValue: pushFocus },
        { provide: PushQueue, useValue: new PushQueue(database.db, pushFocus, push, testPush === undefined, pushDevices.syntheticTests()) },
      ],
    };
  }
}

const clientIp = z.union([z.ipv4(), z.ipv6()]);

export async function createApp(config: AppConfig, mail: MailService, inbox?: TestInbox, testPush?: PushProvider) {
  const database = openDatabase(config.databasePath);
  const adapter = new ExpressAdapter();
  const server = adapter.getInstance<ReturnType<typeof express>>();
  const localPasskeyOrigin = demoPasskeyOrigin(config);
  server.disable("x-powered-by");
  server.use((_request, response, next) => {
    response.set("Referrer-Policy", "no-referrer");
    response.set("X-Content-Type-Options", "nosniff");
    next();
  });
  server.use("/api", (request, response, next) => {
    response.set("Cache-Control", "no-store");
    const origin = request.get("origin");
    // The dev inbox holds verification and reset links, so no origin but the web app may read it.
    const native = origin !== undefined && config.nativeOrigins.includes(origin) && !/^\/dev\/inbox(?:\/|$)/i.test(request.path);
    if (config.nativeOrigins.length > 0) response.vary("Origin");
    if (native) {
      response.set("Access-Control-Allow-Origin", origin);
      response.set("Access-Control-Allow-Credentials", "true");
      response.set("Access-Control-Expose-Headers", accountHeader);
    }
    if (config.clientAddress === "cloudflare-tunnel" && /^\/auth(?:\/|$)/i.test(request.path)
      && !clientIp.safeParse(request.get(cloudflareClientAddressHeader)).success) {
      response.status(400).json({ code: "INVALID_CLIENT_ADDRESS" });
      return;
    }
    if (native && request.method === "OPTIONS" && request.get("access-control-request-method")) {
      response.set({
        "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, PATCH, DELETE",
        "Access-Control-Allow-Headers": "content-type, idempotency-key, x-expected-logo-version, x-photo-consent, " + accountHeader,
        "Access-Control-Max-Age": "600",
      });
      response.status(204).end();
      return;
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && origin !== config.origin
      && (localPasskeyOrigin === undefined || origin !== localPasskeyOrigin) && !native) {
      response.status(403).json({ code: "INVALID_ORIGIN" });
      return;
    }
    next();
  });

  const backgroundMail = new Set<Promise<unknown>>();
  async function flushMail() { await Promise.allSettled(backgroundMail); }
  const admission = config.demo ? demoAdmission(flushMail) : undefined;
  if (admission) server.use("/api", admission.middleware);
  // Each save can hold a full list of multilingual content, beyond the default JSON limit.
  server.put("/api/communities/:id/settings/help", express.json({ limit: communityHelpBodyLimit }));
  server.put("/api/communities/:id/settings/pages", express.json({ limit: communityPagesBodyLimit }));

  const rawLogo = express.raw({ type: () => true, limit: logoMaxBytes, inflate: false });
  server.put("/api/communities/:id/logo", (request, response, next) => {
    rawLogo(request, response, (error?: unknown) => {
      if (!error) {
        next();
      } else if (typeof error === "object" && "status" in error && error.status === 413) {
        response.status(413).json({ code: "LOGO_TOO_LARGE" });
      } else {
        response.status(400).json({ code: "INVALID_LOGO" });
      }
    });
  });

  const rawPhoto = express.raw({ type: () => true, limit: chatPhotoMaxBytes, inflate: false });
  const photoUpload: express.RequestHandler = (request, response, next) => {
    rawPhoto(request, response, (error?: unknown) => {
      if (!error) {
        next();
      } else if (typeof error === "object" && "status" in error && error.status === 413) {
        response.status(413).json({ code: "CHAT_PHOTO_TOO_LARGE" });
      } else {
        response.status(400).json({ code: "INVALID_CHAT_PHOTO" });
      }
    });
  };
  // Photos in Community Chat and Announcements, in a direct message, and on a Discussion topic or reply.
  server.post(["/api/communities/:id/chat/:feed/photos", "/api/communities/:id/direct-messages/:conversationId/photos", "/api/communities/:id/threads/photos", "/api/communities/:id/meetups/:meetupId/photos"], photoUpload);

  const rawProfilePhoto = express.raw({ type: () => true, limit: profilePhotoMaxBytes, inflate: false });
  server.put(["/api/communities/:id/members/me/photo", "/api/account/photo"], (request, response, next) => {
    rawProfilePhoto(request, response, (error?: unknown) => {
      if (!error) {
        next();
      } else if (typeof error === "object" && "status" in error && error.status === 413) {
        response.status(413).json({ code: "PROFILE_PHOTO_TOO_LARGE" });
      } else {
        response.status(400).json({ code: "INVALID_PROFILE_PHOTO" });
      }
    });
  });

  try {
    // Report evidence that expired while the app was down, or that a restore brought back, goes before any request is served.
    purgeExpiredChatReports(database.db);
    purgeCommunityActivity(database.db);
    purgeSignupContinuations(database.db);
    const auth = createAuth(config, database.db, mail, (task) => {
      backgroundMail.add(task);
      void task.then(
        () => { backgroundMail.delete(task); },
        () => {
          backgroundMail.delete(task);
          console.error("A Folkstead authentication background action failed.");
        },
      );
    });
    const app = await NestFactory.create<NestExpressApplication>(
      AppModule.register(database, config, mail, auth, testPush),
      adapter,
      { logger: false, abortOnError: false },
    );
    if (admission) app.useGlobalInterceptors(admission.interceptor);
    const publicAuth = new Set([
      "/sign-up/email", "/sign-in/email", "/sign-in/username", "/sign-out",
      "/verify-email", "/send-verification-email", "/request-password-reset", "/reset-password", "/redeem-community-password-reset",
    ]);
    server.use("/api/auth", async (request, response, next) => {
      const path = request.path.replace(/\/+$/, "");
      const claimed = request.get(accountHeader);
      const needsSession = !publicAuth.has(path) && !path.startsWith("/reset-password/");
      if (needsSession || claimed !== undefined) {
        const session = await readPlatformSession(auth, database.db, request.headers);
        if (needsSession && session.status === "inactive") {
          response.status(401).json({ code: "SIGN_IN_REQUIRED" });
          return;
        }
        // A tab left open by the previous person must not sign in, sign out, or change settings as the current one.
        if (claimed !== undefined && session.status === "active" && session.account.id !== claimed) {
          response.status(409).json({ code: accountChangedCode });
          return;
        }
      }
      next();
    });
    const authHandler = toNodeHandler(auth);
    server.all("/api/auth/{*path}", async (request, response) => {
      const end = admission?.begin(request);
      try { await authHandler(request, response); } finally { end?.(); }
    });
    mountDemo(server, config, database.db, auth, inbox, admission);
    // Development and the hosted demo capture mail here; production SMTP never does.
    if ((config.local || config.demo) && inbox) {
      server.get("/api/dev/inbox", async (request, response) => {
        if (request.socket.remoteAddress !== "127.0.0.1" || request.get("sec-fetch-site") === "cross-site") {
          response.sendStatus(404);
          return;
        }
        // Mail is sent in the background; wait for it so the previous request's message is already captured.
        await flushMail();
        response.json({ messages: inbox.messages });
      });
    }
    // Photo files that a restart or restore left behind after their photos were discarded.
    const sharedPhotoFiles = app.get(ChatPhotoFiles, { strict: false });
    const profilePhotos = app.get(ProfilePhotoService, { strict: false });
    const accountPhotos = app.get(AccountPhotoService, { strict: false });
    const sweepPhotos = () => Promise.all([sharedPhotoFiles.sweep(), profilePhotos.sweepRemoved(), accountPhotos.sweep()]);
    await sweepPhotos();
    let photoCleanup = Promise.resolve();
    const activityCleanup = setInterval(() => {
      try {
        purgeCommunityActivity(database.db);
      } catch {
        console.error("Folkstead could not prune expired community activity.");
      }
      try {
        purgeSignupContinuations(database.db);
      } catch {
        console.error("Folkstead could not prune expired signup continuations.");
      }
      photoCleanup = photoCleanup.then(async () => { await sweepPhotos(); }).catch(() => {
        console.error("Folkstead could not check for photo files awaiting removal.");
      });
    }, 60 * 60 * 1_000).unref();
    return {
      app,
      server,
      flushMail,
      db: database.db,
      async close() {
        clearInterval(activityCleanup);
        await app.close();
        await photoCleanup;
        await flushMail();
        database.close();
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
