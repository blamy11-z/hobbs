import { describe, expect, it } from "vitest";

import { normalizeAliases } from "../src/utils";

const rawAliases = () => ({ "@": "/project/src", "@lib": "@/lib" });

describe("normalizeAliases reuse of already-normalized input", () => {
  it("returns the same object when given aliases it already normalized, so repeated calls do not re-sort and re-resolve the map", () => {
    const normalized = normalizeAliases(rawAliases());
    expect(normalizeAliases(normalized)).toBe(normalized);
  });

  it("returns the same object when a normalized result is passed back in again, so chained resolvers share one map", () => {
    const once = normalizeAliases(rawAliases());
    const twice = normalizeAliases(once);
    const thrice = normalizeAliases(twice);
    expect(twice).toBe(once);
    expect(thrice).toBe(once);
  });

  it("returns a new object for raw aliases and leaves the caller's map unchanged, so the caller's configuration is not rewritten", () => {
    const input = rawAliases();
    const result = normalizeAliases(input);
    expect(result).not.toBe(input);
    expect(input).toEqual(rawAliases());
  });
});
