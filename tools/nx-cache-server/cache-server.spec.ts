import { once } from "node:events";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createCacheHandler, type CacheStore } from "./cache-server.ts";

class MemoryStore implements CacheStore {
  readonly entries = new Map<string, Uint8Array>();
  failWith: Error | null = null;

  read(hash: string): Promise<Uint8Array | null> {
    if (this.failWith) return Promise.reject(this.failWith);
    return Promise.resolve(this.entries.get(hash) ?? null);
  }

  create(hash: string, body: Uint8Array): Promise<"created" | "exists"> {
    if (this.failWith) return Promise.reject(this.failWith);
    if (this.entries.has(hash)) return Promise.resolve("exists");
    this.entries.set(hash, body);
    return Promise.resolve("created");
  }
}

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

async function start(store: CacheStore, maxBodyBytes = 1024): Promise<string> {
  const server = createServer(createCacheHandler(store, { maxBodyBytes, log: () => undefined }));
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Expected a TCP address.");
  return `http://127.0.0.1:${(address satisfies AddressInfo).port}`;
}

const hash = "11523928746281950373";

describe("cache server", () => {
  it("stores a new entry and serves it back", async () => {
    const store = new MemoryStore();
    const url = await start(store);

    const put = await fetch(`${url}/v1/cache/${hash}`, { method: "PUT", body: new Uint8Array([1, 2, 3]) });
    expect(put.status).toBe(200);

    const get = await fetch(`${url}/v1/cache/${hash}`);
    expect(get.status).toBe(200);
    expect(get.headers.get("content-type")).toBe("application/octet-stream");
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("returns 404 for a missing entry", async () => {
    const url = await start(new MemoryStore());
    expect((await fetch(`${url}/v1/cache/${hash}`)).status).toBe(404);
  });

  it("returns 409 on an existing hash and never overwrites it", async () => {
    const store = new MemoryStore();
    const url = await start(store);
    await fetch(`${url}/v1/cache/${hash}`, { method: "PUT", body: new Uint8Array([1]) });

    const second = await fetch(`${url}/v1/cache/${hash}`, { method: "PUT", body: new Uint8Array([9, 9]) });
    expect(second.status).toBe(409);
    expect(store.entries.get(hash)).toEqual(new Uint8Array([1]));
  });

  it("rejects a body larger than the limit without storing it", async () => {
    const store = new MemoryStore();
    const url = await start(store, 4);

    const response = await fetch(`${url}/v1/cache/${hash}`, { method: "PUT", body: new Uint8Array(5) });
    expect(response.status).toBe(413);
    expect(store.entries.size).toBe(0);
  });

  it("rejects an oversized chunked body without storing it", async () => {
    const store = new MemoryStore();
    const url = await start(store, 4);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(3));
        controller.enqueue(new Uint8Array(3));
        controller.close();
      },
    });

    const response = await fetch(`${url}/v1/cache/${hash}`, { method: "PUT", body, duplex: "half" });
    expect(response.status).toBe(413);
    expect(store.entries.size).toBe(0);
  });

  it("does not store an upload that ends before its declared length", async () => {
    const store = new MemoryStore();
    const url = new URL(await start(store));
    const client = request({ host: url.hostname, port: url.port, method: "PUT", path: `/v1/cache/${hash}`, headers: { "content-length": "10" } });
    client.on("error", () => undefined);
    client.write(new Uint8Array(4));
    await new Promise((resolve) => setTimeout(resolve, 50));
    client.destroy();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(store.entries.size).toBe(0);
  });

  it("rejects an empty upload", async () => {
    const store = new MemoryStore();
    const url = await start(store);
    const response = await fetch(`${url}/v1/cache/${hash}`, { method: "PUT", body: new Uint8Array(0) });
    expect(response.status).toBe(400);
    expect(store.entries.size).toBe(0);
  });

  it.each([
    ["/v1/cache/", 404],
    ["/v1/cache/abc%2F..%2Fsecret", 400],
    ["/v1/cache/abc.def", 400],
    [`/v1/cache/${"1".repeat(129)}`, 400],
    ["/v1/cache/123/456", 404],
    ["/v2/cache/123", 404],
    ["/", 404],
  ])("rejects the path %s with %i", async (path, status) => {
    const store = new MemoryStore();
    const url = await start(store);
    expect((await fetch(`${url}${path}`)).status).toBe(status);
    expect((await fetch(`${url}${path}`, { method: "PUT", body: new Uint8Array([1]) })).status).toBe(status);
    expect(store.entries.size).toBe(0);
  });

  it("rejects other methods", async () => {
    const url = await start(new MemoryStore());
    const response = await fetch(`${url}/v1/cache/${hash}`, { method: "DELETE" });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, PUT");
  });

  it("returns 500 without details when storage fails", async () => {
    const store = new MemoryStore();
    store.failWith = new Error("bucket unavailable");
    const url = await start(store);

    const get = await fetch(`${url}/v1/cache/${hash}`);
    expect(get.status).toBe(500);
    expect(await get.text()).not.toContain("bucket");
    expect((await fetch(`${url}/v1/cache/${hash}`, { method: "PUT", body: new Uint8Array([1]) })).status).toBe(500);
  });
});
