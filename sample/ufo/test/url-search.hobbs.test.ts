import { describe, expect, test } from "vitest";
import { $URL } from "../src";

describe("$URL search", () => {
  const tests = [
    {
      name: "a URL with no query string has an empty search, so links to plain pages do not end in a stray question mark",
      input: "https://example.com/path",
      out: "",
    },
    {
      name: "a URL ending in a bare question mark has an empty search, so the link is not left with a dangling ? the reader never sees",
      input: "https://example.com/path?",
      out: "",
    },
    {
      name: "a single-character query keeps its question mark, so a one-letter parameter like ?a is not dropped from the URL",
      input: "https://example.com/path?a",
      out: "?a",
    },
    {
      name: "a two-character query keeps its question mark, so a short parameter like ?ab is not silently dropped from the URL",
      input: "https://example.com/path?ab",
      out: "?ab",
    },
    {
      name: "a normal query keeps its question mark and pairs, so filters like ?q=1 still reach the server",
      input: "https://example.com/path?q=1&page=2",
      out: "?q=1&page=2",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(new $URL(t.input).search).toBe(t.out);
    });
  }
});
