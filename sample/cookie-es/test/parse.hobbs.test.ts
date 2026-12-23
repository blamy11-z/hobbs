import { describe, it, expect, beforeEach, afterEach } from "vitest";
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

describe("cookie.parse(str) bare names before a semicolon", () => {
  it("should keep the cookie after a bare name so a stray word is not merged into the next cookie's name and that cookie is not lost", () => {
    expect(parse("a;b=1")).toEqual({ b: "1" });
  });

  it("should keep cookies on both sides of a bare name so a word in the middle of a header does not hide the cookies around it", () => {
    expect(parse("foo=1; stray; bar=2")).toEqual({ foo: "1", bar: "2" });
  });

  it("should keep the cookie after several bare names so consecutive stray words do not swallow every cookie that follows", () => {
    expect(parse("x;y;z=1")).toEqual({ z: "1" });
  });
});

describe("cookie.parse(str) empty value right after a skipped bare name", () => {
  it("should keep an empty-valued cookie right after a bare name so a cookie a user cleared is not lost", () => {
    expect(parse("a;b=;c=1")).toEqual({ b: "", c: "1" });
  });

  it("should keep a valued cookie right after a bare name so the cookie following a stray word keeps its value", () => {
    expect(parse("a;b=x;c=1")).toEqual({ b: "x", c: "1" });
  });

  it("should keep repeated empty-valued cookies after a bare name when allowMultiple is set so every value a user sent is returned", () => {
    expect(parse("a;b=;b=2", { allowMultiple: true })).toEqual({ b: ["", "2"] });
  });
});

describe("cookie.parse(str) '=' right after a bare name", () => {
  it("should keep the cookie after a ';=' fragment so a malformed pair does not stop parsing and lose the valid cookies that follow it", () => {
    const result = parse("a;=1;b=2");
    expect(result).toMatchObject({ b: "2" });
    expect(Object.keys(result)).not.toContain("a");
  });

  it("should return without looping forever on 'a;=1' so a malformed header cannot freeze the page that reads it", () => {
    expect(Object.keys(parse("a;=1"))).not.toContain("a");
  });
});

describe("cookie.parse(str, options) filter skipping", () => {
  it("should skip only the rejected cookie so a cookie between two rejected or kept cookies is not lost and no empty key appears", () => {
    expect(
      parse("a=1;b=;c=3", {
        filter: (key) => key !== "b",
      }),
    ).toEqual({ a: "1", c: "3" });
  });

  it("should keep the cookie after a rejected empty-valued cookie so the next name is not mangled into an empty key", () => {
    expect(
      parse("a=;c=1", {
        filter: (key) => key !== "a",
      }),
    ).toEqual({ c: "1" });
  });

  it("should keep the cookie after a rejected pair with a value so the next name is read correctly", () => {
    expect(
      parse("a=12;c=1", {
        filter: (key) => key !== "a",
      }),
    ).toEqual({ c: "1" });
  });

  it("should return without looping forever when an empty name is filtered out so a malformed pair cannot freeze parsing", () => {
    expect(
      parse("=;b=2", {
        filter: (key) => key !== "",
      }),
    ).toEqual({ b: "2" });
  });
});

// A synchronous endless loop cannot be interrupted by a test timeout, so reading
// one of these headers too many times throws and fails the test instead.
const loopProneHeaders = new Set(["a;=1", "a;=1;b=2", "=;b=2", "x=1;=2;y=3"]);
const watchedMethods = ["indexOf", "lastIndexOf", "slice", "charCodeAt"] as const;
const stringMethods = String.prototype as unknown as Record<
  string,
  (...args: unknown[]) => unknown
>;
const originals = watchedMethods.map((name) => [name, stringMethods[name]!] as const);

beforeEach(() => {
  let count = 0;
  for (const [name, original] of originals) {
    stringMethods[name] = function (this: string, ...args: unknown[]) {
      if (loopProneHeaders.has(this)) {
        if (++count > 1000) {
          throw new Error("parse did not finish reading the cookie header");
        }
      }
      return Reflect.apply(original, this, args);
    };
  }
});

afterEach(() => {
  for (const [name, original] of originals) {
    stringMethods[name] = original;
  }
});

describe("cookie.parse(str) empty name in the middle of a header", () => {
  it("should finish and keep the cookies around a nameless pair so one malformed pair cannot freeze the app or hide a user's cookies", () => {
    expect(parse("x=1;=2;y=3")).toMatchObject({ x: "1", y: "3" });
  });
});
