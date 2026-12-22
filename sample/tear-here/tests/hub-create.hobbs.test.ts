import { describe, it, expect } from 'vitest';
import { Hub, LIMITS, handleApi, isOpened, openView } from '../shared/parcel.ts';

const postParcel = async (hub: Hub, body: unknown) => {
  const r = await handleApi(hub, new Request('http://x/api/parcels', { method: 'POST', body: JSON.stringify(body) }), 'test');
  return { status: r.status, data: (await r.json()) as any };
};

describe('hourly parcel limit window', () => {
  it('gives a sender their parcel slot back once a full hour has passed since their oldest parcel', async () => {
    let t = 0;
    const hub = new Hub(null, () => t);
    for (let i = 0; i < LIMITS.createsPerHour; i++) await hub.create('A', 'B', '9.9.9.9');
    await expect(hub.create('A', 'B', '9.9.9.9')).rejects.toThrow(/Too many/);
    t = 3600_000;
    await expect(hub.create('A', 'B', '9.9.9.9')).resolves.toBeTruthy();
  });

  it('keeps a sender stopped until the full hour has passed, not one millisecond short of it', async () => {
    let t = 0;
    const hub = new Hub(null, () => t);
    for (let i = 0; i < LIMITS.createsPerHour; i++) await hub.create('A', 'B', '9.9.9.9');
    t = 3600_000 - 1;
    await expect(hub.create('A', 'B', '9.9.9.9')).rejects.toThrow(/Too many/);
  });
});

describe('parcel creation names', () => {
  it('refuses a parcel whose recipient is left blank with a 400 and the prompt, so nobody gets a present addressed to no one', async () => {
    const hub = new Hub(null);
    const r = await postParcel(hub, { to: '', from: 'Anna' });
    expect(r.status).toBe(400);
    expect(r.data.error).toBe('Who is the present for?');
  });

  it('refuses a parcel with no recipient field at all with a 400, so a sender sees what to fix', async () => {
    const hub = new Hub(null);
    const r = await postParcel(hub, { from: 'Anna' });
    expect(r.status).toBe(400);
    expect(r.data.error).toMatch(/Who is the present for/);
  });

  it('refuses a blank sender name with a 400 and the prompt, so an unsigned parcel never reaches the recipient', async () => {
    const hub = new Hub(null);
    const r = await postParcel(hub, { to: 'Mom', from: '' });
    expect(r.status).toBe(400);
    expect(r.data.error).toBe('Add your name.');
  });

  it('refuses a parcel with no sender field at all with a 400 and the prompt, so the sender is asked for their name', async () => {
    const hub = new Hub(null);
    const r = await postParcel(hub, { to: 'Mom' });
    expect(r.status).toBe(400);
    expect(r.data.error).toBe('Add your name.');
  });
});

describe('parcel id and key lengths', () => {
  it('gives every new parcel a 10-character id, so the link a sender shares is the length every stored link was made with', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    expect(p.id).toHaveLength(10);
  });

  it('hands the sender a 16-character owner key from the API, so the key that lets them change or send their parcel is the one they were given', async () => {
    const hub = new Hub(null);
    const r = await postParcel(hub, { to: 'Mom', from: 'Anna' });
    expect(r.status).toBe(201);
    expect(r.data.ownerKey).toHaveLength(16);
  });

  it('gives every new parcel a 12-character open key, so the link the recipient opens with is the length the opening page looks up', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    expect(p.openKey).toHaveLength(12);
  });

  it('shows the owner a 12-character open key through the API, so the link they share with the recipient is the one that opens the parcel', async () => {
    const hub = new Hub(null);
    const { id, ownerKey } = (await postParcel(hub, { to: 'Mom', from: 'Anna' })).data;
    const r = await handleApi(hub, new Request(`http://x/api/parcels/${id}?owner=${ownerKey}`, { method: 'GET' }), 'test');
    const data = (await r.json()) as any;
    expect(data.owner.openKey).toHaveLength(12);
  });
});

describe('new parcels start closed', () => {
  it('a brand new parcel has no opening progress, start time, finish time, tears or thanks, so nobody sees a present partly opened before anyone has touched it', async () => {
    const hub = new Hub(null, () => 5000);
    const p = await hub.create('Mom', 'Anna');
    expect(p.opening).toEqual({ progress: 0, startedAt: 0, doneAt: 0, tears: [], thanks: '' });
  });

  it('a parcel with one layer, just sent, is not shown as opened, so the recipient still gets to tear the paper before seeing the gift', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna', '4.4.4.4');
    hub.addLayer(p, 'Anna', {}, 'note');
    hub.send(p, p.ownerKey);
    expect(isOpened(p)).toBe(false);
  });

  it('the opening page of a freshly sent parcel reports it as not opened, so nobody sees a present that is still wrapped as already unwrapped', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna', '4.4.4.4');
    hub.addLayer(p, 'Anna', {}, 'note');
    hub.send(p, p.ownerKey);
    expect(openView(p).opened).toBe(false);
  });
});
