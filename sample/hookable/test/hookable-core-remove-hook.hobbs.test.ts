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

describe("HookableCore removeHook clears a hook once its last listener is removed", () => {
  let hooks: HookableCore;

  beforeEach(() => {
    hooks = new HookableCore();
  });

  it("clears the hook slot once its last listener is removed, so emptied hooks do not pile up in memory", () => {
    const listener = vi.fn();
    hooks.hook("hook", listener);

    hooks.removeHook("hook", listener);

    expect(hooks._hooks["hook"]).toBeUndefined();
  });

  it("keeps the hook slot while it still has a listener, so remaining listeners stay registered", () => {
    const first = vi.fn();
    const second = vi.fn();
    hooks.hook("hook", first);
    hooks.hook("hook", second);

    hooks.removeHook("hook", first);

    expect(hooks._hooks["hook"]).toEqual([second]);
  });

  it("clears only the emptied hook, so removing the last listener of one hook does not silence another hook", async () => {
    const emptied = vi.fn();
    const other = vi.fn();
    hooks.hook("emptied", emptied);
    hooks.hook("other", other);

    hooks.removeHook("emptied", emptied);
    await hooks.callHook("other");

    expect(other).toHaveBeenCalledTimes(1);
  });

  it("lets a cleared hook take a new listener that fires, so re-subscribing after removal still works", async () => {
    const old = vi.fn();
    const fresh = vi.fn();
    hooks.hook("hook", old);
    hooks.removeHook("hook", old);

    hooks.hook("hook", fresh);
    await hooks.callHook("hook");

    expect(old).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledTimes(1);
  });
});

describe("Hookable removeHook clears a hook once its last listener is removed", () => {
  let hooks: Hookable;

  beforeEach(() => {
    hooks = new Hookable();
  });

  it("clears the hook slot once its last listener is removed, so emptied hooks do not pile up in memory", () => {
    const listener = vi.fn();
    hooks.hook("hook", listener);

    hooks.removeHook("hook", listener);

    expect(hooks._hooks["hook"]).toBeUndefined();
  });
});
