import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { expect } from "vitest";
import { createApp } from "../app.module.js";
import type { PlatformAuth } from "../auth/auth.js";
import { InvitationEnrollment } from "../auth/invitation-enrollment.js";
import { InvitationsService } from "#invitations/api";
import { AREA_SOURCES, CommunitiesService } from "#communities/api";
import type { AreaSource } from "#communities/api";
import { AttendanceNotices, MeetupsService } from "#meetups/api";
import { AccountPhotoService } from "#members/api";
import { AUTH, MemberLifecycle, ScheduledPosts } from "#platform/api";
import { CelebrationPosts } from "#profile-dates/api";
import { user } from "#platform/api/schema";
import { createMailService, openLocalInbox } from "../mail/mail.service.js";
import type { PushProvider } from "../notifications/push-provider.js";
import { PushQueue } from "../notifications/push-queue.js";

interface RequestOptions {
  method?: string;
  cookie?: string;
  json?: object;
  body?: BodyInit;
  headers?: HeadersInit;
  signal?: AbortSignal;
  redirect?: RequestInit["redirect"];
}

export async function openTestApp(options: { demo?: boolean; local?: boolean; push?: PushProvider; nativeOrigins?: readonly string[]; staffEmails?: readonly string[]; attendanceNoticeDelayMs?: number } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-api-"));
  const origin = "http://127.0.0.1:5173";
  const inbox = await openLocalInbox();
  const transport = createMailService(inbox.url, "folkstead@example.test");
  let mailUnavailable = false;
  const secret = randomBytes(32).toString("hex");
  const start = () => createApp(
    { origin, databasePath: join(directory, "test.sqlite"), secret, local: options.local ?? true, nativeOrigins: options.nativeOrigins ?? [], staffEmails: options.staffEmails ?? [], ...(options.attendanceNoticeDelayMs === undefined ? {} : { attendanceNoticeDelayMs: options.attendanceNoticeDelayMs }), ...(options.demo ? { demo: { cookiePrefix: "folkstead-demo-test" } } : {}), ...(options.push ? { webPush: "synthetic" } : {}) },
    {
      async send(message) {
        if (mailUnavailable) throw new Error("Local test transport unavailable");
        await transport.send(message);
      },
      close: () => transport.close(),
    },
    inbox,
    options.push,
  );
  let runtime = await start();
  await runtime.app.listen(0, "127.0.0.1");
  let url = await runtime.app.getUrl();

  function request(path: string, options: RequestOptions = {}) {
    const headers = new Headers(options.headers);
    if (!headers.has("origin")) headers.set("origin", origin);
    if (options.cookie) headers.set("cookie", options.cookie);
    if (options.json) headers.set("content-type", "application/json");
    const init: RequestInit = { method: options.method ?? (options.json || options.body ? "POST" : "GET"), headers };
    if (options.signal) init.signal = options.signal;
    if (options.redirect) init.redirect = options.redirect;
    if (options.json) init.body = JSON.stringify(options.json);
    else if (options.body) init.body = options.body;
    return fetch(url + path, init);
  }

  async function signIn(email: string) {
    const response = await request("/api/auth/sign-in/email", { json: { email, password: "long-test-password" } });
    expect(response.status).toBe(200);
    const cookie = response.headers.getSetCookie().find((value) => value.startsWith((options.demo ? "folkstead-demo-test" : "better-auth") + ".session_token="));
    if (!cookie) throw new Error("Expected a session cookie");
    return cookie.split(";", 1).join("");
  }

  async function register(email: string, verified = true) {
    const response = await request("/api/auth/sign-up/email", {
      json: { email, password: "long-test-password", name: "Platform identity", ageConfirmed: true },
    });
    expect(response.status).toBe(200);
    if (!verified) return;
    runtime.db.update(user).set({ emailVerified: true }).where(eq(user.email, email)).run();
  }

  return {
    get db() { return runtime.db; },
    request,
    signIn,
    register,
    inbox,
    directory,
    auth() { return runtime.app.get<symbol, PlatformAuth>(AUTH, { strict: false }); },
    invitationEnrollment() { return runtime.app.get(InvitationEnrollment, { strict: false }); },
    invitations() { return runtime.app.get(InvitationsService, { strict: false }); },
    communities() { return runtime.app.get(CommunitiesService, { strict: false }); },
    meetups() { return runtime.app.get(MeetupsService, { strict: false }); },
    // Publishes the attendance notices due at `now` without waiting for the timer.
    attendanceNotices() { return runtime.app.get(AttendanceNotices, { strict: false }); },
    publishDueAttendance(now?: Date) { return runtime.app.get(AttendanceNotices, { strict: false }).publishDue(now); },
    deliverPush(now?: Date) { return runtime.app.get(PushQueue, { strict: false }).drain(now); },
    // Every area source core reads Home and unread totals through.
    areaSources() { return runtime.app.get<symbol, readonly AreaSource[]>(AREA_SOURCES, { strict: false }); },
    // What features do when a member leaves, is suspended, or deletes their account; the callers of those flows do not exist yet.
    memberLifecycle() { return runtime.app.get(MemberLifecycle, { strict: false }); },
    accountPhotos() { return runtime.app.get(AccountPhotoService, { strict: false }); },
    scheduledPosts() { return runtime.app.get(ScheduledPosts, { strict: false }); },
    // The celebration source, for reading its next due time at a chosen `now`.
    celebrationPosts() { return runtime.app.get(CelebrationPosts, { strict: false }); },
    // Publishes every scheduled post kind that is due at `now`.
    publishDueScheduledPosts(now?: Date) { return runtime.app.get(ScheduledPosts, { strict: false }).publishDue(now); },
    setMailUnavailable(value: boolean) { mailUnavailable = value; },
    // Stops the API and starts it again on the same database, as a restart or restore would.
    async restart() {
      await runtime.close();
      runtime = await start();
      await runtime.app.listen(0, "127.0.0.1");
      url = await runtime.app.getUrl();
    },
    async close() {
      await runtime.close();
      transport.close();
      await inbox.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof openTestApp>>;
