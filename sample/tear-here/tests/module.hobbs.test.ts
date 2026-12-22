import { describe, it, expect } from 'vitest';
import { Hub, handleApi, LIMITS } from '../shared/parcel.ts';

const call = async (hub: Hub, method: string, path: string, body?: unknown) => {
  const r = await handleApi(hub, new Request('http://x' + path, { method, body: body ? JSON.stringify(body) : undefined }), 'test');
  return { status: r.status, data: (await r.json()) as any };
};

describe('wrapper limits', () => {
  it('refuses a 13th layer with a 409 so the paper never holds more than twelve wrappers', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    for (let i = 0; i < 12; i++) expect((await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'P' + i, paper: {} })).status).toBe(201);
    const extra = await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'One more', paper: {} });
    expect(extra.status).toBe(409);
    expect(extra.data.error).toMatch(/12/);
    expect(extra.data.error).not.toMatch(/13/);
    const view = await call(hub, 'GET', `/api/parcels/${id}`);
    expect(view.data.layers.length).toBe(12);
  });

  it('cuts a wrapper name to 32 characters so a name one character longer is not kept whole', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const made = await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'n'.repeat(33), paper: {}, note: 'hi' });
    expect(made.status).toBe(201);
    const view = await call(hub, 'GET', `/api/parcels/${id}`);
    expect(view.data.layers[0].by).toBe('n'.repeat(32));
  });

  it('cuts a note to 600 characters so a note one character longer is not kept whole', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const made = await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Anna', paper: {}, note: 'x'.repeat(601) });
    expect(made.status).toBe(201);
    const layer = await call(hub, 'GET', `/api/parcels/${id}/layers/${made.data.id}?key=${made.data.editKey}`);
    expect(layer.data.note).toBe('x'.repeat(600));
  });
});
