import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hookable, HookableCore } from "../src/index.ts";

describe("removeHook with a callback that was never registered", () => {
  let hooks: Hookable;

  beforeEach(() => {
    hooks = new Hookable();
  });

  it("keeps the only registered listener firing after a stranger callback is removed from its hook", async () => {
    const registered = vi.fn();
    hooks.hook("hook", registered);

    hooks.removeHook("hook", vi.fn());
    await hooks.callHook("hook");

    expect(registered).toHaveBeenCalledTimes(1);
  });

  it("keeps the most recently added listener firing when a stranger callback is removed", async () => {
    const first = vi.fn();
    const last = vi.fn();
    hooks.hook("hook", first);
    hooks.hook("hook", last);

    hooks.removeHook("hook", vi.fn());
    await hooks.callHook("hook");

    expect(first).toHaveBeenCalledTimes(1);
    expect(last).toHaveBeenCalledTimes(1);
  });

  it("keeps every listener on a hook with several listeners when a stranger callback is removed", async () => {
    const listeners = [vi.fn(), vi.fn(), vi.fn()];
    for (const listener of listeners) {
      hooks.hook("hook", listener);
    }

    hooks.removeHook("hook", vi.fn());
    await hooks.callHook("hook");

    for (const listener of listeners) {
      expect(listener).toHaveBeenCalledTimes(1);
    }
  });

  it("keeps a stranger removal from dropping listeners on the hook for later calls", async () => {
    const registered = vi.fn();
    hooks.hook("hook", registered);

    hooks.removeHook("hook", vi.fn());
    await hooks.callHook("hook");
    await hooks.callHook("hook");

    expect(registered).toHaveBeenCalledTimes(2);
  });

  it("still stops a registered listener from firing once it is removed", async () => {
    const registered = vi.fn();
    const other = vi.fn();
    hooks.hook("hook", registered);
    hooks.hook("hook", other);

    hooks.removeHook("hook", registered);
    await hooks.callHook("hook");

    expect(registered).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(1);
  });
});

describe("HookableCore removeHook with a callback that was never registered", () => {
  let hooks: HookableCore;

  beforeEach(() => {
    hooks = new HookableCore();
  });

  it("keeps your only listener firing when you remove a callback you never registered", async () => {
    const registered = vi.fn();
    hooks.hook("hook", registered);

    hooks.removeHook("hook", vi.fn());
    await hooks.callHook("hook");

    expect(registered).toHaveBeenCalledTimes(1);
  });

  it("keeps your most recently added listener firing when you remove a callback you never registered", async () => {
    const first = vi.fn();
    const last = vi.fn();
    hooks.hook("hook", first);
    hooks.hook("hook", last);

    hooks.removeHook("hook", vi.fn());
    await hooks.callHook("hook");

    expect(first).toHaveBeenCalledTimes(1);
    expect(last).toHaveBeenCalledTimes(1);
  });
});
