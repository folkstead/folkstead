// @vitest-environment-options {"url": "http://localhost"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { accountChange, accountScopedStorageKey, forgetAccount } from "./account";
import { ApiError, api, apiAction } from "./api";
import { openEventStream } from "./native";

const schema = z.object({ ok: z.boolean() });
const id = "7b0c1c5e-0f3b-4c35-9a51-1f1f6f1f9a11";

function headerSent(call: unknown[] | undefined) {
  const init = call?.[1];
  return init instanceof Object && "headers" in init && init.headers instanceof Headers ? init.headers.get("x-folkstead-account") : null;
}

describe("account claim", () => {
  const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
  const reload = vi.spyOn(accountChange, "reload").mockImplementation(() => undefined);
  beforeEach(() => {
    forgetAccount();
    fetchMock.mockReset();
    reload.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("sends nothing before a response names the account, then sends it on every request", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }, { headers: { "x-folkstead-account": id } }));
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
    await api("/api/one", schema);
    await api("/api/two", schema);
    await apiAction("/api/three", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    expect(headerSent(fetchMock.mock.calls[0])).toBeNull();
    expect(headerSent(fetchMock.mock.calls[1])).toBe(id);
    expect(headerSent(fetchMock.mock.calls[2])).toBe(id);
    const third = fetchMock.mock.calls[2]?.[1];
    expect(new Headers(third?.headers).get("content-type")).toBe("application/json");
  });

  it("keeps the first account it was told", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }, { headers: { "x-folkstead-account": id } }));
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ ok: true }, { headers: { "x-folkstead-account": "someone-else" } })));
    await api("/api/one", schema);
    await api("/api/two", schema);
    await api("/api/three", schema);
    expect(headerSent(fetchMock.mock.calls[2])).toBe(id);
  });

  it("reloads on ACCOUNT_CHANGED and still throws", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }, { headers: { "x-folkstead-account": id } }));
    fetchMock.mockResolvedValueOnce(Response.json({ code: "ACCOUNT_CHANGED" }, { status: 409 }));
    await api("/api/one", schema);
    const error: unknown = await api("/api/two", schema).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "ACCOUNT_CHANGED" });
    expect(reload).toHaveBeenCalledOnce();
  });

  it("does not reload on other conflicts", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ code: "STALE_SETTINGS" }, { status: 409 }));
    await expect(api("/api/one", schema)).rejects.toBeInstanceOf(ApiError);
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not forget the account on a 401", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }, { headers: { "x-folkstead-account": id } }));
    fetchMock.mockResolvedValueOnce(Response.json({ code: "SIGN_IN_REQUIRED" }, { status: 401 }));
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
    await api("/api/one", schema);
    await expect(api("/api/two", schema)).rejects.toMatchObject({ status: 401 });
    await api("/api/three", schema);
    expect(headerSent(fetchMock.mock.calls[2])).toBe(id);
  });

  it("forgets the account when asked", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }, { headers: { "x-folkstead-account": id } }));
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ ok: true })));
    await api("/api/one", schema);
    forgetAccount();
    await api("/api/two", schema);
    expect(headerSent(fetchMock.mock.calls[1])).toBeNull();
  });

  it("adds the account to event stream URLs and keeps an existing query", async () => {
    const created: string[] = [];
    vi.stubGlobal("EventSource", class { constructor(url: string) { created.push(url); } });
    openEventStream("/api/x/events");
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true }, { headers: { "x-folkstead-account": id } }));
    await api("/api/one", schema);
    openEventStream("/api/x/events");
    openEventStream("/api/x/events?after=3");
    expect(created).toEqual(["/api/x/events", `/api/x/events?account=${id}`, `/api/x/events?after=3&account=${id}`]);
  });
});

describe("account-scoped tab storage", () => {
  const fetchMock = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();
  const answer = (account: string) => Response.json({ ok: true }, { headers: { "x-folkstead-account": account } });
  const own = accountScopedStorageKey(id, "kept");
  const other = accountScopedStorageKey("someone-else", "gone");
  const legacy = 'folkstead:account:setup-invitation:["a","b"]';

  beforeEach(() => {
    forgetAccount();
    sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("keeps the answering account's keys and removes another account's and legacy ones", async () => {
    for (const key of [own, other, legacy, "unrelated"]) sessionStorage.setItem(key, "x");
    fetchMock.mockResolvedValueOnce(answer(id));
    await api("/api/one", schema);
    expect(Object.keys(sessionStorage).sort()).toEqual([own, "unrelated"].sort());
  });

  it("ignores a response sent before the tab forgot its account", async () => {
    let arrive: (response: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve; }));
    fetchMock.mockImplementation(() => Promise.resolve(answer("someone-else")));
    const late = api("/api/late", schema);
    forgetAccount();
    // It neither pins the earlier account nor touches what the next one stores.
    sessionStorage.setItem(other, "x");
    arrive(answer(id));
    await late;
    expect(sessionStorage.getItem(other)).toBe("x");
    await api("/api/next", schema);
    await api("/api/after", schema);
    expect(headerSent(fetchMock.mock.calls[1])).toBeNull();
    expect(headerSent(fetchMock.mock.calls[2])).toBe("someone-else");
    expect(sessionStorage.getItem(other)).toBe("x");
  });

  it("removes every account's keys when answers disagree", async () => {
    fetchMock.mockResolvedValueOnce(answer(id));
    fetchMock.mockResolvedValueOnce(answer("someone-else"));
    await api("/api/one", schema);
    for (const key of [own, other, "unrelated"]) sessionStorage.setItem(key, "x");
    await api("/api/two", schema);
    expect(Object.keys(sessionStorage)).toEqual(["unrelated"]);
  });
});
