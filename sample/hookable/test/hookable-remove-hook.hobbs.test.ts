import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hookable } from "../src/index.ts";

describe("removeHook", () => {
  let hooks: Hookable;

  beforeEach(() => {
    hooks = new Hookable();
  });

  it("keeps a listener on the same hook when removing a callback that was never registered", async () => {
    const registered = vi.fn();
    const notRegistered = vi.fn();
    hooks.hook("hook", registered);

    hooks.removeHook("hook", notRegistered);
    await hooks.callHook("hook");

    expect(registered).toHaveBeenCalledTimes(1);
    expect(notRegistered).not.toHaveBeenCalled();
  });

  it("keeps every other listener on the same hook when removing a callback that was never registered", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const notRegistered = vi.fn();
    hooks.hook("hook", first);
    hooks.hook("hook", second);

    hooks.removeHook("hook", notRegistered);
    await hooks.callHook("hook");

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("does not unhook the last registered listener when a stranger callback is removed from it", async () => {
    const registered = vi.fn();
    hooks.hook("hook", registered);

    hooks.removeHook("hook", vi.fn());
    hooks.removeHook("hook", vi.fn());
    await hooks.callHook("hook");

    expect(registered).toHaveBeenCalledTimes(1);
  });
});
