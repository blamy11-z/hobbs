import { describe, expect, it } from "vitest";

import { matchGlob } from "../src/_glob";

describe("letter ranges start at A, so spreadsheet-style column names stay correct", () => {
  it("matches A in a {A..C} range, so the first column label a user types is still A", () => {
    expect(matchGlob("{A..C}", "A")).toBe(true);
  });

  it("matches B and C in a {A..C} range, so the second and third column labels are not shifted", () => {
    expect(matchGlob("{A..C}", "B")).toBe(true);
    expect(matchGlob("{A..C}", "C")).toBe(true);
  });

  it("rejects D in a {A..C} range, so a column past the requested range is not accepted", () => {
    expect(matchGlob("{A..C}", "D")).toBe(false);
  });

  it("rejects C in a {A..B} range, so a shifted label cannot slip into a user's column selection", () => {
    expect(matchGlob("{A..B}", "C")).toBe(false);
  });

  it("matches Z in a {X..Z} range, so the last letters of the alphabet still map to their real columns", () => {
    expect(matchGlob("{X..Z}", "X")).toBe(true);
    expect(matchGlob("{X..Z}", "Z")).toBe(true);
    expect(matchGlob("{X..Z}", "A")).toBe(false);
  });
});
