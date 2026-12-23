import { describe, expect, it } from "vitest";

import { matchGlob } from "../src/_glob";

describe("empty glob pattern", () => {
  it("still matches the empty path, so an empty pattern keeps accepting an empty name instead of silently rejecting it", () => {
    expect(matchGlob("", "")).toBe(true);
  });

  it("does not match a non-empty path, so an empty pattern cannot quietly accept every file and leak into other names", () => {
    expect(matchGlob("", "a")).toBe(false);
  });
});
