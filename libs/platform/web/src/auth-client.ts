import { createAuthClient } from "better-auth/client";
import { z } from "zod";
import { accountHeaders, reloadOnAccountChange } from "./account";
import { isNative, urls } from "./native";

const errorCode = z.object({ code: z.string() });

// Sign-out and settings calls name the account the tab was opened for, so a stale tab reloads instead of acting as someone else.
export const authFetchOptions = {
  ...(isNative ? { credentials: "include" as const } : {}),
  onRequest(context: { headers: Headers }) {
    for (const [name, value] of Object.entries(accountHeaders())) context.headers.set(name, value);
  },
  async onResponse(context: { response: Response }) {
    if (context.response.status !== 409 && context.response.status !== 403) return;
    const payload = errorCode.safeParse(await context.response.clone().json().catch(() => null));
    reloadOnAccountChange(context.response.status, payload.data?.code);
  },
};

// The native app calls the backend across origins and sends the session cookie with credentials.
export const auth = createAuthClient({ ...(isNative ? { baseURL: urls.apiOrigin } : {}), fetchOptions: authFetchOptions });

export function browserPasskeys() {
  return !isNative && window.isSecureContext && typeof window.PublicKeyCredential !== "undefined"
    && location.hostname !== "127.0.0.1" && location.hostname !== "[::1]" && !location.hostname.endsWith(".ts.net");
}
