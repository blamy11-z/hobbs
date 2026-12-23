import { describe, it, expect, vi } from "vitest";
import { Hookable } from "../src/index.ts";

describe("Hookable.hookOnce", () => {
  it("returns a function to cancel the once-hook, so a user who unsubscribes before the event never gets the callback", async () => {
    const hooks = new Hookable();
    const callback = vi.fn();
    const off = hooks.hookOnce("user:created", callback);
    expect(typeof off).toBe("function");
    off();
    await hooks.callHook("user:created");
    expect(callback).not.toBeCalled();
  });

  it("returns a callable cancel function after the callback has already run, so cleanup code never throws a TypeError", async () => {
    const hooks = new Hookable();
    const off = hooks.hookOnce("user:created", () => {});
    await hooks.callHook("user:created");
    expect(() => off()).not.toThrow();
  });

  it("runs the callback on the first event and not on later ones, so a one-time welcome email is not sent twice", async () => {
    const hooks = new Hookable();
    const callback = vi.fn();
    hooks.hookOnce("user:created", callback);
    await hooks.callHook("user:created");
    await hooks.callHook("user:created");
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("passes the event arguments to the callback, so the listener still receives the user it was told about", async () => {
    const hooks = new Hookable();
    const callback = vi.fn();
    hooks.hookOnce("user:created", callback);
    await hooks.callHook("user:created", "alice", 42);
    expect(callback).toHaveBeenCalledWith("alice", 42);
  });

  it("leaves other listeners on the same hook active, so cancelling or firing one once-listener does not silence the rest", async () => {
    const hooks = new Hookable();
    const once = vi.fn();
    const always = vi.fn();
    const off = hooks.hookOnce("user:created", once);
    hooks.hook("user:created", always);
    off();
    await hooks.callHook("user:created");
    await hooks.callHook("user:created");
    expect(once).not.toBeCalled();
    expect(always).toHaveBeenCalledTimes(2);
  });
});
