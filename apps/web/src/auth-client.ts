import { createAuthClient } from "better-auth/client";
import { isNative, urls } from "./native";

// The native app calls the backend across origins and sends the session cookie with credentials.
export const auth = createAuthClient(isNative ? { baseURL: urls.apiOrigin, fetchOptions: { credentials: "include" } } : {});
