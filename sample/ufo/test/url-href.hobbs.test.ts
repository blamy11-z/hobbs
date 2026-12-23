import { describe, expect, test } from "vitest";
import { $URL } from "../src";

describe("$URL href", () => {
  const tests = [
    {
      name: "a protocol-relative link keeps only its path in href, so a CDN host is not glued onto a root-relative link",
      input: "//cdn.example.com/lib.js",
      out: "/lib.js",
    },
    {
      name: "a protocol-relative link with credentials does not leak userinfo into href",
      input: "//user:secret@example.com/private",
      out: "/private",
    },
    {
      name: "a root-relative path keeps its path in href without inventing a host",
      input: "/docs/page",
      out: "/docs/page",
    },
    {
      name: "a relative path stays relative in href, so foo/bar is not rewritten as rooted",
      input: "foo/bar",
      out: "foo/bar",
    },
    {
      name: "an absolute https URL keeps its origin and query in href, so outbound links still reach their host",
      input: "https://example.com/a?x=1",
      out: "https://example.com/a?x=1",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(new $URL(t.input).href).toBe(t.out);
    });
  }
});
