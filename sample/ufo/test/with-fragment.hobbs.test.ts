import { describe, expect, test } from "vitest";
import { withFragment } from "../src";

describe("withFragment", () => {
  test("keeps an existing fragment when the new hash is empty, so a link's #section survives a no-op call", () => {
    expect(withFragment("https://test.com/docs#intro", "")).toBe(
      "https://test.com/docs#intro",
    );
  });

  test("keeps the query and existing fragment when the new hash is empty, so no query parameter is dropped", () => {
    expect(withFragment("https://test.com/search?q=a#top", "")).toBe(
      "https://test.com/search?q=a#top",
    );
  });

  test("returns a URL without a fragment unchanged when the new hash is empty, so plain URLs are not rewritten", () => {
    expect(withFragment("https://test.com/docs", "")).toBe(
      "https://test.com/docs",
    );
  });

  test("keeps an existing fragment when the new hash is a lone #, so a bare # does not wipe the anchor", () => {
    expect(withFragment("https://test.com/docs#intro", "#")).toBe(
      "https://test.com/docs#intro",
    );
  });

  test("keeps the input untouched when the hash is undefined, so a missing hash argument cannot crash or corrupt the URL", () => {
    expect(
      withFragment("https://test.com/docs#intro", undefined as unknown as string),
    ).toBe("https://test.com/docs#intro");
  });

  test("adds a fragment to a URL that has none, so a requested anchor actually appears in the link", () => {
    expect(withFragment("https://test.com/docs", "intro")).toBe(
      "https://test.com/docs#intro",
    );
  });

  test("replaces an existing fragment with the new hash, so navigating to another section does not keep the old anchor", () => {
    expect(withFragment("https://test.com/docs#intro", "usage")).toBe(
      "https://test.com/docs#usage",
    );
  });
});
