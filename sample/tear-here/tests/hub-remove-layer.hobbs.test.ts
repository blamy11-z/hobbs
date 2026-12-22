import { describe, it, expect } from 'vitest';
import { Hub, type Store } from '../shared/parcel.ts';

const memStore = () => {
  const m = new Map<string, unknown>();
  const s: Store & { m: Map<string, unknown> } = { m, get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  return s;
};
const fakeSock = () => {
  const got: any[] = [];
  return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
};

describe('removing a layer from a parcel', () => {
  async function wrapped() {
    const store = memStore();
    let t = 1000;
    const hub = new Hub(store, () => t, 0);
    const p = await hub.create('Mom', 'Anna');
    const keep = hub.addLayer(p, 'Anna', {}, 'keep me');
    const drop = hub.addLayer(p, 'Leo', {}, 'drop me');
    hub.send(p, p.ownerKey);
    return { hub, p, store, keep, drop };
  }

  it('takes off only the layer named, so the other wrappers keep their paper', async () => {
    const { hub, p, keep, drop } = await wrapped();
    hub.removeLayer(p, drop.id, drop.editKey);
    expect(p.layers.map((l) => l.id)).toEqual([keep.id]);
  });

  it('refuses to take a layer off once the recipient has started tearing, so nobody loses a note mid-opening', async () => {
    const { hub, p, drop } = await wrapped();
    const r = fakeSock();
    const rc = hub.connect(r.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', open: p.openKey });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [10, 10] }));
    await new Promise((r) => setTimeout(r, 0));
    expect(() => hub.removeLayer(p, drop.id, drop.editKey)).toThrow(/started opening/);
    expect(p.layers.length).toBe(2);
  });

  it('keeps a removed layer gone after a restart, so the note does not reappear for the recipient', async () => {
    const { hub, p, store, keep, drop } = await wrapped();
    hub.removeLayer(p, drop.id, drop.editKey);
    await hub.flush();
    const fresh = new Hub(store);
    const again = await fresh.loadByOpen(p.openKey);
    expect(again?.layers.map((l) => l.id)).toEqual([keep.id]);
  });

  it('saves the removal without waiting for a flush, so a note the sender took off does not come back when the recipient reopens the parcel', async () => {
    const { hub, p, store, keep, drop } = await wrapped();
    await hub.flush();
    hub.removeLayer(p, drop.id, drop.editKey);
    await new Promise((r) => setTimeout(r, 50));
    const fresh = new Hub(store);
    const again = await fresh.loadByOpen(p.openKey);
    expect(again?.layers.map((l) => l.id)).toEqual([keep.id]);
  });

  it('tells open wrap views about the removal, so the person watching stops seeing a note that was taken off', async () => {
    const { hub, p, drop } = await wrapped();
    const w = fakeSock();
    hub.connect(w.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', wrap: p.id, name: 'Mom' });
    const before = w.got.length;
    hub.removeLayer(p, drop.id, drop.editKey);
    await new Promise((r) => setTimeout(r, 0));
    expect(w.got.length).toBeGreaterThan(before);
    expect(JSON.stringify(w.got.slice(before))).not.toContain('drop me');
  });
});
