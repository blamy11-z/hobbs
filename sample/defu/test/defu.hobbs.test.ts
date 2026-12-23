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

describe("defu nested base objects without a plain-object default", () => {
  it("should keep a nested object's null and undefined fields when no default exists at that key", () => {
    const result = defu({ a: { x: null, y: undefined, z: 1 } }, {});
    expect(result).toStrictEqual({ a: { x: null, y: undefined, z: 1 } });
  });

  it("should keep a nested object's null fields when the default at that key is a number", () => {
    const result = defu({ a: { x: null, z: 1 } }, { a: 123 });
    expect(result).toStrictEqual({ a: { x: null, z: 1 } });
  });

  it("should keep a nested object's null fields when the default at that key is an array", () => {
    const result = defu({ a: { x: null, z: 1 } }, { a: ["d"] });
    expect(result).toStrictEqual({ a: { x: null, z: 1 } });
  });

  it("should keep a nested object's own __proto__ key when no default exists at that key", () => {
    const result = defu({ a: JSON.parse('{"__proto__":{"b":1},"keep":2}') }, {});
    expect(Object.keys(result.a)).toEqual(["__proto__", "keep"]);
    expect(result.a.keep).toBe(2);
  });

  it("should keep a nested object's own constructor key when the default at that key is a number", () => {
    const result = defu({ a: JSON.parse('{"constructor":"kept","z":1}') }, { a: 123 });
    expect(result.a.constructor).toBe("kept");
    expect(Object.keys(result.a)).toEqual(["constructor", "z"]);
  });
});
