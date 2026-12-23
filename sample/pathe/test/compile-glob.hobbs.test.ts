import { describe, expect, it } from "vitest";

import { matchGlob } from "../src/_glob";

function countRegExpConstructions(run: () => void): number {
  const Original = globalThis.RegExp;
  let constructions = 0;
  const Counting = function (...args: ConstructorParameters<typeof RegExp>) {
    constructions += 1;
    return new Original(...args);
  };
  globalThis.RegExp = Counting as unknown as RegExpConstructor;
  try {
    run();
  } finally {
    globalThis.RegExp = Original;
  }
  return constructions;
}

describe("repeated glob reuse", () => {
  it("does not compile a repeated glob again after its first use, so a watcher checking the same pattern on every file event does not pay the compile cost each time", () => {
    const glob = "reuse/repeat/*.ts";
    expect(matchGlob(glob, "reuse/repeat/a.ts")).toBe(true);
    const constructions = countRegExpConstructions(() => {
      for (let i = 0; i < 3; i++) {
        matchGlob(glob, "reuse/repeat/a.ts");
      }
    });
    expect(constructions).toBe(0);
  });

  it("keeps two alternating globs cached, so a loop that switches between two patterns does not recompile either one on every pass", () => {
    const first = "reuse/alt-one/**/*.md";
    const second = "reuse/alt-two/**/*.md";
    matchGlob(first, "reuse/alt-one/x/readme.md");
    matchGlob(second, "reuse/alt-two/x/readme.md");
    const constructions = countRegExpConstructions(() => {
      for (let i = 0; i < 3; i++) {
        matchGlob(first, "reuse/alt-one/x/readme.md");
        matchGlob(second, "reuse/alt-two/x/readme.md");
      }
    });
    expect(constructions).toBe(0);
  });

  it("keeps giving the same answer for a repeated glob on every call, so a cached pattern does not start accepting a file it rejected before", () => {
    const glob = "reuse/answer/*.ts";
    for (let i = 0; i < 3; i++) {
      expect(matchGlob(glob, "reuse/answer/a.ts")).toBe(true);
      expect(matchGlob(glob, "reuse/answer/a.js")).toBe(false);
    }
  });
});
