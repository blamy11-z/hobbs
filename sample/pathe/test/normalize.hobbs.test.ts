import { describe, expect, it } from "vitest";

import { normalize } from "../src";

describe("normalize empty and collapsed input", () => {
  it("returns '.' for an empty string so a caller joining paths never gets an empty segment", () => {
    expect(normalize("")).toBe(".");
  });

  it("returns '.' when a relative path collapses to nothing, so the current directory is not lost", () => {
    expect(normalize("a/..")).toBe(".");
  });

  it("returns './' when a relative path with a trailing slash collapses to nothing, keeping the directory form", () => {
    expect(normalize("a/../")).toBe("./");
  });

  it("returns '/' when an absolute path collapses to nothing, so the root is not replaced by '.'", () => {
    expect(normalize("/a/..")).toBe("/");
  });

  it("keeps the trailing slash of a normalized directory path, so directories are not mistaken for files", () => {
    expect(normalize("a/b/")).toBe("a/b/");
  });

  it("returns '.' for an empty list from an untyped caller, so their program does not crash", () => {
    expect(normalize([] as unknown as string)).toBe(".");
  });
});
