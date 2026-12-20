import { lockDemo } from "./demo/storage.js";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import express from "express";
import { createApp } from "./app.module.js";
import { readConfig } from "./config.js";
import { openMail } from "./mail/mail.service.js";

const { config, apiPort, host, mail, dataDirectory } = readConfig(process.env);
const unlockDemo = config.demo ? lockDemo(dataDirectory) : undefined;
process.once("exit", () => unlockDemo?.());
const delivery = await openMail(config, mail);
const runtime = await createApp(config, delivery.mail, delivery.inbox);
const webDirectory = resolve("dist/web");

if (!config.local && existsSync(resolve(webDirectory, "index.html"))) {
  const { server } = runtime;
  if (config.demo) {
    server.get("/manifest.webmanifest", (_request, response) => {
      response.sendFile("manifest-dev.webmanifest", { root: webDirectory });
    });
  }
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
  await delivery.close();
}

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
