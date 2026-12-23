import { describe, it, expect } from 'vitest';
import { Hub, handleApi } from '../shared/parcel.ts';

const call = async (hub: Hub, method: string, path: string, body?: unknown) => {
  const r = await handleApi(hub, new Request('http://x' + path, { method, body: body ? JSON.stringify(body) : undefined }), 'test');
  return { status: r.status, data: (await r.json()) as any };
};

async function parcelWithLayers() {
  const hub = new Hub(null);
  const { id, ownerKey } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
  const a = (await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Anna', paper: { pattern: 'kraft' }, note: 'Love you' })).data;
  const b = (await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Leo', paper: { pattern: 'stars' }, note: 'Secret from Leo' })).data;
  return { hub, id, ownerKey, a, b };
}

describe('layer routes', () => {
  it('a GET or PUT on the bare layers address returns 404 and nobody sees or changes a note by accident', async () => {
    const { hub, id, b } = await parcelWithLayers();
    const g = await call(hub, 'GET', `/api/parcels/${id}/layers`);
    expect(g.status).toBe(404);
    expect(g.data.error).toBe('Not found.');
    const u = await call(hub, 'PUT', `/api/parcels/${id}/layers`, { editKey: b.editKey, by: 'Leo', paper: { pattern: 'plaid' }, note: 'overwritten' });
    expect(u.status).toBe(404);
    expect((await call(hub, 'GET', `/api/parcels/${id}/layers/${b.id}?key=${b.editKey}`)).data.note).toBe('Secret from Leo');
  });

  it('a longer address like /layers/:id/extra cannot edit a layer, so a sealed note stays as the wrapper wrote it', async () => {
    const { hub, id, b } = await parcelWithLayers();
    const u = await call(hub, 'PUT', `/api/parcels/${id}/layers/${b.id}/extra`, { editKey: b.editKey, by: 'Leo', paper: { pattern: 'plaid' }, note: 'v2' });
    expect(u.status).toBe(404);
    const g = await call(hub, 'GET', `/api/parcels/${id}/layers/${b.id}/extra?key=${b.editKey}`);
    expect(g.status).toBe(404);
    expect((await call(hub, 'GET', `/api/parcels/${id}/layers/${b.id}?key=${b.editKey}`)).data.note).toBe('Secret from Leo');
  });

  it('a wrapper can take their own layer back off the parcel with their edit key, and the other layers stay', async () => {
    const { hub, id, b } = await parcelWithLayers();
    const d = await call(hub, 'DELETE', `/api/parcels/${id}/layers/${b.id}`, { editKey: b.editKey });
    expect(d.status).toBe(200);
    expect(d.data).toEqual({ ok: true });
    const view = await call(hub, 'GET', `/api/parcels/${id}`);
    expect(view.data.layers.map((l: any) => l.by)).toEqual(['Anna']);
  });

  it('someone holding another wrapper\'s edit key cannot remove that wrapper\'s layer', async () => {
    const { hub, id, a, b } = await parcelWithLayers();
    const d = await call(hub, 'DELETE', `/api/parcels/${id}/layers/${b.id}`, { editKey: a.editKey });
    expect(d.status).toBe(403);
    const view = await call(hub, 'GET', `/api/parcels/${id}`);
    expect(view.data.layers.map((l: any) => l.by)).toEqual(['Anna', 'Leo']);
  });
});

describe('sending routes', () => {
  it('a POST to the gift address or any other unknown address of a parcel does not seal it, so the parcel is still sent only by its owner', async () => {
    const { hub, id, ownerKey } = await parcelWithLayers();
    const g = await call(hub, 'POST', `/api/parcels/${id}/gift`, { ownerKey, gift: 'Tickets to Chicago' });
    expect(g.status).toBe(404);
    expect(g.data.error).toBe('Not found.');
    const x = await call(hub, 'POST', `/api/parcels/${id}/anything`, { ownerKey });
    expect(x.status).toBe(404);
    expect(x.data.error).toBe('Not found.');
    const sent = await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey });
    expect(sent.status).toBe(200);
    expect(typeof sent.data.openKey).toBe('string');
  });
});
