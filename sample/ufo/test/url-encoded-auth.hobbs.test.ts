import { describe, expect, test } from "vitest";
import { $URL } from "../src";

describe("$URL encodedAuth", () => {
  test("a URL without credentials gives an empty string, so string callers do not receive undefined", () => {
    const value = new $URL("https://example.com/path").encodedAuth;
    expect(value).toBe("");
    expect(typeof value).toBe("string");
  });

  test("a relative URL without credentials gives an empty string, so string callers do not receive undefined", () => {
    expect(new $URL("/path?query=1").encodedAuth).toBe("");
  });

  test("a username and password are returned joined by a colon, so the credentials stay intact", () => {
    expect(new $URL("https://john:doe@example.com").encodedAuth).toBe("john:doe");
  });

  test("a username without a password is returned without a colon, so no empty password is sent", () => {
    expect(new $URL("https://john@example.com").encodedAuth).toBe("john");
  });
});
