import { describe, it, expect, vi } from "vitest";
import { serialCaller } from "../src/utils.ts";

describe("serialCaller", () => {
  it("returns a promise even when no hooks are registered, so a caller awaiting the hooked call never receives undefined instead of a settled promise", async () => {
    const result = serialCaller([]);
    expect(result).toBeInstanceOf(Promise);
    await expect(result).resolves.toBeUndefined();
  });

  it("runs a single registered hook, so a listener actually fires when the hooked call is made", async () => {
    const hook = vi.fn();
    await serialCaller([hook]);
    expect(hook).toHaveBeenCalledTimes(1);
  });

  it("passes the call arguments to every hook, so a listener receives the values it was called with", async () => {
    const hook = vi.fn();
    await serialCaller([hook], [1, 2]);
    expect(hook).toHaveBeenCalledWith(1, 2);
  });

  it("runs hooks without arguments when none are given, so a call with no payload does not reject with a TypeError and leave listeners unrun", async () => {
    const hook = vi.fn();
    await expect(serialCaller([hook])).resolves.toBeUndefined();
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith();
  });

  it("runs every hook in registration order, so earlier listeners finish before later ones see the call", async () => {
    const order: string[] = [];
    const first = vi.fn(() => {
      order.push("first");
    });
    const second = vi.fn(() => {
      order.push("second");
    });
    await serialCaller([first, second], []);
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
    await serialCaller([slow, next], []);
    expect(order).toEqual(["slow", "next"]);
  });

  it("resolves only after every hook has finished, so a caller awaiting the hooked call can rely on all listeners having completed", async () => {
    const done: string[] = [];
    const slow = async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      done.push("slow");
    };
    const fast = () => {
      done.push("fast");
    };
    await serialCaller([slow, fast], []);
    expect(done).toEqual(["slow", "fast"]);
  });
});
