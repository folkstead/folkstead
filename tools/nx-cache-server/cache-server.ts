// Implements Nx's self-hosted remote cache API: GET and PUT /v1/cache/{hash}.
// See https://nx.dev/docs/kb/self-hosted-caching. An entry is written once and
// never replaced: a PUT for an existing hash returns 409, which Nx treats as
// "already cached". Authentication is Cloud Run's invoker check, in front of
// this handler; see tools/nx-cache-server/README.md.
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";

export interface CacheStore {
  read(hash: string): Promise<Uint8Array | null>;
  /** Creates the entry only when none exists for the hash. */
  create(hash: string, body: Uint8Array): Promise<"created" | "exists">;
}

export interface CacheHandlerOptions {
  maxBodyBytes: number;
  log: (entry: Record<string, string | number>) => void;
}

// Nx task hashes are decimal digests; accept plain alphanumerics only, so a
// hash can never name another object path.
const hashPattern = /^[A-Za-z0-9]{1,128}$/;
const pathPrefix = "/v1/cache/";

class RequestError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

function parseHash(url: unknown): string {
  if (typeof url !== "string") throw new RequestError(400);
  const path = url.split("?", 1)[0] ?? "";
  if (!path.startsWith(pathPrefix)) throw new RequestError(404);
  const hash = path.slice(pathPrefix.length);
  if (hash === "" || hash.includes("/")) throw new RequestError(404);
  if (!hashPattern.test(hash)) throw new RequestError(400);
  return hash;
}

async function readBody(request: IncomingMessage, maxBodyBytes: number): Promise<Uint8Array> {
  const declared = request.headers["content-length"];
  let expected: number | null = null;
  if (declared !== undefined) {
    if (!/^\d+$/.test(declared)) throw new RequestError(400);
    expected = Number(declared);
    if (expected > maxBodyBytes) throw new RequestError(413);
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for await (const chunk of request) {
      if (!(chunk instanceof Uint8Array)) throw new RequestError(400);
      received += chunk.byteLength;
      if (received > maxBodyBytes) throw new RequestError(413);
      chunks.push(chunk);
    }
  } catch (error) {
    // An aborted upload makes the loop throw; nothing is stored.
    throw error instanceof RequestError ? error : new RequestError(400);
  }
  if (!request.complete || (expected !== null && received !== expected)) throw new RequestError(400);
  if (received === 0) throw new RequestError(400);
  return new Uint8Array(Buffer.concat(chunks, received));
}

function send(response: ServerResponse, status: number, body?: Uint8Array, headers: Record<string, string> = {}): void {
  if (response.headersSent) return;
  response.writeHead(status, body ? { "content-type": "application/octet-stream", "content-length": String(body.byteLength), ...headers } : headers);
  response.end(body);
}

export function createCacheHandler(store: CacheStore, options: CacheHandlerOptions): RequestListener {
  return (request, response) => {
    const started = Date.now();
    let hash = "";
    let bytes = 0;
    const handle = async (): Promise<number> => {
      hash = parseHash(request.url);
      if (request.method === "GET") {
        const entry = await store.read(hash);
        if (entry === null) return 404;
        bytes = entry.byteLength;
        send(response, 200, entry);
        return 200;
      }
      if (request.method === "PUT") {
        const body = await readBody(request, options.maxBodyBytes);
        bytes = body.byteLength;
        return (await store.create(hash, body)) === "created" ? 200 : 409;
      }
      throw new RequestError(405);
    };
    handle()
      .catch((error: unknown) => {
        if (error instanceof RequestError) return error.status;
        // A storage failure; the details stay in the log.
        options.log({ severity: "ERROR", message: error instanceof Error ? error.message : String(error) });
        return 500;
      })
      .then((status) => {
        if (status !== 200 || request.method !== "GET") {
          send(response, status, undefined, status === 405 ? { allow: "GET, PUT" } : {});
        }
        options.log({ method: request.method ?? "", hash, status, bytes, ms: Date.now() - started });
        // Drain any unread upload so the connection can close cleanly.
        if (!request.complete) request.resume();
      })
      .catch(() => undefined);
  };
}
