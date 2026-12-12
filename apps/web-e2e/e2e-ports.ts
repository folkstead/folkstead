import { once } from "node:events";
import { createServer, type Server } from "node:net";
import { z } from "zod";

const port = z.coerce.number().int().min(1).max(65_535);
const names = ["FOLKSTEAD_E2E_WEB_PORT", "FOLKSTEAD_E2E_API_PORT"] as const;
type E2ePorts = Record<(typeof names)[number], string>;

function close(server: Server) {
  return new Promise<void>((done, reject) => server.close((error) => (error ? reject(error) : done())));
}

/**
 * Keeps browser-suite ports set in the environment and picks free loopback ports for the rest,
 * so concurrent local runs do not collide. Picked ports are released just before Playwright binds them.
 */
export async function e2ePorts(env: Partial<Record<string, string>>): Promise<E2ePorts> {
  const chosen: Partial<E2ePorts> = {};
  const listeners: Server[] = [];
  try {
    for (const name of names) {
      const value = env[name];
      if (value !== undefined) {
        chosen[name] = String(port.parse(value));
        continue;
      }
      // Hold each listener until both are picked, so the two ports differ from each other and from set ones.
      const listener = createServer();
      listeners.push(listener);
      listener.listen(0, "127.0.0.1");
      await once(listener, "listening");
      const address = listener.address();
      if (!address || typeof address === "string") throw new Error("Missing e2e port listener address");
      chosen[name] = String(address.port);
    }
  } finally {
    await Promise.all(listeners.map(close));
  }
  const { FOLKSTEAD_E2E_WEB_PORT: web, FOLKSTEAD_E2E_API_PORT: api } = chosen;
  if (web === undefined || api === undefined) throw new Error("Missing e2e port");
  if (web === api) throw new Error("FOLKSTEAD_E2E_WEB_PORT and FOLKSTEAD_E2E_API_PORT must differ");
  return { FOLKSTEAD_E2E_WEB_PORT: web, FOLKSTEAD_E2E_API_PORT: api };
}
