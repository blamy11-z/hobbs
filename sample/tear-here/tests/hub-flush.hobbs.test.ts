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

  it('does not write an empty record for an id whose parcel is gone, so storage never holds a parcel that was never made', async () => {
    const writes: string[] = [];
    const store: Store = { get: async () => null, set: async (k) => void writes.push(k) };
    const hub = new Hub(store);
    (hub as any).dirty.add('ghost1');
    await hub.flush();
    expect(writes).not.toContain('p/ghost1');
  });

  it('reports a failed save with the parcel id and the error, so a lost save is visible in the console', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const boom = new Error('disk full');
      let down = false;
      const store: Store = {
        get: async () => null,
        set: async () => {
          if (down) throw boom;
        },
      };
      const hub = new Hub(store);
      const p = await hub.create('Mom', 'Anna');
      down = true;
      hub.addLayer(p, 'Anna', {}, 'hi');
      await hub.flush();
      expect(err).toHaveBeenCalledWith('save failed', p.id, boom);
    } finally {
      err.mockRestore();
    }
  });

  it('retries a parcel whose save failed on the next flush, so a letter is not lost after one storage hiccup', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      let down = false;
      const saved: string[] = [];
      const store: Store = {
        get: async () => null,
        set: async (k) => {
          if (down) throw new Error('down');
          saved.push(k);
        },
      };
      const hub = new Hub(store);
      const p = await hub.create('Mom', 'Anna');
      down = true;
      hub.addLayer(p, 'Anna', {}, 'hi');
      await hub.flush();
      down = false;
      saved.length = 0;
      await hub.flush();
      expect(saved).toEqual(['p/' + p.id]);
    } finally {
      err.mockRestore();
    }
  });
});

describe('flushing with no store leaves nothing waiting', () => {
  it('empties the list of parcels waiting to be saved, so a person without storage does not leave a backlog that grows with every letter', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'hi');
    expect(hub.dirty.size).toBeGreaterThan(0);
    await hub.flush();
    expect(hub.dirty.size).toBe(0);
  });
});
