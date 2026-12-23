import { describe, it, expect } from "vitest";
import { parse } from "../src";

describe("cookie.parse(str) short input", () => {
  it("should return no cookies for a lone '=' so a bare equals sign never creates a cookie with an empty name", () => {
    expect(Object.keys(parse("="))).toHaveLength(0);
  });

  it("should parse a two-character pair like 'a=' so the shortest valid cookie is not silently dropped", () => {
    expect(parse("a=")).toEqual({ a: "" });
  });

  it("should return no cookies for a single character so one stray letter is never read as a cookie", () => {
    expect(Object.keys(parse("a"))).toHaveLength(0);
  });

  it("should parse a three-character pair like 'a=b' so the shortest non-empty cookie value is kept", () => {
    expect(parse("a=b")).toEqual({ a: "b" });
  });
});
