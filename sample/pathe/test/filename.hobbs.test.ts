import { describe, expect, it } from "vitest";

import { filename } from "../src/utils";

describe("filename extension stripping for one-character stems", () => {
  it("strips the extension from a one-character stem, so a.txt becomes a and a file list shows the bare name", () => {
    expect(filename("a.txt")).toBe("a");
  });

  it("strips the extension from a one-character stem inside a directory path, so /docs/b.md becomes b", () => {
    expect(filename("/docs/b.md")).toBe("b");
  });

  it("strips a trailing dot after a one-character stem, so a. becomes a instead of keeping the stray dot", () => {
    expect(filename("a.")).toBe("a");
  });

  it("keeps a leading-dot name whole, so .env is not cut down to an empty stem", () => {
    expect(filename(".env")).toBe(".env");
  });

  it("strips only the last extension of a multi-dot name, so archive.tar.gz becomes archive.tar", () => {
    expect(filename("archive.tar.gz")).toBe("archive.tar");
  });
});
