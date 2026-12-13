import { describe, expect, it } from "vitest";
import { featureChosen, featureEnabled } from "#platform/api";

const row = (switches: object, availability: object = {}) => ({
  featureSwitches: JSON.stringify(switches), plan: "standard", featureAvailability: JSON.stringify(availability),
});

describe("featureChosen", () => {
  it("follows the feature's own choice, or its default", () => {
    expect(featureChosen(row({}), "celebrations")).toBe(false);
    expect(featureChosen(row({ celebrations: "on" }), "celebrations")).toBe(true);
    expect(featureChosen(row({}), "join-notices")).toBe(true);
    expect(featureChosen(row({ "join-notices": "off" }), "join-notices")).toBe(false);
  });

  it("ignores everything above it", () => {
    const chatOff = row({ chat: "off", celebrations: "on" });
    expect(featureChosen(chatOff, "celebrations")).toBe(true);
    expect(featureEnabled(chatOff, "celebrations")).toBe(false);
    expect(featureChosen(row({ chat: "off", celebrations: "on" }, { chat: "unavailable" }), "celebrations")).toBe(true);
  });

  it("is false while the feature itself is locked", () => {
    expect(featureChosen(row({ celebrations: "on" }, { celebrations: "unavailable" }), "celebrations")).toBe(false);
  });

  it("tolerates damaged switches", () => {
    expect(featureChosen({ featureSwitches: "{", plan: "standard", featureAvailability: "x" }, "join-notices")).toBe(true);
  });
});
