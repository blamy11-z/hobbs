import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

const DELAY = 500;

describe('sending a parcel', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lets only the person who started the parcel send it, so a recipient or wrapper cannot seal it for them', async () => {
    const hub = new Hub(null);
    const c = await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' });
    const { id } = c.data;
    const layer = await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Leo', paper: { pattern: 'stars' }, note: 'hi' });
    const r = await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey: layer.data.editKey });
    expect(r.status).toBe(403);
    expect(r.data.error).toMatch(/Only the person who started this parcel can send it/);
    expect((await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey: c.data.ownerKey })).status).toBe(200);
  });

  it('answers a stranger with 403 Forbidden, not 404, so the sender knows the refusal is about who they are', async () => {
    const hub = new Hub(null);
    const c = await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' });
    await call(hub, 'POST', `/api/parcels/${c.data.id}/layers`, { by: 'Anna', paper: { pattern: 'kraft' }, note: 'x' });
    const r = await call(hub, 'POST', `/api/parcels/${c.data.id}/send`, { ownerKey: 'not-the-owner' });
    expect(r.status).toBe(403);
    expect(r.status).not.toBe(404);
  });

  it('refuses a send from a non-owner at the hub level, leaving the parcel unsent so nobody else can seal it by mistake', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    expect(() => hub.send(p, 'someone else')).toThrow(/Only the person who started this parcel can send it/);
    expect(p.sent).toBe(false);
  });

  it('saves the sent state to storage, so a restart does not forget the parcel was already sent', async () => {
    const store = memStore();
    const hub = new Hub(store, () => 1000, DELAY);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'Love you');
    await vi.advanceTimersByTimeAsync(DELAY);
    hub.send(p, p.ownerKey);
    await vi.advanceTimersByTimeAsync(DELAY);
    const fresh = new Hub(store);
    expect((await fresh.load(p.id))?.sent).toBe(true);
  });
});

describe('telling watching tabs a parcel was sent', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const fakeSock = () => {
    const got: any[] = [];
    return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
  };

  it('tells a tab already watching the parcel that it was sent, so the paper flips from unsent to sent without a reload', async () => {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'Love you');
    const w = fakeSock();
    hub.connect(w.sock);
    const [wConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Anna' });
    const before = w.got.length;
    hub.send(p, p.ownerKey);
    await settle();
    expect(w.got.slice(before).some((m) => m.t === 'changed')).toBe(true);
  });
});
