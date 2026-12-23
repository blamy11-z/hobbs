import { afterEach, describe, expect, it, vi } from "vitest";

type ConsoleWithCreateTask = { createTask?: unknown };

async function loadWithNativeCreateTask() {
  const run = vi.fn((fn: () => any) => fn());
  const createTask = vi.fn((_name?: string) => ({ run }));
  (console as unknown as ConsoleWithCreateTask).createTask = createTask;
  vi.resetModules();
  const utils = await import("../src/utils.ts");
  return { utils, createTask, run };
}

describe("hook task callers with native console.createTask", () => {
  afterEach(() => {
    delete (console as unknown as ConsoleWithCreateTask).createTask;
    vi.resetModules();
  });

  it("keeps DevTools async stack traces for serial hooks by creating the task through native console.createTask", async () => {
    const { utils, createTask, run } = await loadWithNativeCreateTask();
    const hook = vi.fn(() => "ok");
    utils.serialTaskCaller([hook], [], "hook");
    expect(createTask).toHaveBeenCalledWith("hook");
    expect(run).toHaveBeenCalled();
    expect(hook).toHaveBeenCalled();
  });

  it("keeps DevTools async stack traces for parallel hooks by creating the task through native console.createTask", async () => {
    const { utils, createTask, run } = await loadWithNativeCreateTask();
    const hook = vi.fn(() => "ok");
    utils.parallelTaskCaller([hook], [], "hook");
    expect(createTask).toHaveBeenCalledWith("hook");
    expect(run).toHaveBeenCalled();
    expect(hook).toHaveBeenCalled();
  });

  it("does not crash serial hook calls with a TypeError when native console.createTask exists, so callers still get their hook run", async () => {
    const { utils } = await loadWithNativeCreateTask();
    const hook = vi.fn(() => "ok");
    expect(() => utils.serialTaskCaller([hook], [], "hook")).not.toThrow();
    expect(hook).toHaveBeenCalled();
  });

  it("does not crash parallel hook calls with a TypeError when native console.createTask exists, so callers still get their hook run", async () => {
    const { utils } = await loadWithNativeCreateTask();
    const hook = vi.fn(() => "ok");
    expect(() => utils.parallelTaskCaller([hook], [], "hook")).not.toThrow();
    expect(hook).toHaveBeenCalled();
  });
});
