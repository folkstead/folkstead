import { useEffect, useState } from "react";
import { isNative, urls } from "#platform/web";

/**
 * Asks the API once whether it serves the demo. Development builds decide at
 * build time; production builds include the demo pages and show them only when
 * the operator has enabled the hosted demo, whose API mounts /api/dev/demo.
 */
export function demoProbe(request: () => Promise<Response>) {
  let known: boolean | undefined;
  return async () => {
    if (known !== undefined) return known;
    try {
      const response = await request();
      // Remember definite answers; retry after outages and server errors.
      if (response.ok || response.status === 404) known = response.ok;
      return response.ok;
    } catch {
      return false;
    }
  };
}

export const hostedDemo = demoProbe(() => isNative ? fetch(urls.api("/api/dev/demo"), { credentials: "include" }) : fetch("/api/dev/demo"));

/** Production builds deployed as the public demo. */
export const hostedBuild = !import.meta.env.DEV;

export function useHostedDemo() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!hostedBuild) return;
    let active = true;
    void hostedDemo().then((value) => { if (active) setEnabled(value); });
    return () => { active = false; };
  }, []);
  return enabled;
}
