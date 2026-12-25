import { z } from "zod";
import type { ZodType } from "zod";
import { accountSessionSchema } from "@folkstead/contracts/account";
import { accountGeneration, accountHeaders, reloadOnAccountChange, rememberAccount } from "./account";
import { isNative, urls } from "./native";

const errorPayload = z.object({
  code: z.string().optional(),
  fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
});

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    readonly fieldErrors: Record<string, string[]> = {},
  ) {
    super(status === 401
      ? "Sign in to continue."
      : status === 404
        ? "This page is unavailable."
        : "We couldn't complete your request. Please try again.");
  }
}

type Send = (path: string, init?: RequestInit) => Promise<Response>;

const send: Send = (path, init) => isNative ? fetch(urls.api(path), { ...init, credentials: "include" }) : fetch(path, init);

/** Sends `body` as `send` would, and calls `onProgress` each time more of it has gone out, which `fetch` cannot tell. */
function sendWithProgress(body: Blob, onProgress: () => void): Send {
  return (path, init) => new Promise((resolve, reject) => {
    const upload = new XMLHttpRequest();
    const signal = init?.signal;
    const cancel = () => upload.abort();
    const cancelled = () => reject(new DOMException("The upload was cancelled", "AbortError"));
    if (signal?.aborted) {
      cancelled();
      return;
    }
    upload.open(init?.method ?? "POST", isNative ? urls.api(path) : path);
    upload.withCredentials = isNative;
    new Headers(init?.headers).forEach((value, name) => upload.setRequestHeader(name, value));
    upload.upload.onprogress = onProgress;
    upload.onload = () => {
      const headers = new Headers();
      for (const line of upload.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
        const colon = line.indexOf(":");
        if (colon > 0) headers.append(line.slice(0, colon), line.slice(colon + 1).trim());
      }
      resolve(new Response(upload.responseText || null, { status: upload.status, headers }));
    };
    upload.onerror = () => reject(new TypeError("The upload failed"));
    upload.onabort = cancelled;
    upload.onloadend = () => signal?.removeEventListener("abort", cancel);
    signal?.addEventListener("abort", cancel);
    upload.send(body);
  });
}

async function request(path: string, init?: RequestInit, sendRequest: Send = send) {
  const claim = Object.entries(accountHeaders());
  const headers = new Headers(init?.headers);
  for (const [name, value] of claim) headers.set(name, value);
  const sentIn = accountGeneration();
  const response = await sendRequest(path, claim.length === 0 ? init : { ...init, headers });
  rememberAccount(response, sentIn);
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const parsed = errorPayload.safeParse(payload);
    reloadOnAccountChange(response.status, parsed.data?.code);
    throw new ApiError(response.status, parsed.data?.code, parsed.data?.fieldErrors);
  }
  return response;
}

export async function api<T>(path: string, schema: ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await request(path, init);
  const data: unknown = await response.json();
  return schema.parse(data);
}

/** Posts a file, calling `onProgress` while it still moves, so a slow upload can be told from one that hangs. */
export async function apiUpload<T>(path: string, schema: ZodType<T>, { body, ...init }: { headers: Record<string, string>; body: Blob; signal: AbortSignal }, onProgress: () => void): Promise<T> {
  const response = await request(path, { ...init, method: "POST" }, sendWithProgress(body, onProgress));
  const data: unknown = await response.json();
  return schema.parse(data);
}

/** A file the server answers with, such as the caller's own private photo. */
export async function apiBlob(path: string, init?: RequestInit) {
  return (await request(path, init)).blob();
}

export async function apiAction(path: string, init: RequestInit) {
  await request(path, init);
}

export function jsonPost(body: object): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function communityPath(id: string) {
  return "/api/communities/" + encodeURIComponent(id);
}

export const sessionSchema = accountSessionSchema;
export type AccountSession = z.infer<typeof sessionSchema>;

/** Retain the keys already used for last-community preferences and device calendar links. */
export function accountStorageKey({ id, email, useAccountIdForStorage }: AccountSession) {
  return useAccountIdForStorage || email === null ? `id:${id}` : email;
}
