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

describe('updating a layer of a wrapped parcel', () => {
  async function wrapped() {
    const store = memStore();
    const hub = new Hub(store);
    const { id, ownerKey } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const layer = (await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Anna', paper: { pattern: 'kraft' }, note: 'first note' })).data;
    const { openKey } = (await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey })).data;
    return { store, hub, id, layer, openKey };
  }

  it('refuses a layer edit once tearing has started, so a note cannot change under the person opening it', async () => {
    const { hub, id, layer, openKey } = await wrapped();
    const rc = hub.connect(fakeSock().sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', open: openKey });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [10, 10] }));
    await new Promise((r) => setTimeout(r, 0));
    const edit = await call(hub, 'PUT', `/api/parcels/${id}/layers/${layer.id}`, { editKey: layer.editKey, by: 'Anna', paper: { pattern: 'plaid' }, note: 'changed' });
    expect(edit.status).toBe(409);
    const kept = await call(hub, 'GET', `/api/parcels/${id}/layers/${layer.id}?key=${layer.editKey}`);
    expect(kept.data.note).toBe('first note');
  });

  it('saves a new author name on the layer, so the note shows who the sender says wrote it', async () => {
    const { hub, id, layer } = await wrapped();
    const edit = await call(hub, 'PUT', `/api/parcels/${id}/layers/${layer.id}`, { editKey: layer.editKey, by: 'Annie', paper: { pattern: 'kraft' }, note: 'first note' });
    expect(edit.status).toBe(200);
    const view = await call(hub, 'GET', `/api/parcels/${id}`);
    expect(view.data.layers.map((l: any) => l.by)).toEqual(['Annie']);
  });

  it('keeps a layer edit through a reload, so the note the sender rewrote is not lost', async () => {
    const { store, hub, id, layer, openKey } = await wrapped();
    const edit = await call(hub, 'PUT', `/api/parcels/${id}/layers/${layer.id}`, { editKey: layer.editKey, by: 'Anna', paper: { pattern: 'kraft' }, note: 'edited note' });
    expect(edit.status).toBe(200);
    await hub.flush();
    const again = await new Hub(store).loadByOpen(openKey);
    expect(again?.layers.map((l) => l.note)).toEqual(['edited note']);
  });
});

describe('updateLayer on a live parcel', () => {
  async function parcelWithLayer() {
    const hub = new Hub(memStore());
    const p = await hub.create('Mom', 'Anna');
    const layer = hub.addLayer(p, 'Anna', {}, 'first note');
    return { hub, p, layer };
  }

  it('hands back the saved layer, so a sender who keeps the result sees the new author and note', async () => {
    const { hub, p, layer } = await parcelWithLayer();
    const saved = hub.updateLayer(p, layer.id, layer.editKey, 'Leo', { pattern: 'plaid' }, 'v2');
    expect(saved).toBeDefined();
    expect(saved).toMatchObject({ id: layer.id, by: 'Leo', note: 'v2' });
    expect(saved.paper.pattern).toBe('plaid');
  });

  it('saves an edit made after the parcel was already stored, so the rewritten note does not revert after a restart', async () => {
    const store = memStore();
    const hub = new Hub(store);
    const p = await hub.create('Mom', 'Anna');
    const layer = hub.addLayer(p, 'Anna', {}, 'first note');
    await hub.flush();
    hub.updateLayer(p, layer.id, layer.editKey, 'Anna', {}, 'rewritten note');
    await hub.flush();
    const again = await new Hub(store).load(p.id);
    expect(again?.layers.map((l) => l.note)).toEqual(['rewritten note']);
  });

  it('tells open wrap views about the edit, so the person watching does not keep the old note until reload', async () => {
    const { hub, p, layer } = await parcelWithLayer();
    const w = fakeSock();
    hub.connect(w.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', wrap: p.id, name: 'Mom' });
    const before = w.got.length;
    hub.updateLayer(p, layer.id, layer.editKey, 'Leo', { pattern: 'plaid' }, 'v2');
    await new Promise((r) => setTimeout(r, 0));
    expect(w.got.length).toBeGreaterThan(before);
  });
});
