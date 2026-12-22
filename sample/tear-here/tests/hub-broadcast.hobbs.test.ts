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
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('live opening broadcasts', () => {
  async function setup() {
    const store = memStore();
    let t = 1000;
    const hub = new Hub(store, () => t, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    return { hub, p };
  }

  it('a reader never sees their own tear come back, so the paper does not tear twice on their screen', async () => {
    const { hub, p } = await setup();
    const w = fakeSock();
    const r = fakeSock();
    const wc = hub.connect(w.sock);
    const rc = hub.connect(r.sock);
    const [wConn, rConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [10, 10, 50, 50] }));
    await settle();
    expect(w.got.filter((m) => m.t === 'tear').map((m) => m.pts)).toEqual([[10, 10, 50, 50]]);
    expect(r.got.filter((m) => m.t === 'tear')).toEqual([]);
    expect(p.opening.tears[0]).toEqual([{ s: 1, pts: [10, 10, 50, 50] }]);
  });

  it('a tab that has closed gets no reactions, while everyone still open does', async () => {
    const { hub, p } = await setup();
    const w = fakeSock();
    const r = fakeSock();
    const l = fakeSock();
    const wc = hub.connect(w.sock);
    const rc = hub.connect(r.sock);
    const lc = hub.connect(l.sock);
    const [wConn, rConn, lConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    await hub.onMessage(lConn, { t: 'hello', open: p.openKey });
    rc.onClose();
    wc.onMessage(JSON.stringify({ t: 'react', e: 2 }));
    await settle();
    expect(l.got.at(-1)).toEqual({ t: 'react', e: 2, by: 'Leo' });
    expect(r.got.some((m) => m.t === 'react' && m.e === 2)).toBe(false);
  });
});
