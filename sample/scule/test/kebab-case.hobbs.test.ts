import { describe, test, expect } from "vitest";
import { kebabCase } from "../src";

describe("kebabCase with array input", () => {
  test("joining a list of words keeps every word, so ['foo', 'bar', 'baz'] becomes 'foo-bar-baz'", () => {
    expect(kebabCase(["foo", "bar", "baz"])).toBe("foo-bar-baz");
  });

  test("a single-word list still comes back as that word, so ['foo'] does not vanish into ''", () => {
    expect(kebabCase(["foo"])).toBe("foo");
  });

  test("an empty list yields an empty string rather than an error, so callers can pass empty lists safely", () => {
    expect(kebabCase([])).toBe("");
  });

  test("uppercase list items are lowercased, so ['FOO', 'BAR'] becomes 'foo-bar' in the output", () => {
    expect(kebabCase(["FOO", "BAR"])).toBe("foo-bar");
  });

  test("a custom joiner separates list items, so kebabCase(['foo', 'bar'], '_') becomes 'foo_bar'", () => {
    expect(kebabCase(["foo", "bar"], "_")).toBe("foo_bar");
  });
});
