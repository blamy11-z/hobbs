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

describe("cookie.parse(str) trailing fragments without '='", () => {
  it("should not turn a trailing word without '=' into a cookie so stray header text never shows up as a cookie", () => {
    expect(parse("foo=bar; baz")).toEqual({ foo: "bar" });
  });

  it("should not add a key for a trailing bare name with no semicolon so a lone name is never stored as a cookie", () => {
    expect(parse("foo=bar;baz")).toEqual({ foo: "bar" });
    expect(Object.keys(parse("foo=bar;baz"))).toHaveLength(1);
  });

  it("should return no cookies for a string with no '=' at all so a plain word is never parsed as a cookie", () => {
    expect(Object.keys(parse("foobar"))).toHaveLength(0);
  });

  it("should keep earlier values and drop a trailing bare name when allowMultiple is set so repeated cookies stay intact", () => {
    expect(
      parse("foo=a;foo=b;stray", { allowMultiple: true }),
    ).toEqual({ foo: ["a", "b"] });
  });

  it("should not let a trailing bare name overwrite an earlier cookie so the first value a user set is preserved", () => {
    expect(parse("foo=bar; foo")).toEqual({ foo: "bar" });
  });
});
