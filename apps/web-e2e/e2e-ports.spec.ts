import { once } from "node:events";
import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { e2ePorts } from "./e2e-ports.ts";

async function canListen(port: number) {
  const server = createServer();
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  await new Promise<void>((done, reject) => server.close((error) => (error ? reject(error) : done())));
}

describe("e2ePorts", () => {
  it("keeps ports set in the environment", async () => {
    await expect(e2ePorts({ FOLKSTEAD_E2E_WEB_PORT: "5273", FOLKSTEAD_E2E_API_PORT: "3273" })).resolves.toEqual({
      FOLKSTEAD_E2E_WEB_PORT: "5273",
      FOLKSTEAD_E2E_API_PORT: "3273",
    });
  });

  it("picks two different free loopback ports when none are set", async () => {
    const ports = await e2ePorts({});
    const web = Number(ports.FOLKSTEAD_E2E_WEB_PORT);
    const api = Number(ports.FOLKSTEAD_E2E_API_PORT);
    expect(web).toBeGreaterThan(0);
    expect(api).toBeGreaterThan(0);
    expect(web).not.toBe(api);
    await canListen(web);
    await canListen(api);
  });

  it("picks only the port that is not set", async () => {
    const ports = await e2ePorts({ FOLKSTEAD_E2E_API_PORT: "3273" });
    expect(ports.FOLKSTEAD_E2E_API_PORT).toBe("3273");
    expect(Number(ports.FOLKSTEAD_E2E_WEB_PORT)).toBeGreaterThan(0);
    expect(ports.FOLKSTEAD_E2E_WEB_PORT).not.toBe("3273");
  });

  it("rejects an invalid port", async () => {
    await expect(e2ePorts({ FOLKSTEAD_E2E_WEB_PORT: "web" })).rejects.toThrow();
    await expect(e2ePorts({ FOLKSTEAD_E2E_API_PORT: "70000" })).rejects.toThrow();
  });
});
