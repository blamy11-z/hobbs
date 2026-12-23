import { it, describe, expect } from "vitest";
import { defu } from "../src/defu";

describe("defu defaults that are not plain objects", () => {
  it("should not leak array indexes from array defaults into the merged config", () => {
    expect(defu({ a: 1 }, ["x", "y"])).toEqual({ a: 1 });
  });

  it("should not leak characters of string defaults into the merged config", () => {
    expect(defu({ a: 1 }, "ab")).toEqual({ a: 1 });
  });

  it("should not copy own fields of a class instance used as defaults", () => {
    class Settings {
      secret = "from-class";
    }
    expect(defu({ a: 1 }, new Settings())).toEqual({ a: 1 });
  });
});

describe("defu prototype pollution guards", () => {
  it("should keep the result's prototype when the base object has an own __proto__ key", () => {
    const malicious = JSON.parse('{"__proto__":{"polluted":true}}');
    const result = defu(malicious, { a: 1 });

    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.keys(result)).toEqual(["a"]);
    expect((result as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("should not copy an own constructor key from the base object into the result", () => {
    const base = JSON.parse('{"constructor":"hijacked"}');
    expect(defu(base, { a: 1 })).toEqual({ a: 1 });
  });

  it("should not let a nested own __proto__ key in the base object pollute the merged config", () => {
    const base = { nested: JSON.parse('{"__proto__":{"polluted":true}}') };
    const result = defu(base, { nested: { b: 1 } });

    expect(Object.getPrototypeOf(result.nested)).toBe(Object.prototype);
    expect(Object.keys(result.nested)).toEqual(["b"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
