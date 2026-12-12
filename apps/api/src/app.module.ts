import "reflect-metadata";
import { demoAdmission } from "./demo/admission.js";
import { mountDemo } from "./demo/demo.js";
import { Controller, Get, Module, Req, UseGuards } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter } from "@nestjs/platform-express";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { toNodeHandler } from "better-auth/node";
import express from "express";
import type { Request } from "express";
import { APP_CONFIG } from "./config.js";
import type { AppConfig } from "./config.js";
import { accountChangedCode, accountHeader } from "../../../libs/contracts/src/account.js";
import { AUTH, createAuth } from "./auth/auth.js";
import type { PlatformAuth } from "./auth/auth.js";
import { SessionGuard, platformAccount, readPlatformSession } from "./auth/session.guard.js";
import { CommunitiesController } from "./communities/communities.controller.js";
import { CommunitiesService } from "./communities/communities.service.js";
import { ConversationsModule } from "./conversations/conversations.module.js";
import { chatPhotoMaxBytes } from "../../../libs/contracts/src/chat.js";
import { LogoService, logoMaxBytes } from "./communities/logo.service.js";
import { MembershipGuard } from "./communities/membership.guard.js";
import { DATABASE, openDatabase } from "./db/database.js";
import { InvitationsController } from "./invitations/invitations.controller.js";
import { InvitationsService } from "./invitations/invitations.service.js";
import { MeetupsModule } from "./meetups/meetups.module.js";
import { ProfileDatesController } from "./profile-dates/profile-dates.controller.js";
import { ProfileDatesService } from "./profile-dates/profile-dates.service.js";
import { SuggestedTimesController } from "./usual-times/suggested-times.controller.js";
import { SuggestedTimesService } from "./usual-times/suggested-times.service.js";
import { UsualTimesController } from "./usual-times/usual-times.controller.js";
import { UsualTimesService } from "./usual-times/usual-times.service.js";
import { MembersController } from "./members/members.controller.js";
import { MembersService } from "./members/members.service.js";
import { MAIL } from "./mail/mail.service.js";
import type { MailService, TestInbox } from "./mail/mail.service.js";
import { ChatModule } from "./chat/chat.module.js";
import { ChatFeedWakeupsModule } from "./chat/feed-changes.js";
import { ChatPhotoFiles } from "./chat/chat-photo-files.js";
import { purgeExpiredChatReports } from "./chat/chat-report-records.js";
import { StaffModule } from "./staff/staff.module.js";
import { DirectMessagesModule } from "./direct-messages/direct-messages.module.js";

@Controller("api")
class PlatformController {
  @Get("health")
  health() {
    return { status: "ok" };
  }

  @Get("session")
  @UseGuards(SessionGuard)
  session(@Req() request: Request) {
    const { email } = platformAccount(request);
    return { email };
  }
}

@Module({})
class AppModule {
  static register(
    database: ReturnType<typeof openDatabase>,
    config: AppConfig,
    mail: MailService,
    auth: PlatformAuth,
  ): DynamicModule {
    const meetups = MeetupsModule.register(database.db, auth, config.attendanceNoticeDelayMs);
    const conversations = ConversationsModule.register(database.db, auth);
    return {
      module: AppModule,
      imports: [ChatFeedWakeupsModule, meetups, conversations, ChatModule.register(database.db, auth, config, meetups, conversations),
        DirectMessagesModule.register(database.db, auth, config), StaffModule.register(database.db, auth, config)],
      controllers: [PlatformController, CommunitiesController, InvitationsController, ProfileDatesController, UsualTimesController, SuggestedTimesController, MembersController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: DATABASE, useValue: database.db },
        { provide: AUTH, useValue: auth },
        { provide: MAIL, useValue: mail },
        SessionGuard,
        MembershipGuard,
        CommunitiesService,
        InvitationsService,
        LogoService,
        ProfileDatesService,
        UsualTimesService,
        SuggestedTimesService,
        MembersService,
      ],
    };
  }
}

export async function createApp(config: AppConfig, mail: MailService, inbox?: TestInbox) {
  const database = openDatabase(config.databasePath);
  const adapter = new ExpressAdapter();
  const server = adapter.getInstance<ReturnType<typeof express>>();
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
      if (request.method === "OPTIONS" && request.get("access-control-request-method")) {
        response.set({
          "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, PATCH, DELETE",
          "Access-Control-Allow-Headers": "content-type, idempotency-key, x-expected-logo-version, " + accountHeader,
          "Access-Control-Max-Age": "600",
        });
        response.status(204).end();
        return;
      }
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && origin !== config.origin && !native) {
      response.status(403).json({ code: "INVALID_ORIGIN" });
      return;
    }
    next();
  });

  const backgroundMail = new Set<Promise<unknown>>();
  async function flushMail() { await Promise.allSettled(backgroundMail); }
  const admission = config.demo ? demoAdmission(flushMail) : undefined;
  if (admission) server.use("/api", admission.middleware);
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
  server.post("/api/communities/:id/chat/:feed/photos", (request, response, next) => {
    rawPhoto(request, response, (error?: unknown) => {
      if (!error) {
        next();
      } else if (typeof error === "object" && "status" in error && error.status === 413) {
        response.status(413).json({ code: "CHAT_PHOTO_TOO_LARGE" });
      } else {
        response.status(400).json({ code: "INVALID_CHAT_PHOTO" });
      }
    });
  });

  try {
    // Report evidence that expired while the app was down, or that a restore brought back, goes before any request is served.
    purgeExpiredChatReports(database.db);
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
      AppModule.register(database, config, mail, auth),
      adapter,
      { logger: false, abortOnError: false },
    );
    if (admission) app.useGlobalInterceptors(admission.interceptor);
    const publicAuth = new Set([
      "/sign-up/email", "/sign-in/email", "/sign-out",
      "/verify-email", "/send-verification-email", "/request-password-reset", "/reset-password",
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
    await app.get(ChatPhotoFiles, { strict: false }).sweep();
    return {
      app,
      server,
      flushMail,
      db: database.db,
      async close() {
        await app.close();
        await flushMail();
        database.close();
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
