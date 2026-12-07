import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Field } from "../../../libs/ui/src/controls";

it("associates labels, hints and validation with their own native field", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<>
      <p id="account-help">Use your Folkstead account.</p>
      <Field label="Email address" hint="Use an email you can open." error="Enter an email address."
        controlProps={{ id: "email", name: "email", type: "email", "aria-describedby": "account-help" }} />
      <Field as="textarea" label="Community guidelines" hint="Members read these before joining."
        controlProps={{ name: "guidelines", maxLength: 1_000 }} />
    </>));
    const input = container.querySelector("input");
    const textarea = container.querySelector("textarea");

    expect(input?.id).toBe("email");
    expect(input?.labels?.[0]?.textContent).toBe("Email address");
    expect(input?.getAttribute("aria-invalid")).toBe("true");
    const descriptions = input?.getAttribute("aria-describedby")?.split(" ")
      .map((id) => document.getElementById(id)?.textContent);
    expect(descriptions).toEqual(["Use your Folkstead account.", "Use an email you can open.", "Enter an email address."]);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Enter an email address.");

    expect(textarea?.id).toBeTruthy();
    expect(textarea?.id).not.toBe(input?.id);
    expect(textarea?.labels?.[0]?.textContent).toBe("Community guidelines");
    expect(textarea?.maxLength).toBe(1_000);
    expect(textarea?.getAttribute("aria-invalid")).toBeNull();
    expect(document.getElementById(textarea?.getAttribute("aria-describedby") ?? "")?.textContent)
      .toBe("Members read these before joining.");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
