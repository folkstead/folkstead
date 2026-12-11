import { once } from "node:events";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { SMTPServer } from "smtp-server";
import type { AppConfig } from "../config.js";

export const MAIL = Symbol("mail");

export interface Message {
  to: string;
  subject: string;
  text: string;
}

export interface MailService {
  send(message: Message): Promise<void>;
  close(): void;
}

export function createMailService(smtpUrl: string, from: string): MailService {
  const url = new URL(smtpUrl);
  const secure = url.protocol === "smtps:";
  const transport = nodemailer.createTransport({
    host: url.hostname,
    port: url.port ? Number(url.port) : secure ? 465 : 25,
    secure,
    ...(url.username ? { auth: { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } } : {}),
    connectionTimeout: 5_000,
    greetingTimeout: 5_000,
    socketTimeout: 10_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    async send(message) {
      await transport.sendMail({ ...message, from });
    },
    close: () => transport.close(),
  };
}

/** Mail kept for the test inbox page instead of being delivered. */
export interface TestInbox {
  messages: Message[];
}

function keep(messages: Message[], message: Message) {
  messages.push(message);
  if (messages.length > 100) messages.splice(0, messages.length - 100);
}

export async function openLocalInbox() {
  const messages: Message[] = [];
  const smtp = new SMTPServer({
    disabledCommands: ["AUTH", "STARTTLS"],
    size: 128 * 1024,
    onData(stream, envelope, callback) {
      void simpleParser(stream).then((mail) => {
        if (stream.sizeExceeded) {
          callback(new Error("Message is too large"));
          return;
        }
        for (const { address } of envelope.envelope.rcptTo) {
          keep(messages, { to: address, subject: mail.subject ?? "", text: mail.text ?? "" });
        }
        callback();
      }, () => callback(new Error("Message could not be read")));
    },
  });
  smtp.listen(0, "127.0.0.1");
  await once(smtp.server, "listening");
  const address = smtp.server.address();
  if (!address || typeof address === "string") throw new Error("Missing local SMTP listener");
  return {
    url: "smtp://127.0.0.1:" + address.port,
    messages,
    close: () => new Promise<void>((resolve) => smtp.close(resolve)),
  };
}

export type LocalInbox = Awaited<ReturnType<typeof openLocalInbox>>;

/**
 * Captures the hosted demo's mail in memory without any network delivery, so
 * seeded and visitor addresses never reach a real relay.
 */
export function captureMail(): { mail: MailService; inbox: TestInbox } {
  const messages: Message[] = [];
  return {
    mail: {
      send({ to, subject, text }) {
        keep(messages, { to, subject, text });
        return Promise.resolve();
      },
      close: () => undefined,
    },
    inbox: { messages },
  };
}

/** Chooses where this process sends mail: the local test inbox, the hosted demo capture, or SMTPS. */
export async function openMail(config: Pick<AppConfig, "local" | "demo">, smtp: { url: string; from: string } | undefined) {
  if (config.local) {
    const inbox = await openLocalInbox();
    const mail = createMailService(inbox.url, "folkstead@example.test");
    return { mail, inbox, async close() { mail.close(); await inbox.close(); } };
  }
  if (config.demo) {
    const captured = captureMail();
    return { ...captured, close: () => Promise.resolve() };
  }
  if (!smtp) throw new Error("SMTP is required");
  const mail = createMailService(smtp.url, smtp.from);
  return { mail, inbox: undefined, close() { mail.close(); return Promise.resolve(); } };
}
