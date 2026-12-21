import { describe, it, expect } from 'vitest';
import { Hub, handleApi, cleanPaper, openView, wrapView, LIMITS, type Store } from '../shared/parcel.ts';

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

describe('paper validation', () => {
  it('keeps good paper and drops junk', () => {
    const p = cleanPaper({ pattern: 'dots', tone: 9, ribbon: -1, stickers: [{ k: 'star', x: 2000, y: 10, r: 30 }, { k: 'evil', x: 1, y: 1, r: 0 }], strokes: [{ c: 2, pts: [1, 2, 3, 4, 5] }, { c: 0, pts: [] }] });
    expect(p).toEqual({ pattern: 'dots', tone: 3, ribbon: -1, stickers: [{ k: 'star', x: 1000, y: 10, r: 30 }], strokes: [{ c: 2, pts: [1, 2, 3, 4] }] });
  });
  it('falls back for nonsense', () => {
    expect(cleanPaper('x').pattern).toBe('stripes');
    expect(cleanPaper({ strokes: Array(500).fill({ c: 0, pts: Array(3000).fill(5) }) }).strokes.reduce((n, s) => n + s.pts.length, 0)).toBeLessThanOrEqual(LIMITS.paperPoints);
  });
});

describe('wrapping', () => {
  it('creates, wraps, hides notes from other wrappers, sends', async () => {
    const hub = new Hub(null);
    const c = await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' });
    expect(c.status).toBe(201);
    const { id, ownerKey } = c.data;
    const a = await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Anna', paper: { pattern: 'kraft' }, note: 'Love you' });
    const b = await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Leo', paper: { pattern: 'stars' }, note: 'Secret from Leo' });
    expect(a.status).toBe(201);
    const view = await call(hub, 'GET', `/api/parcels/${id}`);
    expect(view.data.layers.map((l: any) => l.by)).toEqual(['Anna', 'Leo']);
    expect(JSON.stringify(view.data)).not.toContain('Secret from Leo');
    expect(view.data.owner).toBeUndefined();
    const own = await call(hub, 'GET', `/api/parcels/${id}?owner=${ownerKey}`);
    expect(own.data.owner.openKey).toBeTruthy();
    // only Leo (or the owner) can read or change Leo's layer
    expect((await call(hub, 'GET', `/api/parcels/${id}/layers/${b.data.id}?key=${a.data.editKey}`)).status).toBe(403);
    expect((await call(hub, 'GET', `/api/parcels/${id}/layers/${b.data.id}?key=${b.data.editKey}`)).data.note).toBe('Secret from Leo');
    expect((await call(hub, 'PUT', `/api/parcels/${id}/layers/${b.data.id}`, { editKey: b.data.editKey, by: 'Leo', paper: { pattern: 'plaid' }, note: 'v2' })).status).toBe(200);
    expect((await call(hub, 'PUT', `/api/parcels/${id}/gift`, { ownerKey: 'nope', gift: 'x' })).status).toBe(403);
    expect((await call(hub, 'PUT', `/api/parcels/${id}/gift`, { ownerKey, gift: 'Tickets to Chicago' })).status).toBe(200);
    const sent = await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey });
    const open = await call(hub, 'GET', `/api/open/${sent.data.openKey}`);
    // the last layer wrapped is the first one torn off
    expect(open.data.layers.map((l: any) => [l.by, l.note])).toEqual([['Leo', 'v2'], ['Anna', 'Love you']]);
    expect(open.data.gift).toBe('Tickets to Chicago');
    expect(open.data.wrappers).toEqual(['Anna', 'Leo']);
  });

  it('explains what is missing', async () => {
    const hub = new Hub(null);
    expect((await call(hub, 'POST', '/api/parcels', { to: '', from: 'A' })).data.error).toMatch(/Who is the present for/);
    expect((await call(hub, 'GET', '/api/parcels/doesnotexist')).status).toBe(404);
    const { id, ownerKey } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    expect((await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey })).status).toBe(409);
    expect((await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: ' ', paper: {} })).status).toBe(400);
    for (let i = 0; i < LIMITS.layers; i++) await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'P' + i, paper: {} });
    expect((await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'One more', paper: {} })).status).toBe(409);
  });

  it('limits how many parcels one address makes', async () => {
    const hub = new Hub(null);
    for (let i = 0; i < LIMITS.createsPerHour; i++) await hub.create('A', 'B', '1.2.3.4');
    await expect(hub.create('A', 'B', '1.2.3.4')).rejects.toThrow(/Too many/);
    await expect(hub.create('A', 'B', '5.6.7.8')).resolves.toBeTruthy();
  });
});

describe('live opening', () => {
  async function setup() {
    const store = memStore();
    let t = 1000;
    const hub = new Hub(store, () => t, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    return { hub, p, store, tick: () => (t += 1000) };
  }

  it('relays tearing to watchers and records it', async () => {
    const { hub, p } = await setup();
    const w = fakeSock();
    const r = fakeSock();
    const wc = hub.connect(w.sock);
    const rc = hub.connect(r.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage([...hub.conns][1], { t: 'hello', open: p.openKey });
    expect(w.got.at(-1)).toMatchObject({ t: 'presence', watchers: [], recipient: true });
    expect(r.got.at(-1)).toMatchObject({ t: 'presence', watchers: ['Leo'], recipient: true });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [10, 10, 50, 50] }));
    await new Promise((r) => setTimeout(r, 0));
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [90, 90] }));
    await new Promise((r) => setTimeout(r, 0));
    expect(w.got.filter((m) => m.t === 'tear').map((m) => m.pts)).toEqual([[10, 10, 50, 50], [90, 90]]);
    expect(w.got.some((m) => m.t === 'started')).toBe(true);
    expect(p.opening.tears[0]).toEqual([{ s: 1, pts: [10, 10, 50, 50, 90, 90] }]);
    // wrong layer is ignored, watchers cannot tear
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 1, s: 2, pts: [1, 1] }));
    wc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 3, pts: [1, 1] }));
    await new Promise((r) => setTimeout(r, 0));
    expect(p.opening.tears[0].length).toBe(1);
    // no more wrapping once opening started
    expect(() => hub.addLayer(p, 'Late', {}, '')).toThrow(/started opening/);
    // progress only moves one layer at a time
    rc.onMessage(JSON.stringify({ t: 'progress', n: 2 }));
    rc.onMessage(JSON.stringify({ t: 'progress', n: 1 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(p.opening.progress).toBe(1);
    expect(w.got.at(-1)).toEqual({ t: 'progress', n: 1, by: 'Leo', note: 'outside note', gift: undefined });
    expect(JSON.stringify(wrapView(p))).not.toContain('inside note');
    rc.onMessage(JSON.stringify({ t: 'thanks', text: 'too early' }));
    rc.onMessage(JSON.stringify({ t: 'progress', n: 2 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(openView(p).opened).toBe(true);
    expect(p.opening.thanks).toBe('');
    rc.onMessage(JSON.stringify({ t: 'thanks', text: 'Thank you all!' }));
    wc.onMessage(JSON.stringify({ t: 'react', e: 1 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(w.got.some((m) => m.t === 'thanks' && m.text === 'Thank you all!')).toBe(true);
    expect(r.got.at(-1)).toEqual({ t: 'react', e: 1, by: 'Leo' });
    expect(wrapView(p).thanks).toBe('Thank you all!');
    expect(wrapView(p).revealed?.notes).toEqual([{ by: 'Leo', note: 'outside note' }, { by: 'Anna', note: 'inside note' }]);
    rc.onClose();
    expect(w.got.at(-1)).toMatchObject({ t: 'presence', recipient: false });
  });

  it('survives a restart through the store', async () => {
    const { hub, p, store } = await setup();
    await hub.flush();
    const fresh = new Hub(store);
    const again = await fresh.loadByOpen(p.openKey);
    expect(again?.layers.map((l) => l.note)).toEqual(['inside note', 'outside note']);
    expect(await fresh.load('nope!!')).toBeNull();
  });
});
