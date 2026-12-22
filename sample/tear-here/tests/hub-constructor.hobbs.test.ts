import { describe, it, expect, vi, afterEach } from 'vitest';
import { Hub, type Store } from '../shared/parcel.ts';

const memStore = () => {
  const m = new Map<string, unknown>();
  const s: Store & { m: Map<string, unknown> } = { m, get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  return s;
};

describe('hub save timing from the constructor', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes a changed parcel after exactly 1500 ms, so a burst of wraps is saved once and never early', async () => {
    vi.useFakeTimers();
    const store = memStore();
    const set = vi.spyOn(store, 'set');
    const hub = new Hub(store);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'first');
    hub.addLayer(p, 'Leo', {}, 'second');
    const before = set.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1499);
    expect(set.mock.calls.length).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(set.mock.calls.length).toBeGreaterThan(before);
  });

  it('honours a custom save delay passed as the third argument, so a caller who asks for faster saves gets them', async () => {
    vi.useFakeTimers();
    const store = memStore();
    const set = vi.spyOn(store, 'set');
    const hub = new Hub(store, Date.now, 300);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'note');
    const before = set.mock.calls.length;
    await vi.advanceTimersByTimeAsync(299);
    expect(set.mock.calls.length).toBe(before);
    await vi.advanceTimersByTimeAsync(1);
    expect(set.mock.calls.length).toBeGreaterThan(before);
  });
});
