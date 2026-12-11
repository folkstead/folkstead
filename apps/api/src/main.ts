import { lockDemo } from "./demo/storage.js";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import express from "express";
import { createApp } from "./app.module.js";
import { readConfig } from "./config.js";
import { createMailService, openLocalInbox } from "./mail/mail.service.js";

const { config, apiPort, host, mail, dataDirectory } = readConfig(process.env);
const unlockDemo = config.demo ? lockDemo(dataDirectory) : undefined;
process.once("exit", () => unlockDemo?.());
const inbox = config.local ? await openLocalInbox() : undefined;
const transport = mail ?? (inbox ? { url: inbox.url, from: "folkstead@example.test" } : undefined);
if (!transport) throw new Error("SMTP is required");
const mailService = createMailService(transport.url, transport.from);
const runtime = await createApp(config, mailService, inbox);
const webDirectory = resolve("dist/web");

if (!config.local && existsSync(resolve(webDirectory, "index.html"))) {
  const { server } = runtime;
  server.use(express.static(webDirectory));
  server.get("/{*path}", (request, response, next) => {
    if (request.path === "/api" || request.path.startsWith("/api/")) {
      next();
      return;
    }
    response.sendFile("index.html", { root: webDirectory });
  });
}

await runtime.app.listen(apiPort, host);
console.log("Folkstead API listening on port", apiPort);

async function stop() {
  await runtime.close();
  mailService.close();
  await inbox?.close();
}

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
