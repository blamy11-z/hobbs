import { describe, it, expect } from "vitest";
import { eqIndex } from "../src/_utils";

describe("eqIndex(str, min, max)", () => {
  it("should find the '=' inside the range so a cookie name is split from its value", () => {
    expect(eqIndex("foo=bar", 0, 7)).toBe(3);
  });

  it("should return -1 when '=' sits exactly at max so a pair ending at the range edge is not read as having a value", () => {
    expect(eqIndex("foo=bar", 0, 3)).toBe(-1);
  });

  it("should return -1 when no '=' is in range so callers checking for -1 still detect a missing separator", () => {
    expect(eqIndex("foobar", 0, 6)).toBe(-1);
  });

  it("should skip a '=' before min so the search starts at the segment's own start", () => {
    expect(eqIndex("a=b=c", 2, 5)).toBe(3);
  });
});
