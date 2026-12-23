import { describe, expect, it } from "vitest";

import { parse } from "../src";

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
