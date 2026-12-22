import { describe, it, expect } from 'vitest';
import { Hub, type Store } from '../shared/parcel.ts';

const memStore = () => {
  const m = new Map<string, unknown>();
  const s: Store & { m: Map<string, unknown> } = { m, get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  return s;
};
const fakeSock = () => {
  const got: any[] = [];
  return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
};

describe('hello for a parcel that is not there', () => {
  it('tells someone who opens a link to a missing parcel that it does not exist', async () => {
    const hub = new Hub(memStore());
    const s = fakeSock();
    hub.connect(s.sock);
    const [c] = [...hub.conns];
    await hub.onMessage(c, { t: 'hello', open: 'nope' });
    expect(s.got).toEqual([{ t: 'error', message: 'This parcel does not exist.' }]);
  });

  it('tells a watcher following a missing parcel that it does not exist', async () => {
    const hub = new Hub(memStore());
    const s = fakeSock();
    hub.connect(s.sock);
    const [c] = [...hub.conns];
    await hub.onMessage(c, { t: 'hello', wrap: 'nope!!', name: 'Leo' });
    expect(s.got).toEqual([{ t: 'error', message: 'This parcel does not exist.' }]);
  });
});

describe('recipient identity', () => {
  it('shows the recipient under the addressee name, not a name they typed, in reactions others see', async () => {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wc, rc] = [...hub.conns];
    await hub.onMessage(wc, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rc, { t: 'hello', open: p.openKey, name: 'Someone typed this' });
    await hub.onMessage(rc, { t: 'react', e: 1 });
    expect(w.got.filter((m) => m.t === 'react')).toEqual([{ t: 'react', e: 1, by: 'Mom' }]);
  });
});

describe('hello reply to a joining client', () => {
  async function setup() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    return { hub, p };
  }

  it('a recipient who opens the link gets the parcel state back, so the page is not left blank', async () => {
    const { hub, p } = await setup();
    const s = fakeSock();
    hub.connect(s.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', open: p.openKey });
    expect(s.got).toContainEqual(expect.objectContaining({ t: 'hi', progress: 0, tears: [], started: false, thanks: '' }));
  });

  it('tells a late joiner whether tearing has begun, so a fresh parcel does not look half-opened and a torn one does not look fresh', async () => {
    const { hub, p } = await setup();
    const a = fakeSock();
    hub.connect(a.sock);
    const [c1] = [...hub.conns];
    await hub.onMessage(c1, { t: 'hello', open: p.openKey });
    expect(a.got.find((m) => m.t === 'hi')).toMatchObject({ started: false });
    await hub.onMessage(c1, { t: 'tear', layer: 0, s: 1, pts: [10, 10, 50, 50] });
    const b = fakeSock();
    hub.connect(b.sock);
    await hub.onMessage([...hub.conns][1], { t: 'hello', open: p.openKey });
    expect(b.got.find((m) => m.t === 'hi')).toMatchObject({ started: true });
  });

  it('shows a late joiner the strokes already torn on the current layer, so a person who reloads or joins mid-tear does not lose them', async () => {
    const { hub, p } = await setup();
    const a = fakeSock();
    hub.connect(a.sock);
    const [c1] = [...hub.conns];
    await hub.onMessage(c1, { t: 'hello', open: p.openKey });
    await hub.onMessage(c1, { t: 'tear', layer: 0, s: 1, pts: [10, 10, 50, 50] });
    const b = fakeSock();
    hub.connect(b.sock);
    await hub.onMessage([...hub.conns][1], { t: 'hello', open: p.openKey });
    expect(b.got.find((m) => m.t === 'hi')?.tears).toEqual([{ s: 1, pts: [10, 10, 50, 50] }]);
  });

  it('gives a client joining after the opening is done the thanks, gift and revealed notes, so nobody loses the ending by opening late', async () => {
    const { hub, p } = await setup();
    hub.setGift(p, p.ownerKey, 'Tickets to Chicago');
    const a = fakeSock();
    hub.connect(a.sock);
    const [c1] = [...hub.conns];
    await hub.onMessage(c1, { t: 'hello', open: p.openKey });
    await hub.onMessage(c1, { t: 'progress', n: 1 });
    await hub.onMessage(c1, { t: 'progress', n: 2 });
    await hub.onMessage(c1, { t: 'thanks', text: 'Thank you all!' });
    const b = fakeSock();
    hub.connect(b.sock);
    await hub.onMessage([...hub.conns][1], { t: 'hello', open: p.openKey });
    expect(b.got.find((m) => m.t === 'hi')).toMatchObject({
      progress: 2,
      thanks: 'Thank you all!',
      gift: 'Tickets to Chicago',
      notes: [{ by: 'Leo', note: 'outside note' }, { by: 'Anna', note: 'inside note' }],
    });
  });
});

describe('reactions from people not in a parcel', () => {
  it('drops a reaction sent before joining, so a stranger cannot put a reaction into a parcel others are watching', async () => {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const stranger = fakeSock();
    const other = fakeSock();
    hub.connect(w.sock);
    hub.connect(stranger.sock);
    hub.connect(other.sock);
    const [wc, strangerConn] = [...hub.conns];
    await hub.onMessage(wc, { t: 'hello', wrap: p.id, name: 'Leo' });
    await expect(hub.onMessage(strangerConn, { t: 'react', e: 1 })).resolves.toBeUndefined();
    expect(w.got.some((m) => m.t === 'react')).toBe(false);
    expect(other.got).toEqual([]);
  });

  it('drops a reaction from a link to a missing parcel, so a stranger with a dead link cannot react in a live parcel', async () => {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const stranger = fakeSock();
    const other = fakeSock();
    hub.connect(w.sock);
    hub.connect(stranger.sock);
    hub.connect(other.sock);
    const [wc, strangerConn] = [...hub.conns];
    await hub.onMessage(wc, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(strangerConn, { t: 'hello', open: 'nope' });
    await expect(hub.onMessage(strangerConn, { t: 'react', e: 2 })).resolves.toBeUndefined();
    expect(w.got.some((m) => m.t === 'react')).toBe(false);
    expect(other.got).toEqual([]);
  });
});
