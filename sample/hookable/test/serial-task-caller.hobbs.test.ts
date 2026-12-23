import { describe, it, expect, vi } from "vitest";
import { serialTaskCaller } from "../src/utils.ts";

describe("serialTaskCaller", () => {
  it("returns nothing when no hooks are registered, so a hooked call with no listeners never hands the caller a promise it has to settle", () => {
    expect(serialTaskCaller([], [1, 2], "test")).toBeUndefined();
  });

  it("runs a single registered hook with the call arguments, so a listener receives the values it was called with", async () => {
    const hook = vi.fn();
    await serialTaskCaller([hook], [1, 2], "test");
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith(1, 2);
  });

  it("runs every registered hook in registration order, so earlier listeners finish before later ones see the call", async () => {
    const order: string[] = [];
    const first = vi.fn(() => {
      order.push("first");
    });
    const second = vi.fn(() => {
      order.push("second");
    });
    await serialTaskCaller([first, second], [], "test");
    expect(order).toEqual(["first", "second"]);
  });

  it("waits for an async hook to settle before running the next one, so hooks never overlap and race on shared state", async () => {
    const order: string[] = [];
    const slow = async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push("slow");
    };
    const next = vi.fn(() => {
      order.push("next");
    });
    await serialTaskCaller([slow, next], [], "test");
    expect(order).toEqual(["slow", "next"]);
  });

  it("creates a named debugger task only when there is a hook to run, so calls with no listeners add no tracing overhead", async () => {
    const target = console as unknown as { createTask?: unknown };
    const original = target.createTask;
    const createTask = vi.fn(() => ({ run: (fn: () => unknown) => fn() }));
    target.createTask = createTask;
    try {
      vi.resetModules();
      const fresh = await import("../src/utils.ts");

      fresh.serialTaskCaller([], [], "silent");
      expect(createTask).not.toHaveBeenCalled();

      await fresh.serialTaskCaller([vi.fn()], [], "heard");
      expect(createTask).toHaveBeenCalledWith("heard");
    } finally {
      target.createTask = original;
      vi.resetModules();
    }
  });
});
