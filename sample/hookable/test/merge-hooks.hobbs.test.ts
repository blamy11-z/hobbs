import { describe, it, expect, vi } from "vitest";
import { Hookable, mergeHooks } from "../src/index.ts";

describe("mergeHooks", () => {
  it("keeps an earlier hook for a shared key so a plugin's handler still runs after another plugin adds the same hook name", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const merged = mergeHooks<any>({ foo: first }, { foo: second });

    await merged.foo();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("runs every hook registered under one key, so a third plugin's handler is never silently dropped", async () => {
    const a = vi.fn();
    const b = vi.fn();
    const c = vi.fn();
    const merged = mergeHooks<any>({ foo: a }, { foo: b }, { foo: c });

    await merged.foo();

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(c).toHaveBeenCalledTimes(1);
  });

  it("accumulates hooks for nested keys flattened from different sources, so an `a:b` handler from one plugin and a nested `a: { b }` handler from another both run", async () => {
    const flat = vi.fn();
    const nested = vi.fn();
    const merged = mergeHooks<any>({ "a:b": flat }, { a: { b: nested } });

    await merged["a:b"]();

    expect(flat).toHaveBeenCalledTimes(1);
    expect(nested).toHaveBeenCalledTimes(1);
  });

  it("gives every merged key a callable function, so calling a hook that was merged in does not throw a TypeError", () => {
    const handler = vi.fn();
    const merged = mergeHooks<any>({ foo: handler });

    expect(typeof merged.foo).toBe("function");
    expect(() => merged.foo()).not.toThrow();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("passes the call arguments to every accumulated hook, so each plugin receives the event payload it was written for", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const merged = mergeHooks<any>({ foo: first }, { foo: second });

    await merged.foo("payload", 42);

    expect(first).toHaveBeenCalledWith("payload", 42);
    expect(second).toHaveBeenCalledWith("payload", 42);
  });

  it("registers a merged set on Hookable so callHook runs every plugin's handler for that name", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const hooks = new Hookable();

    hooks.addHooks(mergeHooks<any>({ foo: first }, { foo: second }));
    await hooks.callHook("foo");

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
