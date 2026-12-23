import { describe, it, expect, vi } from "vitest";
import { Hookable } from "../src/index.ts";

const syncCaller = (hooks: any[]) => hooks.map((hook) => hook());

describe("Hookable.callHookWith", () => {
  it("gives a before-hook an event with the hook name and arguments when it is the only hook registered, so it can tell which call it is observing", () => {
    const hooks = new Hookable<{ test(a: number): void }>();
    const before = vi.fn();
    hooks.beforeEach(before);
    hooks.callHookWith(syncCaller, "test", [1]);
    expect(before).toHaveBeenCalledTimes(1);
    expect(before.mock.calls[0][0]).toMatchObject({ name: "test", args: [1] });
  });

  it("runs an after-hook when no before-hook is registered, so completion logic still sees every call", () => {
    const hooks = new Hookable<{ test(a: number): void }>();
    const after = vi.fn();
    hooks.afterEach(after);
    hooks.callHookWith(syncCaller, "test", [1]);
    expect(after).toHaveBeenCalledTimes(1);
    expect(after.mock.calls[0][0]).toMatchObject({ name: "test", args: [1] });
  });

  it("keeps after-hooks waiting until an async call settles, so cleanup never runs while the work is still in flight", async () => {
    const hooks = new Hookable();
    const order: string[] = [];
    hooks.afterEach(() => {
      order.push("after");
    });
    let finish!: () => void;
    const asyncCaller = () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      });
    const pending = hooks.callHookWith(asyncCaller, "test", []);
    expect(order).toEqual([]);
    finish();
    await pending;
    expect(order).toEqual(["after"]);
  });

  it("runs after-hooks once an async call resolves, so async hooks still receive the completion notice they depend on", async () => {
    const hooks = new Hookable();
    const after = vi.fn();
    hooks.afterEach(after);
    const asyncCaller = async (hooks: any[]) => Promise.all(hooks.map((hook) => hook()));
    await hooks.callHookWith(asyncCaller, "test", []);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it("resolves an async call with its own result when only a before-hook is registered, so a before-only logger cannot turn a successful request into a rejection", async () => {
    const hooks = new Hookable();
    const before = vi.fn();
    hooks.beforeEach(before);
    const asyncCaller = async () => "done";
    await expect(hooks.callHookWith(asyncCaller, "test", [])).resolves.toBe("done");
    expect(before).toHaveBeenCalledTimes(1);
  });
});
