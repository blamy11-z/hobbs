import { afterAll, beforeAll, describe, it, beforeEach, expect, vi } from "vitest";
import { createDebugger, Hookable } from "../src/index.ts";

const consoleMethods = ["time", "timeEnd", "timeLog", "groupCollapsed", "groupEnd"] as const;

describe("createDebugger", () => {
  let hooks: Hookable;

  beforeAll(() => {
    for (const l of consoleMethods) {
      console[l] = vi.fn();
    }
  });
  beforeEach(() => {
    hooks = new Hookable();
    vi.clearAllMocks();
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("should give a re-entered hook its own timer label so overlapping timings do not collide", async () => {
    createDebugger(hooks);
    let nested = false;
    hooks.hook("hook", async () => {
      if (!nested) {
        nested = true;
        await hooks.callHook("hook");
      }
    });
    await hooks.callHook("hook");
    expect(console.time).toHaveBeenNthCalledWith(1, "hook");
    expect(console.time).toHaveBeenNthCalledWith(2, "hook\0");
  });

  it("should not print timer end, log or group output for hooks that `filter` excludes", async () => {
    createDebugger(hooks, { filter: (name) => name === "other:hook", inspect: true, group: true });
    await hooks.callHook("hook");
    expect(console.timeEnd).not.toBeCalled();
    expect(console.timeLog).not.toBeCalled();
    expect(console.groupCollapsed).not.toBeCalled();
    expect(console.groupEnd).not.toBeCalled();
  });

  it("should still print hook timing when `filter` is explicitly undefined so the debugger does not crash or go silent", async () => {
    createDebugger(hooks, { filter: undefined, inspect: true });
    await hooks.callHook("hook");
    expect(console.time).toBeCalledWith("hook");
    expect(console.timeLog).toBeCalledWith("hook", []);
  });

  it("should stop all timing and group output after `close` so a closed debugger does not keep logging hook calls", async () => {
    const debug = createDebugger(hooks, { inspect: true, group: true });
    debug.close();
    await hooks.callHook("hook");
    for (const l of consoleMethods) {
      expect(console[l]).not.toBeCalled();
    }
  });

  it("should not print hook end timing after `close` so the console is not flooded by a debugger the user already stopped", async () => {
    const debug = createDebugger(hooks);
    await hooks.callHook("hook");
    expect(console.timeEnd).toBeCalledTimes(1);
    debug.close();
    vi.clearAllMocks();
    await hooks.callHook("hook");
    expect(console.timeEnd).not.toBeCalled();
    expect(console.timeLog).not.toBeCalled();
  });
});
