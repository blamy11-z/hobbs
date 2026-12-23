import { describe, it, expect, vi } from "vitest";
import { Hookable } from "../src/index.ts";

describe("Hookable.afterEach unsubscribe", () => {
  it("stops running an after-each hook on later hook calls after its unsubscribe function is called", async () => {
    const hooks = new Hookable();
    const after = vi.fn();
    const unsubscribe = hooks.afterEach(after);

    await hooks.callHook("hook");
    unsubscribe();
    await hooks.callHook("hook");

    expect(after).toHaveBeenCalledTimes(1);
  });

  it("keeps every other after-each hook running when one of several hooks is unsubscribed", async () => {
    const hooks = new Hookable();
    const first = vi.fn();
    const second = vi.fn();
    const third = vi.fn();
    hooks.afterEach(first);
    const unsubscribeSecond = hooks.afterEach(second);
    hooks.afterEach(third);

    unsubscribeSecond();
    await hooks.callHook("hook");

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(third).toHaveBeenCalledTimes(1);
  });

  it("does not remove the last registered after-each hook when an already removed hook is unsubscribed again", async () => {
    const hooks = new Hookable();
    const removed = vi.fn();
    const kept = vi.fn();
    const unsubscribeRemoved = hooks.afterEach(removed);
    hooks.afterEach(kept);

    unsubscribeRemoved();
    unsubscribeRemoved();
    await hooks.callHook("hook");

    expect(removed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it("does not remove an after-each hook that was not unsubscribed when another hook's unsubscribe is called twice", async () => {
    const hooks = new Hookable();
    const first = vi.fn();
    const second = vi.fn();
    const unsubscribeFirst = hooks.afterEach(first);
    hooks.afterEach(second);

    unsubscribeFirst();
    unsubscribeFirst();
    await hooks.callHook("hook");

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
