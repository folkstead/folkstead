import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";
import { authFetchOptions } from "#platform/web";

export const passkeyAuth = createAuthClient({ fetchOptions: authFetchOptions, plugins: [passkeyClient()] });
