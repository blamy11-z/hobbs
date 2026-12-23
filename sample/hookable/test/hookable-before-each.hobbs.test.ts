import { describe, it, expect, vi } from "vitest";
import { Hookable } from "../src/index.ts";

describe("Hookable.beforeEach unsubscribe", () => {
  it("keeps a still-registered before-each hook running when an already removed hook is unsubscribed again", async () => {
    const hooks = new Hookable();
    const removed = vi.fn();
    const kept = vi.fn();
    const unsubscribeRemoved = hooks.beforeEach(removed);
    hooks.beforeEach(kept);

    unsubscribeRemoved();
    unsubscribeRemoved();
    await hooks.callHook("hook");

    expect(kept).toHaveBeenCalledTimes(1);
  });

  it("stops running a before-each hook after its unsubscribe function is called", async () => {
    const hooks = new Hookable();
    const removed = vi.fn();
    const unsubscribeRemoved = hooks.beforeEach(removed);

    unsubscribeRemoved();
    await hooks.callHook("hook");

    expect(removed).not.toHaveBeenCalled();
  });

  it("keeps every other before-each hook running after a repeated unsubscribe of one of several hooks", async () => {
    const hooks = new Hookable();
    const first = vi.fn();
    const second = vi.fn();
    const third = vi.fn();
    const unsubscribeFirst = hooks.beforeEach(first);
    hooks.beforeEach(second);
    hooks.beforeEach(third);

    unsubscribeFirst();
    unsubscribeFirst();
    await hooks.callHook("hook");

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(third).toHaveBeenCalledTimes(1);
  });
});
