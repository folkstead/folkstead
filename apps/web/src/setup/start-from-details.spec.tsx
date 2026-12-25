import { expect, it, vi } from "vitest";
import { button, container, first, home, interact, mockApi, visit } from "../journey-harness";

const defaultsPath = "/api/communities/" + first.id + "/profile-defaults";
const fieldId = "7a1d0f6e-52b4-4a8a-9d35-21f1c2a7b901";
const defaults = {
  revision: 1, photoVersion: null, filled: [],
  fields: [{ id: fieldId, key: "about-me", name: "About Me", helpText: "" }],
};
const details = {
  revision: 1,
  details: { displayName: null, aboutMe: { value: "I grow herbs.", preference: "private" }, interests: null, town: null, website: null, birthday: null },
};
const photo = { revision: 1, photoVersion: "0123456789abcdef", preference: "community" };

/** Opens the review as admission does. `lost` and `refused` pick the requests that get no answer or a server answer. */
async function review({ fields = true } = {}) {
  const lost = new Set<string>();
  const refused = new Set<string>();
  const fetcher = mockApi((path) => {
    if (path === "/api/communities/" + first.slug) return Response.json(first);
    if (path.startsWith("/api/account/photo/image")) return new Response(new Blob(["x"], { type: "image/webp" }));
    if (path === defaultsPath) return Response.json(defaults);
    return Response.json(home());
  });
  const base = fetcher.getMockImplementation();
  fetcher.mockImplementation((path, options) => {
    const request = (options?.method ?? "GET") + " " + (path.includes("/members/me/photo") ? "photo" : path);
    if (lost.has(request)) return Promise.reject(new TypeError("Failed to fetch"));
    if (refused.has(request)) return Promise.resolve(Response.json({ code: "INTERNAL" }, { status: 500 }));
    // The harness answers these two itself, as for a member with nothing saved.
    if (path === "/api/account/details") {
      return Promise.resolve(Response.json(fields ? details : { ...details, details: { ...details.details, aboutMe: null } }));
    }
    if (path === "/api/account/photo") return Promise.resolve(Response.json(photo));
    return base ? base(path, options) : Promise.reject(new Error("Expected the harness API"));
  });
  const app = await visit("/c/" + first.slug + "/home");
  await interact(() => void app.navigate({ to: "/c/$slug/start", params: { slug: first.slug }, state: { detailsReview: "offer" } }));
  await vi.waitFor(() => expect(container.textContent).toContain("Copy selected details"));
  return { lost, refused };
}

const attempt = (name: string) => interact(() => button(name)?.click());
const alert = () => container.querySelector("[role=alert]")?.textContent;
const unconfirmed = "We couldn’t confirm the copy.";

it.each([
  ["with copied fields", true, "Your details were copied. We couldn’t confirm your photo."],
  ["with no fields to copy", false, unconfirmed],
])("claims nothing about a lost photo upload %s, or about the recheck that then fails", async (_, fields, message) => {
  const { lost, refused } = await review({ fields });
  lost.add("PUT photo");
  await attempt("Copy selected details");
  await vi.waitFor(() => expect(alert()).toContain(message));
  expect(alert()).not.toContain("wasn’t");
  expect(alert()).not.toContain("nothing else was shared");

  refused.add("GET " + defaultsPath);
  await attempt("Try again");
  await vi.waitFor(() => expect(alert()).toContain("We couldn’t confirm"));
  expect(alert()).not.toContain("wasn’t");
  expect(alert()).not.toContain("nothing else was shared");
});

it("keeps an unconfirmed copy unconfirmed when the recheck is refused", async () => {
  const { lost, refused } = await review();
  lost.add("POST " + defaultsPath);
  await attempt("Copy selected details");
  await vi.waitFor(() => expect(alert()).toContain(unconfirmed));

  refused.add("GET " + defaultsPath);
  await attempt("Try again");
  await vi.waitFor(() => expect(alert()).toContain(unconfirmed));
  expect(alert()).not.toContain("nothing else was shared");
});

it("says the photo wasn’t copied when the server answers that it failed", async () => {
  const { refused } = await review();
  refused.add("PUT photo");
  await attempt("Copy selected details");
  await vi.waitFor(() => expect(alert()).toContain("Your details were copied, but your photo wasn’t."));
});
