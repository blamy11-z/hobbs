import { describe, it, expect } from "vitest";
import { Hookable } from "../src/index.ts";

describe("Hookable.hook", () => {
  it("returns a callable unsubscribe when the hook name is empty, so cleanup code never throws a TypeError", () => {
    const hooks = new Hookable();
    const off = hooks.hook("", () => {});
    expect(typeof off).toBe("function");
    expect(() => off()).not.toThrow();
  });

  it("returns a callable unsubscribe when the callback is not a function, so cleanup code never throws a TypeError", () => {
    const hooks = new Hookable();
    const off = hooks.hook("user:created", "not a function" as any);
    expect(typeof off).toBe("function");
    expect(() => off()).not.toThrow();
  });

  it("keeps the name of a named callback, so stack traces still show the function the user wrote", () => {
    const hooks = new Hookable();
    function auditLogger() {}
    hooks.hook("user:created", auditLogger);
    expect(auditLogger.name).toBe("auditLogger");
  });

  it("gives an unnamed callback the hook's debug name, so it shows up as _user_created_hook_cb in traces", () => {
    const hooks = new Hookable();
    const unnamed = [() => {}][0];
    expect(unnamed.name).toBe("");
    hooks.hook("user:created", unnamed);
    expect(unnamed.name).toBe("_user_created_hook_cb");
  });
});
