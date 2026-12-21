import { selfUsualTimesSchema } from "#usual-times/contracts";
import { api } from "#platform/web";

/*
 * The account's Usual Times page and what its route loads, downloaded when a member first opens it. The route in
 * `routes.tsx` stays in the app's first download and reaches these only through `usualTimesPages`.
 */

export { UsualTimesEditor, UsualTimesPage } from "./usual-times-page";

export function loadUsualTimes(signal: AbortSignal) {
  return api("/api/account/usual-times", selfUsualTimesSchema, { signal, cache: "no-store" });
}
