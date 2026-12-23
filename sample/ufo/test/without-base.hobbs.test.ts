import { describe, expect, test } from "vitest";
import { withoutBase } from "../src";

describe("withoutBase empty base", () => {
  const tests = [
    {
      name: "a root base leaves a protocol-relative path untouched instead of rewriting it into a path",
      base: "/",
      input: "//evil.com",
      out: "//evil.com",
    },
    {
      name: "an empty base leaves a protocol-relative path untouched instead of rewriting it into a path",
      base: "",
      input: "//evil.com",
      out: "//evil.com",
    },
    {
      name: "an empty base leaves a query-only URL untouched instead of prefixing it with a slash",
      base: "",
      input: "?query=1",
      out: "?query=1",
    },
    {
      name: "a root base leaves a query-only URL untouched instead of prefixing it with a slash",
      base: "/",
      input: "?query=1",
      out: "?query=1",
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(withoutBase(t.input, t.base)).toBe(t.out);
    });
  }
});
