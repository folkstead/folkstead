// @vitest-environment-options {"url": "http://localhost"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { accountChange, accountScopedStorageKey, forgetAccount } from "./account";
import { ApiError, api, apiAction, apiUpload } from "./api";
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

describe("an upload that reports its progress", () => {
  class UploadRequest {
    upload: { onprogress?: () => void } = {};
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    onloadend?: () => void;
    status = 0;
    responseText = "";
    withCredentials = false;
    responseHeaders = "";
    readonly sent: { method?: string; url?: string; body?: unknown; headers: Record<string, string> } = { headers: {} };
    constructor() { uploads.push(this); }
    open(method: string, url: string) { Object.assign(this.sent, { method, url }); }
    setRequestHeader(name: string, value: string) { this.sent.headers[name] = value; }
    getAllResponseHeaders() { return this.responseHeaders; }
    abort() {
      this.onabort?.();
      this.onloadend?.();
    }
    send(body: unknown) { this.sent.body = body; }
    answer(status: number, body: string, headers = "") {
      Object.assign(this, { status, responseText: body, responseHeaders: headers });
      this.onload?.();
      this.onloadend?.();
    }
  }
  let uploads: UploadRequest[] = [];
  const reload = vi.spyOn(accountChange, "reload").mockImplementation(() => undefined);
  const file = new Blob(["photo"], { type: "image/jpeg" });
  const start = (signal = new AbortController().signal, onProgress = () => undefined) => {
    const answer = apiUpload("/api/photos", schema, { headers: { "Content-Type": "image/jpeg", "idempotency-key": "key" }, body: file, signal }, onProgress);
    const upload = uploads.at(-1);
    if (!upload) throw new Error("Missing upload");
    return { answer, upload };
  };

  beforeEach(() => {
    forgetAccount();
    uploads = [];
    reload.mockClear();
    vi.stubGlobal("XMLHttpRequest", UploadRequest);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("posts the file with its headers and says each time more has gone out", async () => {
    const onProgress = vi.fn();
    const { answer, upload } = start(undefined, onProgress);
    expect(upload.sent).toEqual({ method: "POST", url: "/api/photos", body: file, headers: { "content-type": "image/jpeg", "idempotency-key": "key" } });
    upload.upload.onprogress?.();
    upload.upload.onprogress?.();
    expect(onProgress).toHaveBeenCalledTimes(2);
    upload.answer(201, '{"ok":true}');
    await expect(answer).resolves.toEqual({ ok: true });
  });

  it("remembers the account it is told and claims it from then on, as every request does", async () => {
    const first = start();
    first.upload.answer(200, '{"ok":true}', `content-type: application/json\r\nx-folkstead-account: ${id}\r\n`);
    await first.answer;
    expect(start().upload.sent.headers["x-folkstead-account"]).toBe(id);
  });

  it("reloads on ACCOUNT_CHANGED and throws the server's refusal", async () => {
    const changed = start();
    changed.upload.answer(409, '{"code":"ACCOUNT_CHANGED"}');
    await expect(changed.answer).rejects.toMatchObject({ status: 409, code: "ACCOUNT_CHANGED" });
    expect(reload).toHaveBeenCalledOnce();
    const failed = start();
    failed.upload.answer(502, "");
    await expect(failed.answer).rejects.toBeInstanceOf(ApiError);
  });

  it("fails when the connection does, and when it is cancelled", async () => {
    const dropped = start();
    dropped.upload.onerror?.();
    await expect(dropped.answer).rejects.toBeInstanceOf(TypeError);
    const controller = new AbortController();
    const cancelled = start(controller.signal);
    controller.abort();
    await expect(cancelled.answer).rejects.toMatchObject({ name: "AbortError" });
    await expect(apiUpload("/api/photos", schema, { headers: {}, body: file, signal: controller.signal }, () => undefined)).rejects.toMatchObject({ name: "AbortError" });
    expect(uploads.at(-1)?.sent.body).toBeUndefined();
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
