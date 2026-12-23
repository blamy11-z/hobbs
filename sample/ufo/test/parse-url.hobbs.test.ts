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

describe("parseURL protocol-relative flag", () => {
  const flagValues = (parsed: object) =>
    Object.getOwnPropertySymbols(parsed).map(
      (key) => (parsed as Record<symbol, unknown>)[key],
    );

  test("marking an absolute URL as not protocol-relative keeps code that branches on it from treating https links as scheme-less", () => {
    expect(flagValues(parseURL("https://example.com/path"))).toEqual([false]);
  });

  test("marking a //host URL as protocol-relative keeps code that branches on it from treating network-path links as absolute", () => {
    expect(flagValues(parseURL("//example.com/path"))).toEqual([true]);
  });

  test("reporting the flag as a strict boolean keeps absolute and protocol-relative inputs distinguishable by any truthiness check", () => {
    const absolute = flagValues(parseURL("http://example.com"));
    const relative = flagValues(parseURL("//example.com"));
    expect(absolute.every((v) => typeof v === "boolean")).toBe(true);
    expect(relative.every((v) => typeof v === "boolean")).toBe(true);
    expect(absolute[0] === true).toBe(false);
    expect(relative[0] === true).toBe(true);
  });
});
