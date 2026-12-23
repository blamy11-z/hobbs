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
