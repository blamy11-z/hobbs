import { describe, it, expect, vi } from "vitest";
import { parse } from "../src";

describe("cookie.parse(str) value decoding without percent signs", () => {
  it("should keep plus signs literal so a value like a+b is not read as a space-separated form", () => {
    expect(parse("q=a+b")).toEqual({ q: "a+b" });
  });

  it("should keep a percent-free value unchanged so its characters reach the caller as written", () => {
    expect(parse("name=plain-Value_123.x~y")).toEqual({
      name: "plain-Value_123.x~y",
    });
  });

  it("should keep non-ASCII percent-free values intact so unicode cookies are not garbled", () => {
    expect(parse("city=Москва")).toEqual({ city: "Москва" });
  });

  it("should decode percent-encoded values so an encoded value reaches the caller in its original form", () => {
    expect(parse("greeting=hello%20world")).toEqual({ greeting: "hello world" });
  });

  it("should skip URL decoding for percent-free values so ordinary cookies cost no extra decoding work", () => {
    const decoder = vi.spyOn(globalThis, "decodeURIComponent");
    try {
      expect(parse("session=abc123; theme=dark")).toEqual({
        session: "abc123",
        theme: "dark",
      });
      expect(decoder).not.toHaveBeenCalled();
    } finally {
      decoder.mockRestore();
    }
  });
});
