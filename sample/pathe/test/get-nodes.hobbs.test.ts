import { describe, expect, it } from "vitest";

import { matchGlob } from "../src/_glob";

describe("glob node traversal stays finite", () => {
  it("finishes matching a 40-level deep path against its exact pattern, so a deep project tree does not hang the tool", () => {
    const segments = Array.from({ length: 40 }, (_, i) => `d${i}`);
    const started = Date.now();
    expect(matchGlob(segments.join("/"), segments.join("/"))).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("matches a deeply nested literal pattern against its exact path, so a late segment is not lost during traversal", () => {
    expect(matchGlob("a/b/c/d/e/f/g/h", "a/b/c/d/e/f/g/h")).toBe(true);
  });

  it("rejects a path that differs only in its last segment, so a deep match does not accept a wrong file name", () => {
    expect(matchGlob("a/b/c/d/e/f/g/x", "a/b/c/d/e/f/g/h")).toBe(false);
  });

  it("matches a pattern with many repeated brace choices in a row, so a generated pattern does not freeze or crash the tool", () => {
    const pattern = "{a,a}".repeat(30);
    expect(matchGlob(pattern, "a".repeat(30))).toBe(true);
    expect(matchGlob(pattern, "a".repeat(29))).toBe(false);
  });
});
