import { describe, expect, test } from "vitest";
import { resolveURL } from "../src";

describe("resolveURL without non-empty inputs", () => {
  const tests = [
    {
      name: "returns the base exactly as typed when no inputs are given, so a pasted URL keeps its scheme and host case",
      args: ["HTTP://Example.COM/Path"],
      out: "HTTP://Example.COM/Path",
    },
    {
      name: "returns the base exactly as typed when all inputs are empty, so a link with no extra segment is not rewritten",
      args: ["HTTP://Example.COM/Path", "", ""],
      out: "HTTP://Example.COM/Path",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(resolveURL(...t.args)).toBe(t.out);
    });
  }
});

describe("resolveURL hash override", () => {
  const tests = [
    {
      name: "replaces the base hash with an input's #section, so a link to a section lands on that section",
      args: ["/a#old", "#section"],
      out: "/a#section",
    },
    {
      name: "replaces the base hash with the hash of a joined input, so a path plus anchor keeps its anchor",
      args: ["/a#old", "b#section"],
      out: "/a/b#section",
    },
    {
      name: "adds an input's #top when the base has no hash, so an anchor is not dropped when joining",
      args: ["/a", "#top"],
      out: "/a#top",
    },
    {
      name: "keeps the base hash when the input is a bare #, so a trailing # does not erase the existing anchor",
      args: ["/a#old", "#"],
      out: "/a#old",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(resolveURL(...t.args)).toBe(t.out);
    });
  }
});

describe("resolveURL bare question mark in an input", () => {
  const tests = [
    {
      name: "does not add a dangling ? when the only input is a bare ?, so a link returned unchanged stays clean",
      args: ["/a", "?"],
      out: "/a",
    },
    {
      name: "does not add a dangling ? when a joined input ends in a bare ?, so the joined link has no empty query",
      args: ["/a", "b?"],
      out: "/a/b",
    },
    {
      name: "keeps the base query text as typed when joining a path, so escaped parameters are not decoded and re-encoded",
      args: ["/a?q=%41", "b"],
      out: "/a/b?q=%41",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(resolveURL(...t.args)).toBe(t.out);
    });
  }
});

describe("resolveURL input query when the base has none", () => {
  const tests = [
    {
      name: "copies a bare key from the input as typed, so a flag parameter does not become flag= when joined",
      args: ["/a", "?flag"],
      out: "/a?flag",
    },
    {
      name: "copies the input query verbatim, so an escaped value is not silently decoded to A",
      args: ["/a", "?q=%41"],
      out: "/a?q=%41",
    },
    {
      name: "keeps the input's parameter order and repeated keys as written, so a link's query is not reordered",
      args: ["/a", "?b=1&a=2&b=3"],
      out: "/a?b=1&a=2&b=3",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(resolveURL(...t.args)).toBe(t.out);
    });
  }
});

describe("resolveURL merged query that is empty", () => {
  const tests = [
    {
      name: "drops the ? when the merged query is empty, so a link whose parameters cancel out ends at its path",
      args: ["/a?&", "?&"],
      out: "/a",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(resolveURL(...t.args)).toBe(t.out);
    });
  }
});

describe("resolveURL merged query that encodes to one character", () => {
  const tests = [
    {
      name: "keeps a lone bare key as ?a when the base query holds only empty pairs, so a flag from the link is not dropped",
      args: ["/?&", "?a"],
      out: "/?a",
    },
    {
      name: "keeps a flag already on the base when the input repeats it alone, so the link still carries the flag",
      args: ["/?a", "?a"],
      out: "/?a",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(resolveURL(...t.args)).toBe(t.out);
    });
  }
});
