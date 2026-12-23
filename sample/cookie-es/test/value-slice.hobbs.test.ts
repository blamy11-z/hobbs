import { describe, it, expect } from "vitest";
import { parse } from "../src";

describe("cookie.parse(str) value whitespace", () => {
  it("should strip a leading tab from a cookie value so a tab after '=' does not become part of the value", () => {
    expect(parse("foo=\tbar")).toMatchObject({ foo: "bar" });
  });

  it("should strip a mix of leading tabs and spaces so padded header values come back clean", () => {
    expect(parse("foo= \t \tbar")).toMatchObject({ foo: "bar" });
    expect(parse("foo=\t\tbar")).toMatchObject({ foo: "bar" });
  });

  it("should strip leading tabs from each cookie in a multi-cookie header so later cookies are not corrupted", () => {
    expect(parse("foo=\tbar;baz=\t1")).toEqual({ foo: "bar", baz: "1" });
  });

  it("should strip trailing tabs from a cookie value so a tab before the semicolon is not kept in the value", () => {
    expect(parse("foo=bar\t;baz=1")).toEqual({ foo: "bar", baz: "1" });
  });
});
