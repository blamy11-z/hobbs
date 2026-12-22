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

describe('hello for a parcel that is not there', () => {
  it('tells someone who opens a link to a missing parcel that it does not exist', async () => {
    const hub = new Hub(memStore());
    const s = fakeSock();
    hub.connect(s.sock);
    const [c] = [...hub.conns];
    await hub.onMessage(c, { t: 'hello', open: 'nope' });
    expect(s.got).toEqual([{ t: 'error', message: 'This parcel does not exist.' }]);
  });

  it('tells a watcher following a missing parcel that it does not exist', async () => {
    const hub = new Hub(memStore());
    const s = fakeSock();
    hub.connect(s.sock);
    const [c] = [...hub.conns];
    await hub.onMessage(c, { t: 'hello', wrap: 'nope!!', name: 'Leo' });
    expect(s.got).toEqual([{ t: 'error', message: 'This parcel does not exist.' }]);
  });
});

describe('recipient identity', () => {
  it('shows the recipient under the addressee name, not a name they typed, in reactions others see', async () => {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wc, rc] = [...hub.conns];
    await hub.onMessage(wc, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rc, { t: 'hello', open: p.openKey, name: 'Someone typed this' });
    await hub.onMessage(rc, { t: 'react', e: 1 });
    expect(w.got.filter((m) => m.t === 'react')).toEqual([{ t: 'react', e: 1, by: 'Mom' }]);
  });
});
