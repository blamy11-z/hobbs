import { describe, test, expect } from "vitest";
import { pascalCase } from "../src";

describe("pascalCase with array input", () => {
  test("losing the array branch would stop a list of parts from being joined into one PascalCase name", () => {
    expect(pascalCase(["foo", "bar"])).toMatchObject("FooBar");
  });

  test("losing the array branch would leave a single-element list uncapitalized or mangled", () => {
    expect(pascalCase(["foo"])).toMatchObject("Foo");
  });

  test("losing the array branch would make an empty list fail instead of giving an empty name", () => {
    expect(pascalCase([])).toMatchObject("");
  });

  test("losing the array branch would split each element on separators, changing the words the caller gave", () => {
    expect(pascalCase(["foo-bar", "baz"])).toMatchObject("Foo-barBaz");
  });

  test("losing the array branch would re-split a camelCase element and change its inner capitals", () => {
    expect(pascalCase(["fooBar"])).toMatchObject("FooBar");
  });

  test("losing the array branch would drop normalize for each element, leaving upper-case parts unlowered", () => {
    expect(pascalCase(["FOO", "BAR"], { normalize: true })).toMatchObject("FooBar");
  });

  test("losing the array branch would ignore the caller's case when normalize is off", () => {
    expect(pascalCase(["FOO", "BAR"])).toMatchObject("FOOBAR");
  });
});
