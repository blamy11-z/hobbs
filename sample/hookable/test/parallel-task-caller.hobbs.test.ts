import { describe, it, expect, vi } from "vitest";
import { parallelTaskCaller } from "../src/utils.ts";

describe("parallelTaskCaller", () => {
  it("returns nothing when no hooks are registered, so a hooked call with no listeners never hands the caller a promise it has to settle", () => {
    expect(parallelTaskCaller([], [1, 2], "test")).toBeUndefined();
  });

  it("creates no named debugger task when no hooks are registered, so calls with no listeners add no tracing overhead", async () => {
    const target = console as unknown as { createTask?: unknown };
    const original = target.createTask;
    const createTask = vi.fn(() => ({ run: (fn: () => unknown) => fn() }));
    target.createTask = createTask;
    try {
      vi.resetModules();
      const fresh = await import("../src/utils.ts");

      fresh.parallelTaskCaller([], [], "silent");
      expect(createTask).not.toHaveBeenCalled();
    } finally {
      target.createTask = original;
      vi.resetModules();
    }
  });

  it("runs every registered hook with the call arguments, so each listener receives the values it was called with", async () => {
    const first = vi.fn();
    const second = vi.fn();
    await parallelTaskCaller([first, second], [1, 2], "test");
    expect(first).toHaveBeenCalledWith(1, 2);
    expect(second).toHaveBeenCalledWith(1, 2);
  });

  it("resolves only after every async hook settles, so the caller never continues while a listener is still working", async () => {
    const order: string[] = [];
    const slow = async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push("slow");
    };
    const fast = vi.fn(() => {
      order.push("fast");
    });
    await parallelTaskCaller([slow, fast], [], "test");
    expect(order).toEqual(["fast", "slow"]);
  });
});
