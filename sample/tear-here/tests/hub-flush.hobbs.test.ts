import { describe, it, expect, vi } from 'vitest';
import { Hub, type Store } from '../shared/parcel.ts';

describe('flushing without a store', () => {
  it('does not log a save failure for each parcel, so a person without storage sees no false errors', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const hub = new Hub(null);
      const p = await hub.create('Mom', 'Anna');
      hub.addLayer(p, 'Anna', {}, 'hi');
      await hub.flush();
      expect(err).not.toHaveBeenCalled();
    } finally {
      err.mockRestore();
    }
  });
});

describe('flushing with a store', () => {
  it('does not rewrite a parcel that was already saved, so a person is not re-uploaded on every flush', async () => {
    const writes: string[] = [];
    const store: Store = { get: async () => null, set: async (k) => void writes.push(k) };
    const hub = new Hub(store);
    const p = await hub.create('Mom', 'Anna');
    await hub.flush();
    expect(writes).toContain('p/' + p.id);
    const afterFirst = writes.length;
    await hub.flush();
    expect(writes.length).toBe(afterFirst);
  });
});
