import { describe, expect, it } from "vitest";

import { join } from "../src";

describe("join separator handling", () => {
  it("joins plain segments with a single slash, so a path built from parts stays readable", () => {
    expect(join("a", "b", "c")).toBe("a/b/c");
  });

  it("keeps a root-anchored path as '/b' when joining onto '/', so an absolute path is not turned into a network share", () => {
    expect(join("/", "b")).toBe("/b");
  });

  it("keeps the root when joining '/' with several segments, so deep absolute paths are not broken at the first join", () => {
    expect(join("/", "b", "c")).toBe("/b/c");
  });

  it("does not double the slash when the left path ends with '/' and the right segment starts with '/', so joined paths stay clean", () => {
    expect(join("a/", "/b")).toBe("a/b");
  });

  it("adds exactly one slash when the left path has no trailing slash and the right segment has no leading slash, so segments are not glued together", () => {
    expect(join("a", "b")).toBe("a/b");
  });

  it("does not add a slash when the left path ends with '/' and the right segment has no leading slash, so 'a/' joined with 'b' is not 'a//b'", () => {
    expect(join("a/", "b")).toBe("a/b");
  });

  it("adds a slash when the right segment starts with '/' but the left path has none, so the segment is not fused onto the left name", () => {
    expect(join("a", "/b")).toBe("a/b");
  });

  it("keeps the trailing slash of the last segment, so a directory is not mistaken for a file", () => {
    expect(join("a", "b/")).toBe("a/b/");
  });

  it("skips empty segments, so an empty variable in a path does not add a stray slash", () => {
    expect(join("a", "", "b")).toBe("a/b");
  });

  it("returns '/' when only '/' and empty segments are given, so the root is not replaced by '.'", () => {
    expect(join("/", "")).toBe("/");
  });

  it("returns '.' when called with no segments, so the current directory is not lost", () => {
    expect(join()).toBe(".");
  });
});
