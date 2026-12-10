import { describe, expect, it } from "vitest";
import { OVERRIDE_PORTALS, setPortalImage } from "./portalImages";

describe("OVERRIDE_PORTALS", () => {
  it("is cokeworld, britanniaworld then platform", () => {
    expect(OVERRIDE_PORTALS.map((p) => p.value)).toEqual([
      "cokeworld",
      "britanniaworld",
      "platform",
    ]);
    expect(OVERRIDE_PORTALS[1].label).toBe("Britannia");
  });
});

describe("setPortalImage", () => {
  it("sets and trims a url", () => {
    expect(setPortalImage(undefined, "cokeworld", "  u1 ")).toEqual({ cokeworld: "u1" });
  });
  it("keeps other keys", () => {
    expect(setPortalImage({ cokeworld: "a" }, "platform", "b")).toEqual({
      cokeworld: "a",
      platform: "b",
    });
  });
  it("sets a britanniaworld image next to the others", () => {
    expect(setPortalImage({ cokeworld: "a" }, "britanniaworld", "b")).toEqual({
      cokeworld: "a",
      britanniaworld: "b",
    });
  });
  it("drops an empty key and returns undefined when none left", () => {
    expect(setPortalImage({ cokeworld: "a", platform: "b" }, "cokeworld", " ")).toEqual({
      platform: "b",
    });
    expect(setPortalImage({ cokeworld: "a" }, "cokeworld", "")).toBeUndefined();
    expect(setPortalImage(undefined, "platform", "")).toBeUndefined();
  });
  it("never mutates input", () => {
    const m = { cokeworld: "a" };
    setPortalImage(m, "platform", "b");
    expect(m).toEqual({ cokeworld: "a" });
  });
});
