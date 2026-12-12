import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  normalizeProfileLink, normalizeProfileText, profileDateSettingsSchema, profileLinkDomain, profileLinkSchema,
  profileTextLimits, profileTextValueSchema,
} from "../../../../libs/contracts/src/profile-dates.js";

describe("text normalization", () => {
  it("trims and normalizes line endings", () => {
    expect(normalizeProfileText("multiline", "  one\r\ntwo\rthree\n  ")).toBe("one\ntwo\nthree");
    expect(normalizeProfileText("multiline", "a\n\n\nb")).toBe("a\n\n\nb");
  });

  it("turns every line break in a short value into one space", () => {
    expect(normalizeProfileText("short", "one \r\n  two\n\n\nthree\rfour")).toBe("one two three four");
    expect(normalizeProfileText("short", "\n  hello \n")).toBe("hello");
  });

  it("collapses a long run of whitespace in linear time", () => {
    const run = " ".repeat(50_000);
    const started = performance.now();
    expect(normalizeProfileText("short", "a" + run + "b\nc")).toBe("a" + run + "b c");
    expect(normalizeProfileText("short", "a" + run + "\n" + run + "b")).toBe("a b");
    expect(normalizeProfileText("short", "a\n\n \n b")).toBe("a b");
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("counts characters after normalization against each limit", () => {
    expect(profileTextLimits).toEqual({ short: 100, multiline: 1000 });
    for (const format of ["short", "multiline"] as const) {
      const limit = profileTextLimits[format];
      const schema = profileTextValueSchema(format);
      expect(schema.safeParse("x".repeat(limit)).success).toBe(true);
      expect(schema.safeParse("  " + "x".repeat(limit) + "  ").success).toBe(true);
      const over = schema.safeParse("x".repeat(limit + 1));
      expect(over.success).toBe(false);
      expect(over.error?.issues[0]?.message).toBe("Use " + limit + " characters or fewer.");
    }
    expect(profileTextValueSchema("multiline").parse("a\r\nb")).toBe("a\nb");
    expect(profileTextValueSchema("short").parse("a\r\nb")).toBe("a b");
  });

  it("counts UTF-16 units, as the browser's maxLength does", () => {
    const schema = profileTextValueSchema("short");
    expect(schema.safeParse("x".repeat(98) + "😀").success).toBe(true);
    expect(schema.safeParse("x".repeat(99) + "😀").success).toBe(false);
  });

  it("rejects empty or blank text", () => {
    for (const format of ["short", "multiline"] as const) {
      for (const blank of ["", "   ", "\n \r\n"]) {
        const result = profileTextValueSchema(format).safeParse(blank);
        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.message).toBe("Enter some text.");
      }
    }
  });
});

describe("link normalization", () => {
  it.each([
    ["example.com", "https://example.com/"],
    ["  Example.com  ", "https://example.com/"],
    ["www.example.com/path", "https://www.example.com/path"],
    ["example.com/a b", "https://example.com/a%20b"],
    ["https://x.y/p?q#h", "https://x.y/p?q#h"],
    ["HTTPS://X.Y/P", "https://x.y/P"],
    ["example.com:8080/x", "https://example.com:8080/x"],
    ["//example.com", "https://example.com/"],
    ["Example.com/x", "https://example.com/x"],
    ["https://1.2.3.4.example.com/", "https://1.2.3.4.example.com/"],
    ["sub.example.co.uk/a/b?c=d", "https://sub.example.co.uk/a/b?c=d"],
  ])("accepts %s as %s", (raw, href) => {
    expect(normalizeProfileLink(raw)).toBe(href);
    expect(profileLinkSchema.parse(raw)).toBe(href);
    expect(profileLinkSchema.parse(href)).toBe(href);
  });

  it.each([
    ["http://x.y"], ["javascript:alert(1)"], ["mailto:a@b.c"], ["ftp://x.y"], ["data:text/html,hi"], ["https:example.com"],
    ["localhost"], ["https://localhost/x"], ["https://user:pw@x.y"], ["https://user@x.y"], ["https://x.y."], ["https://.x.y"],
    ["https://exa mple.com"], [""], ["   "], ["user@example.com"], ["https://1.2.3.4"], ["1.2"], ["0x7f.1"], ["example.com:abc/x"],
    ["JAVASCRIPT:alert(1)"], ["javascript://x.y/%0aalert(1)"], ["https:/example.com"],
  ])("rejects %j", (raw) => {
    expect(normalizeProfileLink(raw)).toBeUndefined();
    expect(profileLinkSchema.safeParse(raw).success).toBe(false);
  });

  it("explains why a link was rejected", () => {
    const message = (raw: string) => profileLinkSchema.safeParse(raw).error?.issues[0]?.message;
    expect(message("  ")).toBe("Enter a link.");
    expect(message("http://x.y")).toBe("Use a link that starts with https://.");
    expect(message("javascript:alert(1)")).toBe("Use a link that starts with https://.");
    expect(message("mailto:a@b.c")).toBe("Use a link that starts with https://.");
    expect(message("localhost")).toBe("Enter a valid link.");
    expect(message("https://1.2.3.4")).toBe("Enter a valid link.");
    expect(message("https://user:pw@x.y")).toBe("Enter a valid link without a username or password.");
  });

  it("limits the normalized link to 2000 characters", () => {
    const base = "https://example.com/";
    expect(normalizeProfileLink(base + "a".repeat(2000 - base.length))).toHaveLength(2000);
    const over = profileLinkSchema.safeParse(base + "a".repeat(2001 - base.length));
    expect(over.success).toBe(false);
    expect(over.error?.issues[0]?.message).toBe("Use 2000 characters or fewer.");
  });

  it("shows the host without a leading www", () => {
    expect(profileLinkDomain("https://www.example.com/a?b")).toBe("example.com");
    expect(profileLinkDomain("https://wwwexample.com/")).toBe("wwwexample.com");
    expect(profileLinkDomain("https://sub.www.example.com/")).toBe("sub.www.example.com");
    expect(profileLinkDomain("https://example.com:8080/x")).toBe("example.com");
    expect(profileLinkDomain(normalizeProfileLink("münchen.de/a") ?? "")).toBe("xn--mnchen-3ya.de");
  });
});

describe("field definitions", () => {
  const section = (fieldIds: string[]) => ({ id: randomUUID(), name: "About", icon: null, fieldIds, subsections: [] });
  const base = { name: "Field", helpText: "", archived: false, sharing: "community-visible" };
  function parse(fields: object[]) {
    const ids = fields.map(({ id }: { id?: string }) => id ?? "");
    return profileDateSettingsSchema.safeParse({ revision: 0, fields, layout: { sections: [section(ids)] } });
  }
  const options = [{ id: randomUUID(), label: "One" }];

  it("accepts text, link, and single or multiple choice fields", () => {
    const result = parse([
      { ...base, id: randomUUID(), type: "text", format: "short" },
      { ...base, id: randomUUID(), type: "text", format: "multiline" },
      { ...base, id: randomUUID(), type: "link" },
      { ...base, id: randomUUID(), type: "choice", selection: "single", options },
      { ...base, id: randomUUID(), type: "choice", selection: "multiple", options },
    ]);
    expect(result.success).toBe(true);
  });

  it("treats a choice without a selection as multiple, for tabs that predate single choice", () => {
    const result = parse([{ ...base, id: randomUUID(), type: "choice", options }]);
    expect(result.data?.fields[0]).toMatchObject({ type: "choice", selection: "multiple" });
  });

  it("rejects bad text, link, and choice definitions", () => {
    const bad = [
      { ...base, id: randomUUID(), type: "text", format: "long" },
      { ...base, id: randomUUID(), type: "text" },
      { ...base, id: randomUUID(), type: "text", format: "short", sharing: "only-me" },
      { ...base, id: randomUUID(), type: "link", format: "https" },
      { ...base, id: randomUUID(), type: "link", sharing: "member-chooses" },
      { ...base, id: randomUUID(), type: "choice", selection: "many", options },
    ];
    for (const field of bad) expect(parse([field]).success).toBe(false);
  });
});
