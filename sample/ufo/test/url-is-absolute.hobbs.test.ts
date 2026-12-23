import { describe, expect, test } from "vitest";
import { $URL } from "../src";

describe("$URL isAbsolute", () => {
  const tests = [
    {
      name: "a root-relative path with one leading slash is absolute, so links like /docs are not treated as relative",
      input: "/foo",
      out: true,
    },
    {
      name: "a bare slash is absolute, so the site root is still recognised as absolute",
      input: "/",
      out: true,
    },
    {
      name: "a path without a leading slash is relative, so foo/bar is not resolved as if it were rooted",
      input: "foo/bar",
      out: false,
    },
    {
      name: "a URL with a protocol is absolute, so https links keep counting as absolute",
      input: "https://example.com/path",
      out: true,
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(Boolean(new $URL(t.input).isAbsolute)).toBe(t.out);
    });
  }
});
