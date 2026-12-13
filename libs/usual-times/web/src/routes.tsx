import { createRoute, useRouter } from "@tanstack/react-router";
import { selfUsualTimesSchema } from "#usual-times/contracts";
import { api } from "#platform/web";
import type { OwnRouter, SecureParent } from "#platform/web";
import { UsualTimesPage } from "./usual-times-page";

/** The account's Usual Times page, under the app's signed-in route. */
export function usualTimesRoutes(secure: SecureParent) {
  const usualTimes = createRoute({
    getParentRoute: () => secure,
    path: "/account/usual-times",
    loader: ({ abortController }) => api("/api/account/usual-times", selfUsualTimesSchema, { signal: abortController.signal, cache: "no-store" }),
    component: function UsualTimes() {
      const router = useRouter();
      return <UsualTimesPage initial={usualTimes.useLoaderData<OwnRouter<typeof usualTimes>>()} onSignedOut={() => router.invalidate()} />;
    },
  });

  return [usualTimes] as const;
}
