import { describe, expect, test } from "vitest";
import { parseURL } from "../src";

describe("parseURL defaultProto", () => {
  test("applying defaultProto to a schemeless host keeps the host and path readable as a URL", () => {
    expect(parseURL("example.com/path", "https://")).toMatchObject({
      protocol: "https:",
      host: "example.com",
      pathname: "/path",
    });
  });

  test("returning a parsed URL instead of a TypeError for schemeless input with defaultProto keeps links built from bare hosts working", () => {
    expect(() => parseURL("example.com/path", "https://")).not.toThrow();
    expect(parseURL("example.com/path", "https://").host).toBe("example.com");
  });

  test("leaving input that already has a scheme untouched by defaultProto keeps its own protocol", () => {
    expect(parseURL("http://example.com/path", "https://")).toMatchObject({
      protocol: "http:",
      host: "example.com",
      pathname: "/path",
    });
  });

  test("treating schemeless input as a bare path without defaultProto stops a bare host from becoming an absolute URL", () => {
    const result = parseURL("example.com/path");
    expect(result.protocol).toBeFalsy();
    expect(result.host).toBeFalsy();
    expect(result.pathname).toBe("example.com/path");
  });
});
