import { createRoute, useRouter } from "@tanstack/react-router";
import { onDemand } from "#platform/web";
import type { OwnRouter, SecureParent } from "#platform/web";

/** The Usual Times page, downloaded when a member first opens it. */
export const usualTimesPages = onDemand(() => import("./usual-times-pages"));

/** The account's Usual Times page, under the app's signed-in route. */
export function usualTimesRoutes(secure: SecureParent) {
  const usualTimes = createRoute({
    getParentRoute: () => secure,
    path: "/account/usual-times",
    loader: async ({ abortController }) => (await usualTimesPages.load()).loadUsualTimes(abortController.signal),
    component: function UsualTimes() {
      const { UsualTimesPage } = usualTimesPages.loaded();
      const router = useRouter();
      return <UsualTimesPage initial={usualTimes.useLoaderData<OwnRouter<typeof usualTimes>>()} onSignedOut={() => router.invalidate()} />;
    },
  });

  return [usualTimes] as const;
}
