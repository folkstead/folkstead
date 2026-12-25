import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useCommunityActivity } from "./routes/community-activity";

const container = document.createElement("div");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Reporter({ timeZone }: { timeZone: string }) {
  useCommunityActivity("635e6d96-edfa-417a-976d-5e7df718e19f", timeZone, "claim");
  return null;
}

it.each(["America/New_York", "America/Coyhaique"])("reports activity for a community in %s when the browser lacks Coyhaique", async (timeZone) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const Native = Intl.DateTimeFormat;
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function format(locale, options) {
    if (options?.timeZone === "America/Coyhaique") throw new RangeError("Invalid time zone");
    return new Native(locale, options);
  });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const fetched = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));
  vi.stubGlobal("fetch", fetched);
  const root = createRoot(container);
  await act(async () => { root.render(<Reporter timeZone={timeZone} />); await Promise.resolve(); });
  expect(fetched).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
