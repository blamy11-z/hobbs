import { describe, expect, test } from "vitest";
import { isScriptProtocol } from "../src";

describe("isScriptProtocol", () => {
  const tests = [
    {
      name: "an https protocol is not a script, so ordinary web links keep opening",
      input: "https:",
      out: false,
    },
    {
      name: "an http protocol is not a script, so plain http links are not blocked",
      input: "http:",
      out: false,
    },
    {
      name: "a mailto protocol is not a script, so email links keep working",
      input: "mailto:",
      out: false,
    },
    {
      name: "a file protocol is not a script, so local file links are not flagged as code",
      input: "file:",
      out: false,
    },
    {
      name: "a custom app protocol is not a script, so deep links into other apps are not blocked",
      input: "custom:",
      out: false,
    },
    {
      name: "a root-relative path is not a script, so internal links such as /docs are not blocked",
      input: "/docs",
      out: false,
    },
    {
      name: "an empty protocol is not a script, so an empty value does not block navigation",
      input: "",
      out: false,
    },
    {
      name: "a missing protocol is not a script, so calls without a protocol do not get flagged",
      input: undefined,
      out: false,
    },
  ];

  for (const t of tests) {
    test(t.name, () => {
      expect(isScriptProtocol(t.input)).toBe(t.out);
    });
  }
});
