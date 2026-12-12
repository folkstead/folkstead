// Stores each cache entry as one object in a Cloud Storage bucket, through the
// JSON API with the Cloud Run service account's token. Objects are created with
// `ifGenerationMatch=0`, so an existing entry is never replaced; the service
// account also has no delete permission, which replacing would need.
import type { CacheStore } from "./cache-server.ts";

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const metadataTokenUrl = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const requestTimeoutMs = 30_000;

function isTokenResponse(value: unknown): value is { access_token: string; expires_in: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    "access_token" in value &&
    typeof value.access_token === "string" &&
    "expires_in" in value &&
    typeof value.expires_in === "number"
  );
}

export class GcsStore implements CacheStore {
  private token: { value: string; expiresAt: number } | null = null;

  private readonly bucket: string;
  private readonly fetch: Fetch;
  private readonly now: () => number;

  constructor(bucket: string, fetch: Fetch = globalThis.fetch, now: () => number = Date.now) {
    this.bucket = bucket;
    this.fetch = fetch;
    this.now = now;
  }

  async read(hash: string): Promise<Uint8Array | null> {
    const response = await this.fetch(
      `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${encodeURIComponent(hash)}?alt=media`,
      { headers: await this.authorization(), signal: AbortSignal.timeout(requestTimeoutMs) },
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Cloud Storage read returned ${response.status}.`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async create(hash: string, body: Uint8Array): Promise<"created" | "exists"> {
    const query = new URLSearchParams({ uploadType: "media", name: hash, ifGenerationMatch: "0" });
    const response = await this.fetch(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o?${query.toString()}`, {
      method: "POST",
      headers: { ...(await this.authorization()), "content-type": "application/octet-stream" },
      body,
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (response.status === 412) return "exists";
    if (!response.ok) throw new Error(`Cloud Storage create returned ${response.status}.`);
    return "created";
  }

  private async authorization(): Promise<{ authorization: string }> {
    if (this.token === null || this.now() >= this.token.expiresAt) {
      const response = await this.fetch(metadataTokenUrl, { headers: { "metadata-flavor": "Google" }, signal: AbortSignal.timeout(requestTimeoutMs) });
      const body: unknown = response.ok ? await response.json() : null;
      if (!isTokenResponse(body)) throw new Error(`The metadata server returned no access token (${response.status}).`);
      // Refresh a minute early so a token never expires mid-request.
      this.token = { value: body.access_token, expiresAt: this.now() + (body.expires_in - 60) * 1000 };
    }
    return { authorization: `Bearer ${this.token.value}` };
  }
}
