import { resolve } from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";
import { createHash } from "node:crypto";

export function preferredDemoPorts(checkout: string) {
  const digest = createHash("sha256").update(resolve(checkout)).digest("hex");
  const web = 20_000 + (Number.parseInt(digest.slice(0, 8), 16) % 15_000) * 2;
  return { web, api: web + 1 };
}

export async function availablePort(preferred: number): Promise<number> {
  const listener = createServer();
  listener.listen(preferred, "127.0.0.1");
  try { await once(listener, "listening"); }
  catch (error) {
    if (preferred !== 0 && error && typeof error === "object" && "code" in error
      && (error.code === "EADDRINUSE" || error.code === "EACCES")) return availablePort(0);
    throw error;
  }
  const address = listener.address();
  if (!address || typeof address === "string") throw new Error("Missing demo listener");
  await new Promise<void>((done, reject) => listener.close((error) => error ? reject(error) : done()));
  return address.port;
}
