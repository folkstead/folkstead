import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { expect, it } from "vitest";
import { z } from "zod";

const web = (path: string) => fileURLToPath(new URL("../" + path, import.meta.url));
const publicFile = (href: string) => web("public" + href);

const manifestSchema = z.object({
  id: z.string(),
  name: z.string(),
  short_name: z.string(),
  start_url: z.string(),
  scope: z.string(),
  display: z.string(),
  background_color: z.string(),
  theme_color: z.string(),
  icons: z.array(z.object({ src: z.string(), sizes: z.string(), type: z.string(), purpose: z.string() })),
});

const html = readFileSync(web("index.html"), "utf8");
const manifest = manifestSchema.parse(JSON.parse(readFileSync(publicFile("/manifest.webmanifest"), "utf8")));

async function sizeOf(href: string) {
  const { width, height, format } = await sharp(publicFile(href)).metadata();
  return { width, height, format };
}

it("links the install manifest and icons from the page", async () => {
  expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
  expect(html).toContain('<link rel="icon" type="image/svg+xml" href="/icons/folkstead.svg" />');
  expect(html).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/icons/folkstead-apple-touch-180.png" />');
  expect(readFileSync(publicFile("/icons/folkstead.svg"), "utf8")).toContain("<svg");
  await expect(sizeOf("/icons/folkstead-apple-touch-180.png")).resolves.toEqual({ width: 180, height: 180, format: "png" });
});

it("installs as a standalone app rather than a browser shortcut", () => {
  // Without standalone display Android Chrome adds a home-screen shortcut that opens in a browser tab.
  expect(manifest).toMatchObject({ id: "/", name: "Folkstead", short_name: "Folkstead", start_url: "/", scope: "/", display: "standalone" });
  // Android Chrome paints the installed app's system navigation bar from these manifest colors, not the page, and they cannot
  // follow the display mode. They match the dark --card of the mobile bottom nav: a dark strip under the light nav stands out
  // less than a light strip under the dark one. index.html's theme-color meta still sets the status bar.
  expect(manifest.background_color).toBe("#1e211c");
  expect(manifest.theme_color).toBe("#1e211c");
});

it("gives the demo its own install name while preserving the manifest settings", () => {
  const demo = manifestSchema.parse(JSON.parse(readFileSync(publicFile("/manifest-dev.webmanifest"), "utf8")));
  expect(demo).toEqual({ ...manifest, name: "Folkstead Dev", short_name: "Folkstead Dev" });
});

it("provides the icon sizes Android needs, including a maskable one", async () => {
  for (const icon of manifest.icons) {
    const [width, height] = icon.sizes.split("x").map(Number);
    expect(icon.type).toBe("image/png");
    await expect(sizeOf(icon.src), icon.src).resolves.toEqual({ width, height, format: "png" });
  }
  const offered = manifest.icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`);
  expect(offered).toEqual(expect.arrayContaining(["192x192 any", "512x512 any", "512x512 maskable"]));
});
