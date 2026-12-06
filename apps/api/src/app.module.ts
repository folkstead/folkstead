import "reflect-metadata";
import { Controller, Get, Module, Req, UseGuards } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter } from "@nestjs/platform-express";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { toNodeHandler } from "better-auth/node";
import express from "express";
import type { Request } from "express";
import type { AppConfig } from "./config.js";
import { AUTH, createAuth } from "./auth/auth.js";
import { SessionGuard, platformAccount } from "./auth/session.guard.js";
import { DATABASE, openDatabase } from "./db/database.js";
import { MAIL } from "./mail/mail.service.js";
import type { LocalInbox, MailService } from "./mail/mail.service.js";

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
  static register(database: ReturnType<typeof openDatabase>, config: AppConfig, mail: MailService): DynamicModule {
    return {
      module: AppModule,
      controllers: [PlatformController],
      providers: [
        { provide: DATABASE, useValue: database.db },
        { provide: AUTH, useValue: createAuth(config, database.db, mail) },
        { provide: MAIL, useValue: mail },
        SessionGuard,
      ],
    };
  }
}

export async function createApp(config: AppConfig, mail: MailService, inbox?: LocalInbox) {
  const database = openDatabase(config.databasePath);
  const adapter = new ExpressAdapter();
  const server = adapter.getInstance<ReturnType<typeof express>>();
  server.disable("x-powered-by");
  server.use("/api", (request, response, next) => {
    response.set("Referrer-Policy", "no-referrer");
    response.set("Cache-Control", "no-store");
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && request.get("origin") !== config.origin) {
      response.status(403).json({ code: "INVALID_ORIGIN" });
      return;
    }
    next();
  });

  try {
    const app = await NestFactory.create<NestExpressApplication>(
      AppModule.register(database, config, mail),
      adapter,
      { logger: false, abortOnError: false },
    );
    const auth = app.get<ReturnType<typeof createAuth>>(AUTH);
    server.all("/api/auth/{*path}", toNodeHandler(auth));
    if (config.local && inbox) {
      server.get("/api/dev/inbox", (request, response) => {
        if (request.socket.remoteAddress !== "127.0.0.1" || request.get("sec-fetch-site") === "cross-site") {
          response.sendStatus(404);
          return;
        }
        response.json({ messages: inbox.messages });
      });
    }
    return {
      app,
      server,
      db: database.db,
      async close() {
        await app.close();
        database.close();
      },
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
