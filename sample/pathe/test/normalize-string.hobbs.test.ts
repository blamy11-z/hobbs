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

describe("normalizeString dot-prefixed segments before '..'", () => {
  it("drops a dot-prefixed folder '.a' when '..' follows it, so 'x/.a/..' resolves to 'x' and a hidden folder is not left behind", () => {
    expect(normalizeString("x/.a/..", false)).toBe("x");
  });

  it("drops a dot-prefixed folder '.a' when '..' follows it with allowAboveRoot on, so 'x/.a/..' does not keep a stray '/..' segment", () => {
    expect(normalizeString("x/.a/..", true)).toBe("x");
  });

  it("removes a lone dot-prefixed folder '.a' followed by '..', so '.a/..' yields an empty path instead of the folder name", () => {
    expect(normalizeString(".a/..", false)).toBe("");
  });

  it("drops '.a' in the middle of a path, so 'x/.a/../y' resolves to 'x/y' and the hidden folder does not appear in the result", () => {
    expect(normalizeString("x/.a/../y", false)).toBe("x/y");
  });

  it("drops a dot-prefixed folder '.b' after a parent, so 'a/.b/../c' resolves to 'a/c' and the climbed-out folder is not kept", () => {
    expect(normalizeString("a/.b/../c", false)).toBe("a/c");
  });

  it("drops only the last of two dot-prefixed folders, so '.a/.b/..' keeps '.a' and does not lose the parent folder", () => {
    expect(normalizeString(".a/.b/..", false)).toBe(".a");
  });
});

describe("normalizeString lone dot after a removed segment", () => {
  it("ignores a lone '.' right after a removed segment, so 'a/../.' with allowAboveRoot does not invent a '..' parent reference", () => {
    expect(normalizeString("a/../.", true)).toBe("");
  });

  it("keeps the path after a removed segment and a lone '.', so 'a/../././b' with allowAboveRoot resolves to 'b' and not '../b'", () => {
    expect(normalizeString("a/../././b", true)).toBe("b");
  });

  it("ignores a lone '.' between a removed segment and a later segment, so 'a/.././b' with allowAboveRoot resolves to 'b' and not '../b'", () => {
    expect(normalizeString("a/.././b", true)).toBe("b");
  });
});
