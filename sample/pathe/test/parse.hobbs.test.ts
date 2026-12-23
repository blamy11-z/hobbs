import { describe, expect, it } from "vitest";

import { parse } from "../src";
import { matchGlob } from "../src/_glob";

describe("parse directory reporting", () => {
  it("reports an explicit current-directory prefix as '.', so a './file' path keeps its relative location instead of losing its directory", () => {
    expect(parse("./a").dir).toBe(".");
  });

  it("reports the directory of a relative path with a '.' prefix, so './dir/file.txt' still points at './dir'", () => {
    expect(parse("./dir/file.txt").dir).toBe("./dir");
  });

  it("reports an empty dir for a bare file name, so a file in the current directory is not given a fake '.' directory", () => {
    expect(parse("a").dir).toBe("");
  });

  it("reports an empty dir for a directory written with a trailing slash, so 'b/' is not treated as living inside a directory", () => {
    expect(parse("b/").dir).toBe("");
  });

  it("reports the parent segment as dir for a nested path, so 'a/b' keeps 'a' as its directory", () => {
    expect(parse("a/b").dir).toBe("a");
  });

  it("reports '/' as dir for a root-level absolute file, so '/a' is not reported as having no directory", () => {
    expect(parse("/a").dir).toBe("/");
  });
});

describe("glob matching must consume the whole input", () => {
  it("does not match a glob against a longer path, so 'a' does not wrongly match 'ab' and a user's file filter does not leak into other names", () => {
    expect(matchGlob("a", "ab")).toBe(false);
  });

  it("does not match a shorter path than the glob, so 'ab' does not wrongly match 'a' and a required suffix is not silently dropped", () => {
    expect(matchGlob("ab", "a")).toBe(false);
  });

  it("does not accept an extension-prefixed name, so '*.ts' does not wrongly match 'a.tsx' and TypeScript-only filters keep excluding other files", () => {
    expect(matchGlob("*.ts", "a.tsx")).toBe(false);
  });

  it("does not accept a directory path with trailing characters, so 'src/a' does not wrongly match 'src/ab' and a file-specific rule does not cover its siblings", () => {
    expect(matchGlob("src/a", "src/ab")).toBe(false);
  });

  it("still matches an exact path, so a glob that equals its input keeps selecting that file", () => {
    expect(matchGlob("src/a.ts", "src/a.ts")).toBe(true);
  });

  it("rejects a glob with a stray line break after valid text, so a pattern read from a file with its newline is not silently cut short and applied", () => {
    expect(() => matchGlob("a\nb", "a")).toThrow("Failed to parse at index 1");
  });

  it("rejects a glob that starts with a line break, so an unreadable pattern is reported instead of quietly matching nothing", () => {
    expect(() => matchGlob("\n", "a")).toThrow("Failed to parse at index 0");
  });
});
