// Entry point of the Nx cache server on Cloud Run. See README.md.
import { createServer } from "node:http";
import { createCacheHandler } from "./cache-server.ts";
import { GcsStore } from "./gcs-store.ts";

const bucket = process.env["NX_CACHE_BUCKET"] ?? "";
if (!/^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error("Set NX_CACHE_BUCKET to the cache bucket name.");
const port = Number(process.env["PORT"] ?? "8080");

// Cloud Run accepts HTTP/1 request bodies up to 32 MiB.
const maxBodyBytes = 32 * 1024 * 1024;

const server = createServer(
  createCacheHandler(new GcsStore(bucket), {
    maxBodyBytes,
    // One JSON line per request, read by Cloud Logging as a structured entry.
    log: (entry) => console.log(JSON.stringify(entry)),
  }),
);
server.listen(port, () => console.log(JSON.stringify({ message: `Listening on ${port}` })));
process.on("SIGTERM", () => server.close());
