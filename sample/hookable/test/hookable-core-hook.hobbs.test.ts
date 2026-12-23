import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hookable, HookableCore } from "../src/index.ts";

describe("hookable hook registration", () => {
  let hooks: Hookable;

  beforeEach(() => {
    hooks = new Hookable();
  });

  it("does not run a callback registered under an empty name, so stray empty-name hooks stay silent", async () => {
    const fn = vi.fn();
    hooks.hook("" as any, fn);
    await hooks.callHook("" as any);
    expect(fn).not.toBeCalled();
  });

  it("drops a non-function callback so a bad registration cannot crash later hook calls", async () => {
    const good = vi.fn();
    hooks.hook("hook", "not a function" as any);
    hooks.hook("hook", good);
    await hooks.callHook("hook");
    expect(good).toBeCalledTimes(1);
  });

  it("returns an unsubscribe function for an empty name, so cleanup code never throws a TypeError", () => {
    const unsubscribe = hooks.hook("" as any, vi.fn());
    expect(typeof unsubscribe).toBe("function");
    expect(() => unsubscribe()).not.toThrow();
  });

  it("returns an unsubscribe function for a non-function callback, so cleanup code never throws a TypeError", () => {
    const unsubscribe = hooks.hook("hook", "not a function" as any);
    expect(typeof unsubscribe).toBe("function");
    expect(() => unsubscribe()).not.toThrow();
  });

  it("returns an unsubscribe function for a valid hook that stops the callback from running again", async () => {
    const fn = vi.fn();
    const unsubscribe = hooks.hook("hook", fn);
    expect(typeof unsubscribe).toBe("function");
    await hooks.callHook("hook");
    expect(fn).toBeCalledTimes(1);
    unsubscribe();
    await hooks.callHook("hook");
    expect(fn).toBeCalledTimes(1);
  });
});

describe("core hookable hook registration", () => {
  let hooks: HookableCore;

  beforeEach(() => {
    hooks = new HookableCore();
  });

  it("ignores a callback registered under an empty name, so stray empty-name hooks stay silent", async () => {
    const fn = vi.fn();
    hooks.hook("" as any, fn);
    await hooks.callHook("" as any);
    expect(fn).not.toBeCalled();
  });

  it("drops a non-function callback, so a bad registration cannot crash later hook calls", async () => {
    const good = vi.fn();
    hooks.hook("hook", "not a function" as any);
    hooks.hook("hook", good);
    await hooks.callHook("hook");
    expect(good).toBeCalledTimes(1);
  });

  it("returns a callable unsubscribe for an empty name, so cleanup code never throws a TypeError", () => {
    const unsubscribe = hooks.hook("" as any, vi.fn());
    expect(() => unsubscribe()).not.toThrow();
  });

  it("returns a callable unsubscribe for a non-function callback, so cleanup code never throws a TypeError", () => {
    const unsubscribe = hooks.hook("hook", "not a function" as any);
    expect(() => unsubscribe()).not.toThrow();
  });
});

describe("hookable unsubscribe", () => {
  let hooks: Hookable;

  beforeEach(() => {
    hooks = new Hookable();
  });

  it("keeps the other listeners on a hook running when one of them unsubscribes, so closing one listener does not silence the rest", async () => {
    const closed = vi.fn();
    const kept = vi.fn();
    const unsubscribe = hooks.hook("hook", closed);
    hooks.hook("hook", kept);

    unsubscribe();
    await hooks.callHook("hook");

    expect(closed).not.toBeCalled();
    expect(kept).toBeCalledTimes(1);
  });
});

describe("core hookable unsubscribe", () => {
  let hooks: HookableCore;

  beforeEach(() => {
    hooks = new HookableCore();
  });

  it("stops a callback from running after its unsubscribe is called, so a closed listener cannot fire again", async () => {
    const fn = vi.fn();
    const unsubscribe = hooks.hook("hook", fn);

    await hooks.callHook("hook");
    unsubscribe();
    await hooks.callHook("hook");

    expect(fn).toBeCalledTimes(1);
  });

  it("keeps the other listeners on a hook running when one of them unsubscribes, so closing one listener does not silence the rest", async () => {
    const closed = vi.fn();
    const kept = vi.fn();
    const unsubscribe = hooks.hook("hook", closed);
    hooks.hook("hook", kept);

    unsubscribe();
    await hooks.callHook("hook");

    expect(closed).not.toBeCalled();
    expect(kept).toBeCalledTimes(1);
  });

  it("ignores a second unsubscribe call, so duplicate cleanup in teardown code cannot crash or remove other listeners", async () => {
    const closed = vi.fn();
    const kept = vi.fn();
    const unsubscribe = hooks.hook("hook", closed);
    hooks.hook("hook", kept);

    unsubscribe();
    expect(() => unsubscribe()).not.toThrow();
    await hooks.callHook("hook");

    expect(closed).not.toBeCalled();
    expect(kept).toBeCalledTimes(1);
  });
});
