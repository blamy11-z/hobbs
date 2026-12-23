import { describe, it, expect } from "vitest";
import { parse } from "../src";
import { valueSlice } from "../src/_utils";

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

describe("valueSlice(str, min, max)", () => {
  it("should return an empty string for an empty range so a zero-length cookie value stays empty", () => {
    expect(valueSlice("  abc", 2, 2)).toBe("");
  });

  it("should trim leading and trailing spaces and tabs inside the range so padded values come back clean", () => {
    expect(valueSlice(" \tfoo\t ", 0, 7)).toBe("foo");
  });

  it("should return an empty string for a range made only of whitespace so blank values are not turned into garbage", () => {
    expect(valueSlice("   ", 0, 3)).toBe("");
    expect(valueSlice(" \t ", 0, 3)).toBe("");
  });

  it("should not read characters after max so a value does not swallow the next cookie's text", () => {
    expect(valueSlice("foo  bar", 0, 5)).toBe("foo");
  });

  it("should not read characters before min so a value does not pick up the name or the equals sign", () => {
    expect(valueSlice("a=  foo", 2, 7)).toBe("foo");
  });

  it("should keep inner spaces and tabs so a value like 'a b' is not collapsed into 'ab'", () => {
    expect(valueSlice("  a b\tc  ", 0, 9)).toBe("a b\tc");
  });

  it("should cut a blank value as an empty span that never ends before it starts so nobody relying on the trimmed bounds gets an inverted range", () => {
    const bounds: Array<[number, number]> = [];
    class RecordingString extends String {
      override slice(start: number, end: number): string {
        bounds.push([start, end]);
        return super.slice(start, end);
      }
    }
    const header = new RecordingString("a= \t") as unknown as string;

    expect(valueSlice(header, 2, 4)).toBe("");
    expect(bounds).toEqual([[4, 4]]);
  });
});
