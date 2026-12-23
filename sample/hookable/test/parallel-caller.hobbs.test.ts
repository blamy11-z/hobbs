import { describe, it, expect, vi } from "vitest";
import { parallelCaller } from "../src/utils.ts";

describe("parallelCaller", () => {
  it("resolves to an array of every hook's result, so a caller reading the hooked call's return value gets the listener output instead of undefined", async () => {
    const result = parallelCaller([() => 1, () => 2]);
    expect(result).toBeInstanceOf(Promise);
    await expect(result).resolves.toEqual([1, 2]);
  });

  it("resolves to an empty array when no hooks are registered, so a caller iterating the results does not crash on undefined", async () => {
    await expect(parallelCaller([])).resolves.toEqual([]);
  });

  it("runs every registered hook, so a listener actually fires when the hooked call is made in parallel mode", async () => {
    const first = vi.fn();
    const second = vi.fn();
    await parallelCaller([first, second]);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("passes the call arguments to every hook, so a listener receives the values it was called with", async () => {
    const first = vi.fn();
    const second = vi.fn();
    await parallelCaller([first, second], [1, 2]);
    expect(first).toHaveBeenCalledWith(1, 2);
    expect(second).toHaveBeenCalledWith(1, 2);
  });

  it("runs hooks without arguments when none are given, so a call with no payload does not reject with a TypeError and leave listeners unrun", async () => {
    const hook = vi.fn();
    await expect(parallelCaller([hook])).resolves.toEqual([undefined]);
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith();
  });

  it("keeps results in hook registration order even when an earlier async hook finishes last, so a caller can match each result to the listener that produced it", async () => {
    const slow = async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return "slow";
    };
    const fast = () => "fast";
    await expect(parallelCaller([slow, fast], [])).resolves.toEqual(["slow", "fast"]);
  });

  it("waits for async hooks to settle before resolving, so a caller awaiting the hooked call sees every listener's finished result", async () => {
    const done: string[] = [];
    const slow = async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      done.push("slow");
      return "slow";
    };
    const fast = () => {
      done.push("fast");
      return "fast";
    };
    const results = await parallelCaller([slow, fast], []);
    expect(done).toEqual(["fast", "slow"]);
    expect(results).toEqual(["slow", "fast"]);
  });

  it("rejects when any hook rejects, so a failing listener is not silently swallowed by the hooked call", async () => {
    const failing = async () => {
      throw new Error("listener failed");
    };
    await expect(parallelCaller([() => 1, failing])).rejects.toThrow("listener failed");
  });
});
