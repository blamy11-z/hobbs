import { describe, it, expect } from "vitest";
import { splitSetCookieString } from "../src";

describe("splitSetCookieString comma without space", () => {
  it("should keep the first character of a cookie name that follows a comma with no space", () => {
    expect(splitSetCookieString("a=1,b=2")).toStrictEqual(["a=1", "b=2"]);
  });

  it("should keep the first character of every cookie in a comma-joined string with no spaces", () => {
    expect(splitSetCookieString("a=1,b=2,c=3")).toStrictEqual([
      "a=1",
      "b=2",
      "c=3",
    ]);
  });

  it("should keep the first character of a cookie with params that follows a comma with no space", () => {
    expect(splitSetCookieString("a=1;Path=/,b=2;Path=/")).toStrictEqual([
      "a=1;Path=/",
      "b=2;Path=/",
    ]);
  });

  it("should keep the first character of a cookie after an expires date joined by a comma with no space", () => {
    expect(
      splitSetCookieString("a=1;Expires=Wed, 21 Oct 2015 07:28:00 GMT,b=2"),
    ).toStrictEqual(["a=1;Expires=Wed, 21 Oct 2015 07:28:00 GMT", "b=2"]);
  });

  it("should keep the first character of a comma-joined cookie with no space when given in an array", () => {
    expect(splitSetCookieString(["a=1,b=2"])).toStrictEqual(["a=1", "b=2"]);
  });
});
