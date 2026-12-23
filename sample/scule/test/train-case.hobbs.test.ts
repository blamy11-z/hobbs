import { describe, test, expect } from "vitest";
import { trainCase } from "../src";

describe("trainCase with array input", () => {
  test("joining a list of words keeps every word, so ['foo', 'bar'] becomes 'Foo-Bar'", () => {
    expect(trainCase(["foo", "bar"])).toBe("Foo-Bar");
  });

  test("list items are kept whole and not split by case, so ['fooBar', 'baz'] becomes 'FooBar-Baz' and callers' words stay intact", () => {
    expect(trainCase(["fooBar", "baz"])).toBe("FooBar-Baz");
  });

  test("list items are kept whole and not split on separators, so ['foo_bar', 'baz'] becomes 'Foo_bar-Baz'", () => {
    expect(trainCase(["foo_bar", "baz"])).toBe("Foo_bar-Baz");
  });

  test("empty items in a list are dropped, so ['foo', '', 'bar'] does not produce a doubled dash 'Foo--Bar'", () => {
    expect(trainCase(["foo", "", "bar"])).toBe("Foo-Bar");
  });

  test("a single-item list still comes back as that item capitalized, so ['foo'] becomes 'Foo' rather than vanishing", () => {
    expect(trainCase(["foo"])).toBe("Foo");
  });

  test("an empty list yields an empty string rather than an error, so callers can pass empty lists safely", () => {
    expect(trainCase([])).toBe("");
  });

  test("list items keep their case without normalize, so ['FOO', 'BAR'] stays 'FOO-BAR' for acronyms", () => {
    expect(trainCase(["FOO", "BAR"])).toBe("FOO-BAR");
  });

  test("normalize lowercases list items before capitalizing, so trainCase(['FOO', 'BAR'], { normalize: true }) becomes 'Foo-Bar'", () => {
    expect(trainCase(["FOO", "BAR"], { normalize: true })).toBe("Foo-Bar");
  });

  test("normalize keeps list item boundaries, so trainCase(['fooBar', 'BAZ'], { normalize: true }) becomes 'Foobar-Baz'", () => {
    expect(trainCase(["fooBar", "BAZ"], { normalize: true })).toBe("Foobar-Baz");
  });
});
