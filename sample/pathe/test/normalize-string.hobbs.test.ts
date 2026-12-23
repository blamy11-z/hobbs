import { describe, expect, it } from "vitest";

import { normalizeString } from "../src/_path";

describe("normalizeString dotted segments before '..'", () => {
  it("drops a segment like 'x..' when '..' follows it, so a parent jump never leaves a stray 'x..' in the result", () => {
    expect(normalizeString("x../..", false)).toBe("");
  });

  it("removes 'x../..' entirely with allowAboveRoot off, so a path that climbs out of its folder keeps no leftover name", () => {
    expect(normalizeString("a/x../..", false)).toBe("a");
  });

  it("removes 'x../..' with allowAboveRoot on, so relative paths do not gain a leftover '/..' segment", () => {
    expect(normalizeString("x../..", true)).toBe("");
  });

  it("keeps the ancestor 'a' when a dotted segment 'x..' is climbed out of, so the parent folder is not lost", () => {
    expect(normalizeString("a/x../..", true)).toBe("a");
  });

  it("drops 'x..' before a later segment, so 'x../../y' resolves to 'y' and not 'x../y'", () => {
    expect(normalizeString("x../../y", false)).toBe("y");
  });
});
