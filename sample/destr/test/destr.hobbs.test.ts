import { expect, it, describe } from "vitest";
import { destr } from "../src";

describe("destr quoted string shortcut", () => {
  it("keeps a quoted text with an inner quote as its inner content, so a quoted value like \"a\"b\" is not returned with its outer quotes", () => {
    expect(destr('"a"b"')).toBe('a"b');
  });

  it("returns an empty string for a lone quote, so a single quote character is not handed back as-is", () => {
    expect(destr('"')).toBe("");
  });

  it("returns text whose second character is a quote and whose last character is a quote whole, so x\"y\" is not cut down to a fragment", () => {
    expect(destr('x"y"')).toBe('x"y"');
  });

  it("returns text that ends with a quote but does not start with one whole, so abc\" keeps its first and last characters", () => {
    expect(destr('abc"')).toBe('abc"');
  });
});
