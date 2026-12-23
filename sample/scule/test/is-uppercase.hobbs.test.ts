import { describe, test, expect } from "vitest";
import { isUppercase } from "../src";

describe("isUppercase", () => {
  test.each([
    ["0"],
    ["5"],
    ["9"],
  ])("digit %s is undefined, so a digit is never reported as an uppercase letter", (input) => {
    expect(isUppercase(input)).toBeUndefined();
  });

  test.each([
    ["A", true],
    ["Z", true],
    ["a", false],
    ["z", false],
  ])("letter %s => %s, so case detection still works for letters", (input, expected) => {
    expect(isUppercase(input)).toBe(expected);
  });
});
