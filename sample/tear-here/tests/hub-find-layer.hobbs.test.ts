import { describe, it, expect } from 'vitest';
import { Hub, handleApi } from '../shared/parcel.ts';

const call = async (hub: Hub, method: string, path: string, body?: unknown) => {
  const r = await handleApi(hub, new Request('http://x' + path, { method, body: body ? JSON.stringify(body) : undefined }), 'test');
  return { status: r.status, data: (await r.json()) as any };
};

describe('finding a layer in a parcel', () => {
  it('shows a clear "not in this parcel any more" 404 when a layer link is stale', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const r = await call(hub, 'GET', `/api/parcels/${id}/layers/no-such-layer?key=anything`);
    expect(r.status).toBe(404);
    expect(r.data.error).toMatch(/not in this parcel any more/);
  });

  it('lets the app tell a removed layer apart from a forbidden one with a 404, not a 405', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const a = await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Anna', paper: { pattern: 'kraft' }, note: 'Love you' });
    const missing = await call(hub, 'PUT', `/api/parcels/${id}/layers/no-such-layer`, { editKey: a.data.editKey, by: 'Anna', paper: {}, note: 'x' });
    expect(missing.status).toBe(404);
    expect(missing.status).not.toBe(405);
  });

  it('will not find a layer that belongs to a different parcel, so a copied link cannot leak its note', async () => {
    const hub = new Hub(null);
    const first = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const second = (await call(hub, 'POST', '/api/parcels', { to: 'Dad', from: 'Leo' })).data;
    const layer = await call(hub, 'POST', `/api/parcels/${first.id}/layers`, { by: 'Anna', paper: {}, note: 'Private note' });
    const r = await call(hub, 'GET', `/api/parcels/${second.id}/layers/${layer.data.id}?key=${layer.data.editKey}`);
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.data)).not.toContain('Private note');
  });
});
