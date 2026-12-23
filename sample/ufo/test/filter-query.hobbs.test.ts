import { describe, expect, test } from "vitest";
import { filterQuery } from "../src";

describe("filterQuery on input without a query string", () => {
  const tests = [
    {
      name: "keeps a plain site path unchanged, so internal links keep their exact text",
      input: "/docs/guide",
    },
    {
      name: "keeps a backslash in a path as typed, so the link a user wrote is not rewritten",
      input: "/docs\\guide",
    },
    {
      name: "keeps leading spaces on a pasted URL, so callers compare the string they passed in",
      input: "  https://example.com/docs",
    },
    {
      name: "keeps an empty trailing # on a link, so anchor text built by callers is not dropped",
      input: "https://example.com/docs#",
    },
    {
      name: "keeps a bare #fragment unchanged, so in-page anchors still point at the same section",
      input: "#section",
    },
    {
      name: "keeps a bare origin without a trailing slash, so the URL a user typed is not extended",
      input: "https://example.com",
    },
    {
      name: "returns an empty string as an empty string, so empty links stay empty",
      input: "",
    },
    {
      name: "keeps a protocol-relative CDN URL intact, so its host is not moved into the path",
      input: "//cdn.example.com/lib.js",
    },
    {
      name: "keeps a mailto link untouched, so contact links still open the mail client",
      input: "mailto:someone@example.com",
    },
    {
      name: "keeps percent-encoded characters encoded, so an escaped path is not decoded into another path",
      input: "/docs/a%20b",
    },
    {
      name: "keeps a literal space in a path, so the path requested is the one the user sees",
      input: "/docs/my page",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(filterQuery(t.input, () => true)).toBe(t.input);
    });
  }
});
