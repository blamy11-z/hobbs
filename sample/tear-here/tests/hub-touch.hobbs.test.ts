import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hub, type Store } from '../shared/parcel.ts';

const memStore = () => {
  const m = new Map<string, unknown>();
  const s: Store & { m: Map<string, unknown> } = { m, get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  return s;
};

const DELAY = 500;

describe('hub edits are saved', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('an edit reaches storage after the save delay, so a closed tab does not lose the note', async () => {
    const store = memStore();
    const hub = new Hub(store, () => 1000, DELAY);
    const p = await hub.create('Mom', 'Anna');
    await vi.advanceTimersByTimeAsync(DELAY);
    const set = vi.spyOn(store, 'set');
    hub.addLayer(p, 'Anna', {}, 'Love you');
    await vi.advanceTimersByTimeAsync(DELAY);
    expect(set).toHaveBeenCalled();
  });

  it('with no store, editing does not queue a save that goes nowhere', async () => {
    const hub = new Hub(null, () => 1000, DELAY);
    const p = await hub.create('Mom', 'Anna');
    const flush = vi.spyOn(hub, 'flush');
    hub.addLayer(p, 'Anna', {}, 'Love you');
    await vi.advanceTimersByTimeAsync(DELAY);
    expect(flush).not.toHaveBeenCalled();
  });

  it('a burst of edits is saved once, so typing does not rewrite the whole parcel on every keystroke', async () => {
    const store = memStore();
    const hub = new Hub(store, () => 1000, DELAY);
    const p = await hub.create('Mom', 'Anna');
    await vi.advanceTimersByTimeAsync(DELAY);
    const flush = vi.spyOn(hub, 'flush');
    hub.addLayer(p, 'Anna', {}, 'a');
    hub.addLayer(p, 'Anna', {}, 'b');
    hub.addLayer(p, 'Anna', {}, 'c');
    await vi.advanceTimersByTimeAsync(DELAY * 3);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('an edit made after a save is saved too, so later changes are not dropped', async () => {
    const store = memStore();
    const hub = new Hub(store, () => 1000, DELAY);
    const p = await hub.create('Mom', 'Anna');
    await vi.advanceTimersByTimeAsync(DELAY);
    const flush = vi.spyOn(hub, 'flush');
    hub.addLayer(p, 'Anna', {}, 'first');
    await vi.advanceTimersByTimeAsync(DELAY);
    hub.addLayer(p, 'Leo', {}, 'second');
    await vi.advanceTimersByTimeAsync(DELAY);
    expect(flush).toHaveBeenCalledTimes(2);
  });
});
