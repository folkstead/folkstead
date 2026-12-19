import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const read = (name: string) => readFileSync(fileURLToPath(new URL("../../../libs/ui/src/" + name, import.meta.url)), "utf8");
const css = read("tokens.css").replace(/\/\*[\s\S]*?\*\//g, "");

/** The colors a rule sets, for the rule whose first selectors are `start`. */
function colors(start: string) {
  const rule = css.split("}").find((block) => block.trim().startsWith(start));
  if (rule === undefined) throw new Error("No rule starts with " + start);
  return Object.fromEntries(Array.from(rule.matchAll(/--([\w-]+):\s*(#[\da-f]{6})/g), ([, name, value]) => [name ?? "", value ?? ""]));
}

function channels(hex: string | undefined) {
  const parts = /^#(..)(..)(..)$/.exec(hex ?? "")?.slice(1).map((part) => Number.parseInt(part, 16));
  if (parts?.length !== 3) throw new Error("Expected a hex color, received " + String(hex));
  return parts;
}

function luminance(color: readonly number[]) {
  const [red = 0, green = 0, blue = 0] = color.map((value) => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: readonly number[], second: readonly number[]) {
  const [one, two] = [luminance(first), luminance(second)];
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

const palettes = Array.from(css.matchAll(/^(?::root, )?\[data-theme="(\w+)"\]/gm), ([, theme]) => theme ?? "");
const modes = {
  light: { neutrals: ':root, [data-mode="light"]', palette: (theme: string) => (theme === "grove" ? ":root, " : "") + `[data-theme="${theme}"]` },
  dark: { neutrals: '[data-mode="dark"] {', palette: (theme: string) => (theme === "grove" ? '[data-mode="dark"], ' : "") + `[data-mode="dark"] [data-theme="${theme}"]` },
};

it("covers ten palettes, and a masthead that fades from the tint to the canvas", () => {
  expect(palettes).toHaveLength(10);
  expect(read("controls.css")).toContain("background: linear-gradient(180deg, var(--secondary) 0%, var(--secondary) 35%, var(--background) 100%)");
});

it.each(palettes.flatMap((theme) => [[theme, "light"], [theme, "dark"]] as const))("keeps text readable anywhere in the masthead's fade: %s, %s", (theme, mode) => {
  const { neutrals, palette } = modes[mode];
  const values = { ...colors(neutrals), ...colors(palette(theme)) };
  const [from, to] = [channels(values.secondary), channels(values.background)];
  for (let step = 0; step <= 100; step += 1) {
    const behind = from.map((value, channel) => value + ((to[channel] ?? 0) - value) * step / 100);
    for (const text of ["foreground", "muted-foreground", "primary"]) {
      expect(contrast(channels(values[text]), behind), `${text} at ${step}%`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(channels(values.ring), behind), `focus ring at ${step}%`).toBeGreaterThanOrEqual(3);
  }
});
