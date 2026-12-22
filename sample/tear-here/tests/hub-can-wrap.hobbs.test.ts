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

describe('wrapping stops at the first tear', () => {
  it('refuses a late layer with 409 once the recipient has started tearing, so a sealed parcel cannot change under them', async () => {
    let t = 1000;
    const hub = new Hub(memStore(), () => t, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.send(p, p.ownerKey);
    const r = fakeSock();
    const rc = hub.connect(r.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', open: p.openKey });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [10, 10] }));
    await new Promise((res) => setTimeout(res, 0));
    t += 1000;
    expect(() => hub.addLayer(p, 'Late', {}, '')).toThrow(/started opening/);
    const late = await call(hub, 'POST', `/api/parcels/${p.id}/layers`, { by: 'Late', paper: {} });
    expect(late.status).toBe(409);
    expect(late.data.error).toMatch(/started opening/);
  });

  it('lets a guest keep adding layers until the first tear, so a parcel can still be finished before it is opened', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    const { id, ownerKey } = p;
    const before = await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Leo', paper: { pattern: 'stars' }, note: 'Before the tear' });
    expect(before.status).toBe(201);
    const sent = await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey });
    expect(sent.status).toBe(200);
  });
});
