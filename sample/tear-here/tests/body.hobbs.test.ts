import { describe, it, expect } from 'vitest';
import { Hub, handleApi } from '../shared/parcel.ts';

const call = async (hub: Hub, method: string, path: string, body?: unknown) => {
  const r = await handleApi(hub, new Request('http://x' + path, { method, body: body ? JSON.stringify(body) : undefined }), 'test');
  return { status: r.status, data: (await r.json()) as any };
};
// A layer body of exactly `length` characters; the padding is trailing whitespace, which JSON allows.
const layerText = (length: number) => {
  const base = '{"by":"Anna","paper":{}}';
  return base + ' '.repeat(length - base.length);
};
const postRaw = (hub: Hub, id: string, text: string) =>
  handleApi(hub, new Request(`http://x/api/parcels/${id}/layers`, { method: 'POST', body: text }), 'test');

describe('request body size', () => {
  it('refuses a layer that is one character over the limit, so a parcel never takes an oversized layer', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const r = await postRaw(hub, id, layerText(200_001));
    expect(r.status).toBe(413);
    expect(((await r.json()) as any).error).toMatch(/too much for one layer/);
    const view = await call(hub, 'GET', `/api/parcels/${id}`);
    expect(view.data.layers).toEqual([]);
  });

  it('accepts a layer of exactly the limit, so a long note that fits is not lost', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const r = await postRaw(hub, id, layerText(200_000));
    expect(r.status).toBe(201);
    const view = await call(hub, 'GET', `/api/parcels/${id}`);
    expect(view.data.layers.map((l: any) => l.by)).toEqual(['Anna']);
  });

  it('refuses a far oversized layer, so a huge upload cannot fill a parcel', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const r = await postRaw(hub, id, layerText(500_000));
    expect(r.status).toBe(413);
    expect((await call(hub, 'GET', `/api/parcels/${id}`)).data.layers).toEqual([]);
  });

  it('answers a layer that is not valid JSON with a 400 bad request, not an authentication error, so a sender whose note got garbled is told to try again rather than thinking they are logged out', async () => {
    const hub = new Hub(null);
    const { id } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    const r = await postRaw(hub, id, '{"by":"Anna",');
    expect(r.status).toBe(400);
    expect(((await r.json()) as any).error).toBe('Bad request.');
    expect((await call(hub, 'GET', `/api/parcels/${id}`)).data.layers).toEqual([]);
  });

  it('answers a parcel request that is not valid JSON with a 400 bad request, so a sender whose parcel form was garbled is not told they are unauthorized', async () => {
    const hub = new Hub(null);
    const r = await handleApi(hub, new Request('http://x/api/parcels', { method: 'POST', body: '{"to":"Mom",' }), 'test');
    expect(r.status).toBe(400);
    expect(((await r.json()) as any).error).toBe('Bad request.');
  });
});
