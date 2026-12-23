import { describe, expect, it, vi } from "vitest";

import { resolve } from "../src";

describe("resolve segment handling", () => {
  it("joins every segment after an absolute base, so a path built from parts keeps its last segment", () => {
    expect(resolve("/a", "b")).toBe("/a/b");
  });

  it("joins all trailing segments after an absolute base, so deep paths are not cut short at the first join", () => {
    expect(resolve("/a", "b", "c")).toBe("/a/b/c");
  });

  it("restarts from a later absolute segment, so a rooted path argument replaces what came before it", () => {
    expect(resolve("/a", "/b")).toBe("/b");
  });

  it("restarts from a later absolute segment and still appends what follows it, so '/b/c' is not reduced to '/b'", () => {
    expect(resolve("/a", "/b", "c")).toBe("/b/c");
  });

  it("applies '..' from a later segment to the joined path, so a relative hop out of a directory is not lost", () => {
    expect(resolve("/root", "x", "../y")).toBe("/root/y");
  });

  it("collapses '.' and '..' inside a single absolute argument, so '/a/./b/../c' does not keep the detour", () => {
    expect(resolve("/a/./b/../c")).toBe("/a/c");
  });

  it("skips empty segments, so an empty variable in the middle does not add a stray slash or drop the next segment", () => {
    expect(resolve("/a", "", "b")).toBe("/a/b");
  });

  it("converts backslashes in a segment to forward slashes, so a Windows-style part joins like a POSIX one", () => {
    expect(resolve("/a", "b\\c")).toBe("/a/b/c");
  });

  it("keeps a UNC share as the base of later segments, so '\\\\server\\share' is not flattened into a local path", () => {
    expect(resolve("\\\\server\\share", "x")).toBe("//server/share/x");
  });

  it("returns the root for '/', so the filesystem root is not replaced by '.'", () => {
    expect(resolve("/")).toBe("/");
  });

  it("anchors relative segments to the current directory, so a relative call does not come back as a bare fragment", () => {
    expect(resolve("a", "b")).toMatch(/\/a\/b$/);
  });

  it("uses the current directory only once when it is itself relative, so a failing cwd does not produce a doubled folder like 'base/base/file'", () => {
    const spy = vi.spyOn(process, "cwd").mockReturnValue("base");
    try {
      expect(resolve("file")).toBe("base/file");
    } finally {
      spy.mockRestore();
    }
  });
});
