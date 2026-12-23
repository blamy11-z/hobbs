import { describe, expect, it } from "vitest";

import { matchGlob } from "../src/_glob";

describe("single-value numeric ranges keep their one matching number", () => {
  it("matches 5 in a {5..5} range, so a range whose ends are equal still accepts its only number instead of failing", () => {
    expect(matchGlob("{5..5}", "5")).toBe(true);
  });

  it("rejects 6 in a {5..5} range, so a single-value range does not widen to the numbers around it", () => {
    expect(matchGlob("{5..5}", "6")).toBe(false);
    expect(matchGlob("{5..5}", "4")).toBe(false);
  });

  it("matches 1 in a {1..1} range, so a range starting at the lowest number still accepts that number", () => {
    expect(matchGlob("{1..1}", "1")).toBe(true);
    expect(matchGlob("{1..1}", "2")).toBe(false);
  });

  it("matches 9 in a path such as a/{9..9}, so a single-value range inside a longer pattern keeps matching its number", () => {
    expect(matchGlob("a/{9..9}", "a/9")).toBe(true);
    expect(matchGlob("a/{9..9}", "a/8")).toBe(false);
  });
});
