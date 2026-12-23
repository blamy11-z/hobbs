import { describe, it, expect, vi } from 'vitest';
import { Hub, handleApi, type Store } from '../shared/parcel.ts';

const memStore = (): Store => {
  const m = new Map<string, unknown>();
  return { get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
};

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

describe('open and health routes', () => {
  it('the health check still answers ok with its counts, so an uptime monitor sees a live server', async () => {
    const hub = new Hub(null);
    const h = await call(hub, 'GET', '/api/health');
    expect(h.status).toBe(200);
    expect(h.data).toEqual({ ok: true, parcels: 0, live: 0, store: 'memory' });
  });

  it('an unknown address answers Not found, so a mistyped link is not mistaken for a missing parcel', async () => {
    const hub = new Hub(null);
    const g = await call(hub, 'GET', '/api/nothing-here');
    expect(g.status).toBe(404);
    expect(g.data.error).toBe('Not found.');
  });

  it('a GET on the bare parcels address answers Not found, so the list of parcels is never exposed', async () => {
    const hub = new Hub(null);
    const g = await call(hub, 'GET', '/api/parcels');
    expect(g.status).toBe(404);
    expect(g.data.error).toBe('Not found.');
  });

  it('an unknown sub-address of a real parcel answers Not found, so the sender is not told the parcel is missing when it is not', async () => {
    const { hub, id } = await parcelWithLayers();
    const g = await call(hub, 'GET', `/api/parcels/${id}/bogus`);
    expect(g.status).toBe(404);
    expect(g.data.error).toBe('Not found.');
    const p = await call(hub, 'POST', `/api/parcels/${id}/bogus`, {});
    expect(p.status).toBe(404);
    expect(p.data.error).toBe('Not found.');
  });

  it('the open address with no key answers Not found, so a recipient link cut short shows a clear error', async () => {
    const hub = new Hub(null);
    const g = await call(hub, 'GET', '/api/open');
    expect(g.status).toBe(404);
    expect(g.data.error).toBe('Not found.');
  });

  it('a POST to the open address answers Not found, so the open view is only ever read, never changed through it', async () => {
    const { hub, id, ownerKey } = await parcelWithLayers();
    const sent = await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey });
    const p = await call(hub, 'POST', `/api/open/${sent.data.openKey}`, {});
    expect(p.status).toBe(404);
    expect(p.data.error).toBe('Not found.');
  });

  it('a GET with a real open key shows the opened parcel with its wrappers, so the recipient can read it after sending', async () => {
    const { hub, id, ownerKey } = await parcelWithLayers();
    const sent = await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey });
    const o = await call(hub, 'GET', `/api/open/${sent.data.openKey}`);
    expect(o.status).toBe(200);
    expect(o.data.wrappers).toEqual(['Anna', 'Leo']);
    expect(JSON.stringify(o.data)).not.toContain(ownerKey);
  });

  it('a GET with an unknown open key says the parcel does not exist, so a wrong link is explained instead of showing someone else\'s parcel', async () => {
    const hub = new Hub(null);
    const g = await call(hub, 'GET', '/api/open/doesnotexist');
    expect(g.status).toBe(404);
    expect(g.data.error).toBe('This parcel does not exist. Check the link.');
  });

  it('the health check reports blobs when a blob store is configured, so the operator is not told parcels live only in memory', async () => {
    const hub = new Hub(memStore());
    const h = await call(hub, 'GET', '/api/health');
    expect(h.status).toBe(200);
    expect(h.data).toEqual({ ok: true, parcels: 0, live: 0, store: 'blobs' });
  });

  it('the health check counts a parcel made on a blob-backed server and keeps reporting blobs, so the monitor sees saved parcels as saved', async () => {
    const hub = new Hub(memStore());
    await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' });
    const h = await call(hub, 'GET', '/api/health');
    expect(h.data).toEqual({ ok: true, parcels: 1, live: 0, store: 'blobs' });
  });
});

describe('unexpected failures', () => {
  it('a crash inside the server answers 500 with a generic message, so monitors see a server failure and the sender sees no internal details', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    hub.load = async () => {
      throw new Error('disk on fire');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const g = await call(hub, 'GET', `/api/parcels/${id}`);
    spy.mockRestore();
    expect(g.status).toBe(500);
    expect(g.data).toEqual({ error: 'Something went wrong on our side. Try again.' });
  });
});
