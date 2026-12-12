import { describe, expect, it } from "vitest";
import { GcsStore, type Fetch } from "./gcs-store.ts";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Uint8Array | null;
}

function fakeFetch(respond: (call: Call) => Response): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: Fetch = async (input, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const body = init?.body instanceof Uint8Array ? init.body : null;
    const call = { url: String(input), method: init?.method ?? "GET", headers, body };
    calls.push(call);
    return Promise.resolve(respond(call));
  };
  return { fetch, calls };
}

const metadataToken = (call: Call): Response | null =>
  call.url.startsWith("http://metadata.google.internal/")
    ? Response.json({ access_token: "token-1", expires_in: 3599, token_type: "Bearer" })
    : null;

describe("GCS store", () => {
  it("reads an object with the metadata server's token", async () => {
    const { fetch, calls } = fakeFetch((call) => metadataToken(call) ?? new Response(new Uint8Array([7, 8])));
    const store = new GcsStore("folkstead-nx-cache", fetch);

    expect(await store.read("123")).toEqual(new Uint8Array([7, 8]));
    expect(calls[0]?.headers["metadata-flavor"]).toBe("Google");
    expect(calls[1]?.url).toBe("https://storage.googleapis.com/storage/v1/b/folkstead-nx-cache/o/123?alt=media");
    expect(calls[1]?.headers["authorization"]).toBe("Bearer token-1");
  });

  it("reuses the token until it is close to expiring", async () => {
    let now = 0;
    const { fetch, calls } = fakeFetch((call) => metadataToken(call) ?? new Response(new Uint8Array([1])));
    const store = new GcsStore("b", fetch, () => now);

    await store.read("1");
    await store.read("2");
    now = 3_600_000;
    await store.read("3");

    expect(calls.filter((call) => call.url.startsWith("http://metadata")).length).toBe(2);
  });

  it("returns null for a missing object", async () => {
    const { fetch } = fakeFetch((call) => metadataToken(call) ?? new Response("Not Found", { status: 404 }));
    expect(await new GcsStore("b", fetch).read("123")).toBeNull();
  });

  it("creates an object only if none exists", async () => {
    const { fetch, calls } = fakeFetch((call) => metadataToken(call) ?? Response.json({ name: "123" }));
    const result = await new GcsStore("b", fetch).create("123", new Uint8Array([1, 2]));

    expect(result).toBe("created");
    const upload = calls[1];
    expect(upload?.method).toBe("POST");
    expect(upload?.url).toBe("https://storage.googleapis.com/upload/storage/v1/b/b/o?uploadType=media&name=123&ifGenerationMatch=0");
    expect(upload?.headers["content-type"]).toBe("application/octet-stream");
    expect(upload?.body).toEqual(new Uint8Array([1, 2]));
  });

  it("reports an existing object when the precondition fails", async () => {
    const { fetch } = fakeFetch((call) => metadataToken(call) ?? new Response("Precondition Failed", { status: 412 }));
    expect(await new GcsStore("b", fetch).create("123", new Uint8Array([1]))).toBe("exists");
  });

  it("fails on any other storage response", async () => {
    const { fetch } = fakeFetch((call) => metadataToken(call) ?? new Response("Forbidden", { status: 403 }));
    const store = new GcsStore("b", fetch);
    await expect(store.read("123")).rejects.toThrow("403");
    await expect(store.create("123", new Uint8Array([1]))).rejects.toThrow("403");
  });

  it("fails on a malformed token response", async () => {
    const { fetch } = fakeFetch(() => Response.json({ token: 1 }));
    await expect(new GcsStore("b", fetch).read("123")).rejects.toThrow("token");
  });
});
