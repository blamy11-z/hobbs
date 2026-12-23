import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hookable } from "../src/index.ts";

describe("addHooks", () => {
  let hooks: Hookable;

  beforeEach(() => {
    hooks = new Hookable();
  });

  it("removes every listener it added when the returned remover is called", async () => {
    const listener = vi.fn();
    const remove = hooks.addHooks({ hook: listener });

    remove();
    await hooks.callHook("hook");

    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps a callback registered by hand after the remover has run once and is run again", async () => {
    const listener = vi.fn();
    const remove = hooks.addHooks({ hook: listener });

    remove();
    hooks.hook("hook", listener);
    remove();
    await hooks.callHook("hook");

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps every callback registered by hand on each hook after the remover has run again", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const remove = hooks.addHooks({ first, second });

    remove();
    hooks.hook("first", first);
    hooks.hook("second", second);
    remove();
    await hooks.callHook("first");
    await hooks.callHook("second");

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("lets a teardown run twice without crashing when there were no callbacks to add", () => {
    const remove = hooks.addHooks({});

    remove();

    expect(() => remove()).not.toThrow();
  });
});
