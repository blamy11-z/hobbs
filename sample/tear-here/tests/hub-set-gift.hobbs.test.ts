import { describe, it, expect } from 'vitest';
import { Hub, handleApi, type Store } from '../shared/parcel.ts';

const memStore = () => {
  const m = new Map<string, unknown>();
  const s: Store & { m: Map<string, unknown> } = { m, get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  return s;
};
const call = async (hub: Hub, method: string, path: string, body?: unknown) => {
  const r = await handleApi(hub, new Request('http://x' + path, { method, body: body ? JSON.stringify(body) : undefined }), 'test');
  return { status: r.status, data: (await r.json()) as any };
};
const fakeSock = () => {
  const got: any[] = [];
  return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
};

describe('changing the gift', () => {
  it('refuses a new gift once the recipient has started tearing, so they open the gift they were promised', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    hub.setGift(p, p.ownerKey, 'Tickets to Chicago');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.send(p, p.ownerKey);
    const r = fakeSock();
    const rc = hub.connect(r.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', open: p.openKey });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [10, 10, 50, 50] }));
    await new Promise((res) => setTimeout(res, 0));
    const swap = await call(hub, 'PUT', `/api/parcels/${p.id}/gift`, { ownerKey: p.ownerKey, gift: 'Swapped gift' });
    expect(swap.status).toBe(409);
    expect(p.gift).toBe('Tickets to Chicago');
  });

  it('keeps a gift changed before sending after a restart, so the sender does not lose what they wrapped', async () => {
    const store = memStore();
    const hub = new Hub(store, () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    await hub.flush();
    hub.setGift(p, p.ownerKey, 'Tickets to Chicago');
    await hub.flush();
    const fresh = new Hub(store);
    expect((await fresh.load(p.id))?.gift).toBe('Tickets to Chicago');
  });
});
