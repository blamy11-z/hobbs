import { describe, test, expect } from "vitest";
import { titleCase } from "../src";

describe("titleCase array input", () => {
  test("a caller passing a list of words still gets each word title-cased and joined with spaces", () => {
    expect(titleCase(["hello", "world"])).toBe("Hello World");
  });

  test("a caller passing a list with empty entries still gets no stray double spaces", () => {
    expect(titleCase(["hello", "", "world"])).toBe("Hello World");
  });
});

describe("titleCase normalize option", () => {
  test("a caller using normalize still gets the rest of each word lowercased, so shouting input reads as a normal title", () => {
    expect(titleCase("HELLO_world", { normalize: true })).toBe("Hello World");
  });

  test("a caller not using normalize still keeps an all-caps word as it was written", () => {
    expect(titleCase("HELLO_world")).toBe("HELLO World");
  });
});
