import { describe, expect, it, vi } from "vitest";

import { resolve } from "../src";

describe("resolve outside Node, where process is not defined", () => {
  it("still anchors a relative path at '/' instead of throwing, so a browser or worker caller does not crash on a relative path", () => {
    vi.stubGlobal("process", undefined);
    try {
      expect(resolve("a")).toBe("/a");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns '/' for a call with no segments, so the root is not replaced by undefined when no process is available", () => {
    vi.stubGlobal("process", undefined);
    try {
      expect(resolve()).toBe("/");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("joins several relative segments under '/', so a path built outside Node is not turned into 'undefined/a/b'", () => {
    vi.stubGlobal("process", undefined);
    try {
      expect(resolve("a", "b")).toBe("/a/b");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("resolve when process exists but process.cwd is not a function", () => {
  it("falls back to '/' for a relative path, so a runtime that hides cwd does not yield a path of 'undefined'", () => {
    vi.stubGlobal("process", { cwd: undefined });
    try {
      expect(resolve("a")).toBe("/a");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
