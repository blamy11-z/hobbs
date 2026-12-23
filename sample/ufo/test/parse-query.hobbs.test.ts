import { describe, expect, test } from "vitest";
import { parseQuery } from "../src";

describe("parseQuery prototype-pollution keys", () => {
  test("a query string with a constructor key does not add a constructor property to the result", () => {
    const result = parseQuery("constructor=x");
    expect(Object.keys(result)).toEqual([]);
  });

  test("a query string with a __proto__ key does not add a __proto__ property to the result", () => {
    const result = parseQuery("__proto__=x");
    expect(Object.keys(result)).toEqual([]);
  });

  test("a percent-encoded __proto__ key is dropped just like the plain one", () => {
    const result = parseQuery("%5F%5Fproto%5F%5F=x");
    expect(Object.keys(result)).toEqual([]);
  });

  test("a leading ? with a constructor key still drops only that key and keeps the other parameters", () => {
    const result = parseQuery("?a=1&constructor=x&b=2");
    expect(Object.keys(result)).toEqual(["a", "b"]);
    expect(result.a).toBe("1");
    expect(result.b).toBe("2");
  });

  test("a constructor key repeated in the query is still dropped, so a later value cannot overwrite the parsed object", () => {
    const result = parseQuery("constructor=x&constructor=y&c=3");
    expect(Object.keys(result)).toEqual(["c"]);
    expect(result.c).toBe("3");
  });
});
