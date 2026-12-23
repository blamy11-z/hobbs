import { describe, expect, test } from "vitest";
import { withoutTrailingSlash } from "../src";

describe("withoutTrailingSlash, queryParams: true, query or fragment without a path", () => {
  test("a query-only link like ?page=2 stays relative instead of jumping to the site root", () => {
    expect(withoutTrailingSlash("?page=2", true)).toBe("?page=2");
  });

  test("an in-page anchor like #top keeps pointing at the current page instead of the site root", () => {
    expect(withoutTrailingSlash("#top", true)).toBe("#top");
  });

  test("a bare # anchor is not rewritten to /# and sent to the site root", () => {
    expect(withoutTrailingSlash("#", true)).toBe("#");
  });
});
