import { describe, expect, it } from "vitest";

import { reverseResolveAlias } from "../src/utils";

describe("reverseResolveAlias trailing-slash aliases", () => {
  it("maps a file under a trailing-slash alias back to its alias, so imports written as ~/foo/bar still reverse-resolve", () => {
    expect(reverseResolveAlias("/src/foo/bar", { "~/": "/src/" })).toEqual(["~/foo/bar"]);
  });

  it("keeps the full directory name of a trailing-slash alias in the result, so ~/some/file.js is not reduced to a truncated path", () => {
    expect(reverseResolveAlias("/root/some/file.js", { "~": "/root/" })).toEqual([
      "~/some/file.js",
    ]);
  });

  it("checks the separator right after the full directory name of a trailing-slash alias, so /assets/ does not match /asset-like paths", () => {
    expect(reverseResolveAlias("/assets/a.png", { "~assets/": "/assets/" })).toEqual([
      "~assets/a.png",
    ]);
    expect(reverseResolveAlias("/assetsx/a.png", { "~assets/": "/assets/" })).toEqual([]);
  });

  it("returns every matching alias, longest first, when a trailing-slash alias and a plain alias both cover a path, so the most specific mapping is picked", () => {
    expect(
      reverseResolveAlias("/root/assets/a.png", {
        "~": "/root",
        "~assets/": "/root/assets/",
      }),
    ).toEqual(["~/assets/a.png", "~assets/a.png"]);
  });
});

describe("reverseResolveAlias boundary between alias and path", () => {
  it("does not map a sibling directory that only shares a name prefix, so /rootx/foo is not rewritten as ~/x/foo", () => {
    expect(reverseResolveAlias("/rootx/foo", { "~": "/root" })).toEqual([]);
  });
});
