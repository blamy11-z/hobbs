import { describe, expect, test } from "vitest";
import { $URL, createURL } from "../src";

describe("createURL", () => {
  test("returns a $URL instance so callers can read its getters, not undefined", () => {
    const url = createURL("https://example.com/a");
    expect(url).toBeInstanceOf($URL);
  });

  const tests = [
    {
      name: "an absolute https link keeps its origin and path in href, so outbound links still reach their host",
      input: "https://example.com/a?x=1",
      out: "https://example.com/a?x=1",
    },
    {
      name: "a root-relative path keeps its path in href, so local links still point at the same site",
      input: "/docs/page",
      out: "/docs/page",
    },
    {
      name: "a protocol-relative link drops its CDN host from href, so a CDN host is not glued onto a root-relative link",
      input: "//cdn.example.com/lib.js",
      out: "/lib.js",
    },
    {
      name: "a relative path stays relative in href, so foo/bar is not rewritten as rooted",
      input: "foo/bar",
      out: "foo/bar",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(createURL(t.input).href).toBe(t.out);
    });
  }

  test("query parameters are readable from the returned URL, so a user's search filters still apply", () => {
    const url = createURL("https://example.com/search?q=shoes&tag=a&tag=b");
    expect(url.query).toMatchObject({ q: "shoes", tag: ["a", "b"] });
  });

  test("the host is readable from the returned URL, so routing by hostname keeps working", () => {
    const url = createURL("https://example.com:8080/path");
    expect(url.hostname).toBe("example.com");
    expect(url.port).toBe("8080");
  });

  test("a non-string input is rejected instead of silently producing no URL, so bad input cannot slip through as undefined", () => {
    expect(() => createURL(null as any)).toThrow(TypeError);
  });
});
