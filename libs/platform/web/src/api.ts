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

async function request(path: string, init?: RequestInit) {
  const claim = Object.entries(accountHeaders());
  const headers = new Headers(init?.headers);
  for (const [name, value] of claim) headers.set(name, value);
  const sentIn = accountGeneration();
  const sent = claim.length === 0 ? init : { ...init, headers };
  const response = await (isNative ? fetch(urls.api(path), { ...sent, credentials: "include" }) : fetch(path, sent));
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
