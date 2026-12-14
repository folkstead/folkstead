import { describe, expect, it } from "vitest";
import {
  areaForPath, areaIds, areaOn, areaRecords, communityAreas, communityTabs, enabledAreas, homeCards, movableAreaIds, parseTabOrder, phoneBarTabs, resolveAreas,
  tabOrderSchema, updateNavigationSchema,
} from "./areas.js";
import type { AreaRecordOf } from "./areas.js";
import { effectiveFeatures, featureRecords } from "./features.js";
import type { FeatureRecordOf } from "./features.js";

const owner = { features: ["members-directory", "discussions", "meetups", "chat"], membership: { role: "owner" as const } };
const member = { features: ["members-directory", "discussions", "meetups", "chat"], membership: { role: "member" as const } };
const memberNoDirectory = { features: ["discussions", "meetups", "chat"], membership: { role: "member" as const } };

describe("areas", () => {
  it("list every area id once, in tab order, with unique tab paths", () => {
    expect(communityAreas.map(({ id }) => id)).toEqual([...areaIds]);
    expect(areaRecords.map(({ id }) => id)).toEqual([...areaIds]);
    const paths = communityAreas.flatMap(({ contributes }) => (contributes.tab ? [contributes.tab.path] : []));
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("fills the phone bar with the first three tabs", () => {
    expect(phoneBarTabs).toBe(3);
    expect(communityTabs(member).slice(0, phoneBarTabs).map(({ area }) => area)).toEqual(["home", "meetups", "chat"]);
  });
});

describe("communityTabs", () => {
  it("gives an owner every tab in order", () => {
    expect(communityTabs(owner)).toEqual([
      { area: "home", label: "Home", path: "home" },
      { area: "meetups", label: "Meetups", path: "meetups" },
      { area: "chat", label: "Chat", path: "chat" },
      { area: "discussions", label: "Discussions", path: "conversations" },
      { area: "members", label: "Members", path: "members" },
      { area: "profile", label: "Profile", path: "profile" },
      { area: "admin", label: "Admin", path: "admin" },
    ]);
  });

  it("gives a member no Admin tab", () => {
    expect(communityTabs(member).map(({ label }) => label)).toEqual(["Home", "Meetups", "Chat", "Discussions", "Members", "Profile"]);
  });

  it("has no Members tab when the directory is off", () => {
    expect(communityTabs(memberNoDirectory).map(({ area }) => area)).not.toContain("members");
    expect(communityTabs({ ...owner, features: ["discussions", "meetups", "chat"] }).map(({ area }) => area)).toEqual(["home", "meetups", "chat", "discussions", "profile", "admin"]);
  });

  it("has no Discussions tab or Home action when Discussions is off", () => {
    const off = { ...member, features: ["members-directory", "meetups", "chat"] };
    expect(communityTabs(off).map(({ area }) => area)).toEqual(["home", "meetups", "chat", "members", "profile"]);
    expect(homeCards(off, "aside")).toEqual([]);
    expect(areaOn(off.features, "discussions")).toBe(false);
  });
});

describe("staff access", () => {
  it("gives no Members tab or area when staff lock the directory, even with its switch on", () => {
    const features = effectiveFeatures({ "members-directory": "on" }, featureRecords, { plan: "standard", availability: { "members-directory": "unavailable" } });
    expect(features).not.toContain("members-directory");
    expect(features).toContain("discussions");
    expect(areaOn(features, "members")).toBe(false);
    expect(communityTabs({ ...owner, features }).map(({ area }) => area)).not.toContain("members");
    const open = effectiveFeatures({ "members-directory": "on" }, featureRecords, { plan: "standard", availability: { "members-directory": "available" } });
    expect(areaOn(open, "members")).toBe(true);
  });
});

describe("the Meetups area", () => {
  it("takes its tab and Home cards from the meetups feature record", () => {
    const record = featureRecords.find(({ id }) => id === "meetups");
    const area = communityAreas.find(({ id }) => id === "meetups");
    expect(areaRecords.find(({ id }) => id === "meetups")).toEqual({ id: "meetups", feature: "meetups" });
    expect(area?.feature).toBe("meetups");
    expect(area?.contributes).toEqual(record?.contributes);
    expect(area?.contributes.tab).toEqual({ label: "Meetups", path: "meetups" });
  });

  it("disappears with its tab and Home cards when Meetups is off", () => {
    const off = { ...member, features: ["members-directory", "discussions"] };
    const on = { ...member, features: ["members-directory", "discussions", "meetups"] };
    expect(communityTabs(off).map(({ area }) => area)).not.toContain("meetups");
    expect(homeCards(off, "main")).toEqual([]);
    expect(areaOn(off.features, "meetups")).toBe(false);
    expect(communityTabs(on).map(({ area }) => area)).toContain("meetups");
    expect(areaOn(["meetups"], "meetups")).toBe(true);
  });
});

describe("the Chat area", () => {
  it("takes its tab, Home card, and unread totals from the chat feature record", () => {
    const record = featureRecords.find(({ id }) => id === "chat");
    const area = communityAreas.find(({ id }) => id === "chat");
    expect(areaRecords.find(({ id }) => id === "chat")).toEqual({ id: "chat", feature: "chat" });
    expect(area?.contributes).toEqual(record?.contributes);
    expect(area?.contributes).toEqual({ tab: { label: "Chat", path: "chat" }, homeCards: [{ id: "unread-feeds", slot: "grouped" }], unread: true });
  });

  it("disappears with its tab, Home card, and unread totals when Chat is off", () => {
    const off = { ...member, features: ["members-directory", "discussions", "meetups"] };
    expect(communityTabs(off).map(({ area }) => area)).toEqual(["home", "meetups", "discussions", "members", "profile"]);
    expect(homeCards(off, "grouped")).toEqual([
      { area: "meetups", id: "needs-your-reply" },
      { area: "meetups", id: "ideas-gaining-interest" },
    ]);
    expect(enabledAreas(off).filter(({ contributes }) => contributes.unread)).toEqual([]);
    expect(areaOn(off.features, "chat")).toBe(false);
    expect(areaOn(["chat"], "chat")).toBe(true);
  });
});

describe("areaOn", () => {
  it("follows the feature for a switchable area and ignores role", () => {
    expect(areaOn(["members-directory"], "members")).toBe(true);
    expect(areaOn([], "members")).toBe(false);
    expect(areaOn(["discussions"], "discussions")).toBe(true);
    expect(areaOn([], "discussions")).toBe(false);
    expect(areaOn([], "admin")).toBe(true);
  });

  it("is true for an always-on area and false for an unknown one", () => {
    expect(areaOn([], "profile")).toBe(true);
    expect(areaOn([], "nope")).toBe(false);
  });
});

describe("enabledAreas", () => {
  it("keeps list order and hides owner-only areas from members", () => {
    expect(enabledAreas(owner).map(({ id }) => id)).toEqual([...areaIds]);
    expect(enabledAreas(member).map(({ id }) => id)).not.toContain("admin");
  });
});

describe("homeCards", () => {
  it("lists each slot's cards in area order, then card order", () => {
    expect(homeCards(member, "main")).toEqual([{ area: "meetups", id: "next-meetup" }, { area: "meetups", id: "meetup-updates" }, { area: "meetups", id: "quick-invites" }]);
    expect(homeCards(member, "grouped")).toEqual([
      { area: "meetups", id: "needs-your-reply" },
      { area: "meetups", id: "ideas-gaining-interest" },
      { area: "chat", id: "unread-feeds" },
    ]);
    expect(homeCards(member, "aside")).toEqual([{ area: "discussions", id: "discussions-link" }]);
  });
});

describe("areaForPath", () => {
  it("finds the area a URL section belongs to", () => {
    expect(areaForPath("conversations")?.id).toBe("discussions");
    expect(areaForPath("members")?.id).toBe("members");
    expect(areaForPath("discussions")).toBeUndefined();
    expect(areaForPath("unknown")).toBeUndefined();
  });
});

type TestArea = "core" | "alpha" | "beta" | "gamma";
type TestFeature = "alpha-feature" | "beta-feature" | "gamma-feature";
const featureRecord = (id: TestFeature, contributes: FeatureRecordOf<TestFeature>["contributes"]): FeatureRecordOf<TestFeature> => ({
  id, parent: null, group: "main", default: "on", plans: "all", requires: [], contributes, title: id, summary: "", whenOff: "",
});
const testFeatures = [
  featureRecord("alpha-feature", { tab: { label: "Alpha", path: "alpha" }, homeCards: [{ id: "alpha-card", slot: "main" }], unread: true }),
  featureRecord("beta-feature", { tab: { label: "Beta", path: "beta" }, homeCards: [{ id: "beta-card", slot: "grouped" }] }),
  featureRecord("gamma-feature", { tab: { label: "Gamma", path: "gamma" }, homeCards: [{ id: "gamma-card", slot: "aside" }] }),
];
const testRecords: readonly AreaRecordOf<TestArea, TestFeature>[] = [
  { id: "core", feature: null, contributes: { tab: { label: "Core", path: "core" }, homeCards: [{ id: "core-card", slot: "main" }] } },
  { id: "alpha", feature: "alpha-feature" },
  { id: "beta", feature: "beta-feature" },
  { id: "gamma", feature: "gamma-feature" },
];
const testAreas = resolveAreas(testRecords, testFeatures);
const everyFeature = ["alpha-feature", "beta-feature", "gamma-feature"];
const testCommunity = (features: readonly string[]) => ({ features, membership: { role: "member" as const } });

describe("resolveAreas", () => {
  it("takes contributions from the named feature and keeps order", () => {
    expect(testAreas.map(({ id }) => id)).toEqual(["core", "alpha", "beta", "gamma"]);
    expect(testAreas[1]?.contributes.tab?.label).toBe("Alpha");
    expect(testAreas[0]).toMatchObject({ feature: null, adminOnly: false });
  });

  it("turns each area off without touching the others", () => {
    expect(communityTabs(testCommunity(everyFeature), testAreas).map(({ area }) => area)).toEqual(["core", "alpha", "beta", "gamma"]);
    for (const off of everyFeature) {
      const features = everyFeature.filter((id) => id !== off);
      const area = off.replace("-feature", "");
      const community = testCommunity(features);
      expect(communityTabs(community, testAreas).map((tab) => tab.area)).not.toContain(area);
      expect(communityTabs(community, testAreas)).toHaveLength(3);
      for (const slot of ["main", "grouped", "aside"] as const) {
        expect(homeCards(community, slot, testAreas).map((card) => card.area)).not.toContain(area);
      }
      expect(enabledAreas(community, testAreas).filter(({ contributes }) => contributes.unread).map(({ id }) => id)).toEqual(area === "alpha" ? [] : ["alpha"]);
      expect(areaOn(features, "core", testAreas)).toBe(true);
      expect(areaForPath(area, testAreas)?.id).toBe(area);
    }
    expect(homeCards(testCommunity([]), "main", testAreas)).toEqual([{ area: "core", id: "core-card" }]);
  });

  it("throws for an unknown feature", () => {
    expect(() => resolveAreas([{ id: "x", feature: "missing" }], testFeatures)).toThrow(/missing/);
  });

  it("throws when an area has both or neither source of contributions", () => {
    expect(() => resolveAreas([{ id: "x", feature: "alpha-feature", contributes: {} }], testFeatures)).toThrow(/x/);
    expect(() => resolveAreas([{ id: "x", feature: null }], testFeatures)).toThrow(/x/);
  });
});

const areaOf = (community: typeof owner | typeof member, tabOrder?: readonly string[]) => communityTabs({ ...community, tabOrder }).map(({ area }) => area);

describe("tab order", () => {
  it("pins Home first and Admin last, and moves the rest", () => {
    expect(communityAreas.filter(({ pin }) => pin !== null).map(({ id, pin }) => [id, pin])).toEqual([["home", "first"], ["admin", "last"]]);
    expect(movableAreaIds).toEqual(["meetups", "chat", "discussions", "members", "profile"]);
  });

  it("reads damaged stored values as no order", () => {
    for (const stored of [null, undefined, "chat", 7, {}, { 0: "chat" }]) expect(parseTabOrder(stored)).toEqual([]);
  });

  it("drops entries that are not strings, unknown, pinned, or repeated, keeping the first of a repeat", () => {
    expect(parseTabOrder(["profile", 4, "retired", "home", "chat", "admin", "profile", "chat", null])).toEqual(["profile", "chat"]);
  });

  it("keeps today's order when the order is empty or absent", () => {
    const today = [...areaIds];
    expect(areaOf(owner, [])).toEqual(today);
    expect(areaOf(owner)).toEqual(today);
  });

  it("puts the named tabs first among the movable ones and joins a missing area at the end in record order", () => {
    expect(areaOf(owner, ["profile", "chat"])).toEqual(["home", "profile", "chat", "meetups", "discussions", "members", "admin"]);
  });

  it("keeps Home first and Admin last even when a bypassing order names them", () => {
    expect(areaOf(owner, ["admin", "chat", "home"])).toEqual(["home", "chat", "meetups", "discussions", "members", "profile", "admin"]);
  });

  it("ignores unknown ids and gives an off area no tab", () => {
    expect(areaOf({ ...owner, features: ["discussions", "chat"] }, ["members", "retired", "profile"])).toEqual(["home", "profile", "chat", "discussions", "admin"]);
  });

  it("keeps a named area's place when it is turned on again, and puts an unnamed one at the end", () => {
    const stored = ["members", "profile", "chat"];
    // Meetups, Members and Discussions are off when the order was saved, so only Profile and Chat were arranged.
    expect(areaOf({ ...owner, features: ["chat"] }, ["profile", "chat"])).toEqual(["home", "profile", "chat", "admin"]);
    // Members, named in the order, returns to its place; Discussions, which is not named, joins after the named ones.
    expect(areaOf(owner, stored)).toEqual(["home", "members", "profile", "chat", "meetups", "discussions", "admin"]);
    expect(areaOf({ ...owner, features: ["members-directory", "chat"] }, stored)).toEqual(["home", "members", "profile", "chat", "admin"]);
    expect(areaOf({ ...owner, features: ["discussions", "chat"] }, ["profile", "chat"])).toEqual(["home", "profile", "chat", "discussions", "admin"]);
  });

  it("orders a member's tabs without Admin", () => {
    expect(areaOf(member, ["profile", "admin"])).toEqual(["home", "profile", "meetups", "chat", "discussions", "members"]);
  });

  it("leaves enabled areas and Home cards in record order", () => {
    const arranged = { ...owner, tabOrder: ["profile", "discussions"] };
    expect(enabledAreas(arranged).map(({ id }) => id)).toEqual([...areaIds]);
    expect(homeCards(arranged, "main")).toEqual(homeCards(owner, "main"));
  });
});

describe("tabOrderSchema", () => {
  it("accepts unique known movable ids", () => {
    expect(tabOrderSchema.safeParse(["chat", "profile"]).success).toBe(true);
    expect(tabOrderSchema.safeParse([]).success).toBe(true);
  });

  it("rejects duplicates, unknown ids, and pinned ids", () => {
    for (const bad of [["chat", "chat"], ["retired"], ["home"], ["admin"], [4]]) expect(tabOrderSchema.safeParse(bad).success).toBe(false);
  });

  it("takes only an order and the expected order", () => {
    expect(updateNavigationSchema.safeParse({ order: ["chat"], expectedOrder: [] }).success).toBe(true);
    expect(updateNavigationSchema.safeParse({ order: ["chat"], expectedOrder: [], extra: 1 }).success).toBe(false);
    expect(updateNavigationSchema.safeParse({ order: ["chat"] }).success).toBe(false);
  });
});
