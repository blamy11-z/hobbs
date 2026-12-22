import { describe, it, expect } from 'vitest';
import { Hub, type Store } from '../shared/parcel.ts';

const mapStore = (entries: Record<string, unknown> = {}) => {
  const m = new Map<string, unknown>(Object.entries(entries));
  const s: Store & { m: Map<string, unknown> } = { m, get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  return s;
};

describe('loading a parcel by id', () => {
  it('a parcel saved for its recipient still opens by id after a restart', async () => {
    const store = mapStore();
    const hub = new Hub(store, () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    await hub.flush();
    const fresh = new Hub(store);
    const again = await fresh.load(p.id);
    expect(again?.id).toBe(p.id);
    expect(again?.layers.map((l) => l.note)).toEqual(['inside note', 'outside note']);
  });

  it('an id nobody saved opens to nothing instead of crashing the lookup', async () => {
    const hub = new Hub(mapStore());
    await expect(hub.load('missing123')).resolves.toBeNull();
  });

  it('a saved record with no id is refused, so no parcel is cached under an undefined key', async () => {
    const hub = new Hub(mapStore({ 'p/noid1234': { openKey: 'k1', layers: [] } }));
    expect(await hub.load('noid1234')).toBeNull();
    expect(await hub.load('noid1234')).toBeNull();
  });

  it('a missing parcel is null, so a link to nothing reads as null in the page and in JSON', async () => {
    const hub = new Hub(mapStore());
    const found = await hub.load('gone12345');
    expect(found === null).toBe(true);
    expect(JSON.stringify({ found })).toBe('{"found":null}');
  });

  it('a parcel loaded from the store stays one object for every later load, so a page and a new request never hold different copies', async () => {
    const store = mapStore();
    const hub = new Hub(store, () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    await hub.flush();
    const fresh = new Hub(store);
    const first = await fresh.load(p.id);
    expect(await fresh.load(p.id)).toBe(first);
    expect(await fresh.loadByOpen(p.openKey)).toBe(first);
  });

  it('two requests that load the same parcel at once both get the one object, so neither keeps editing a copy the other cannot see', async () => {
    const store = mapStore();
    const writer = new Hub(store, () => 1000, 0);
    const p = await writer.create('Mom', 'Anna');
    await writer.flush();
    const waiting: Array<() => Promise<void>> = [];
    const gated: Store = {
      get: (k) => new Promise((resolve) => waiting.push(async () => resolve(await store.get(k)))),
      set: store.set,
    };
    const hub = new Hub(gated);
    const first = hub.load(p.id);
    const second = hub.load(p.id);
    await new Promise((r) => setTimeout(r, 0));
    expect(waiting.length).toBe(2);
    await waiting[1]();
    const early = await second;
    await waiting[0]();
    const late = await first;
    expect(late).toBe(early);
    expect(await hub.load(p.id)).toBe(early);
  });

  it('a parcel loaded by its id can still be found by its open key after the saved copy is gone, so a recipient link keeps opening the same parcel', async () => {
    const store = mapStore();
    const writer = new Hub(store, () => 1000, 0);
    const p = await writer.create('Mom', 'Anna');
    writer.addLayer(p, 'Anna', {}, 'inside note');
    writer.addLayer(p, 'Leo', {}, 'outside note');
    writer.send(p, p.ownerKey);
    await writer.flush();
    const fresh = new Hub(store);
    const loaded = await fresh.load(p.id);
    expect(loaded?.id).toBe(p.id);
    store.m.clear();
    expect(await fresh.loadByOpen(p.openKey)).toBe(loaded);
  });
});
