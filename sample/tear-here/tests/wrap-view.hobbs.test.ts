import { describe, it, expect } from 'vitest';
import { Hub, handleApi, wrapView } from '../shared/parcel.ts';

const call = async (hub: Hub, method: string, path: string, body?: unknown) => {
  const r = await handleApi(hub, new Request('http://x' + path, { method, body: body ? JSON.stringify(body) : undefined }), 'test');
  return { status: r.status, data: (await r.json()) as any };
};

describe('wrap view owner data', () => {
  it('a stranger who does not have the owner key never sees the gift or the way to open the parcel', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    expect((await call(hub, 'PUT', `/api/parcels/${p.id}/gift`, { ownerKey: p.ownerKey, gift: 'Tickets to Chicago' })).status).toBe(200);
    hub.addLayer(p, 'Anna', {}, 'Love you');
    hub.send(p, p.ownerKey);
    expect(wrapView(p, 'someone-else-key').owner).toBeUndefined();
    expect(JSON.stringify(wrapView(p, 'someone-else-key'))).not.toContain('Tickets to Chicago');
    expect(JSON.stringify(wrapView(p, 'someone-else-key'))).not.toContain(p.openKey);
  });

  it('a visitor who sends no owner key, or an empty one, gets no owner data', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    expect(wrapView(p).owner).toBeUndefined();
    expect(wrapView(p, '').owner).toBeUndefined();
  });

  it('the owner with the right key sees the gift and the key to open the parcel', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    expect((await call(hub, 'PUT', `/api/parcels/${p.id}/gift`, { ownerKey: p.ownerKey, gift: 'Tickets to Chicago' })).status).toBe(200);
    hub.addLayer(p, 'Anna', {}, 'Love you');
    hub.send(p, p.ownerKey);
    expect(wrapView(p, p.ownerKey).owner).toEqual({ gift: 'Tickets to Chicago', openKey: p.openKey });
  });
});
