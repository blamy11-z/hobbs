import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { matchGlob } from "../src/_glob";

describe("compiled glob cache", () => {
  let compiled = 0;

  beforeEach(() => {
    compiled = 0;
    vi.stubGlobal(
      "RegExp",
      new Proxy(RegExp, {
        construct(target, args, newTarget) {
          compiled++;
          return Reflect.construct(target, args, newTarget);
        },
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function useOtherPatterns(prefix: string, count: number) {
    for (let i = 0; i < count; i++) {
      matchGlob(`${prefix}-${i}*`, "x");
    }
  }

  function compilationsToMatchAgain(pattern: string, path: string) {
    const before = compiled;
    expect(matchGlob(pattern, path)).toBe(true);
    return compiled - before;
  }

  it("keeps a pattern ready while it is among the 1000 most recent, so a large rule set is not recompiled on every match", () => {
    matchGlob("kept*", "kept.ts");
    useOtherPatterns("newer-than-kept", 999);

    expect(compilationsToMatchAgain("kept*", "kept.ts")).toBe(0);
  });

  it("drops a pattern once 1000 newer ones have been used, so a long-running process does not hold more compiled globs than promised", () => {
    matchGlob("dropped*", "dropped.ts");
    useOtherPatterns("newer-than-dropped", 1000);

    expect(compilationsToMatchAgain("dropped*", "dropped.ts")).toBeGreaterThan(0);
  });
});
