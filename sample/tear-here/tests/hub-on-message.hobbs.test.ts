import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hub, LIMITS, type Store } from '../shared/parcel.ts';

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

describe('reactions without a valid index', () => {
  async function setup() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wConn, rConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { hub, p, w, r, wConn };
  }

  it('a bare reaction with no index shows the first reaction on other screens, so a tap that sends no choice does not put the wrong emoji on everyone else', async () => {
    const { hub, w, r, wConn } = await setup();
    await hub.onMessage(wConn, { t: 'react' });
    expect(r.got.filter((m) => m.t === 'react')).toEqual([{ t: 'react', e: 0, by: 'Leo' }]);
    expect(w.got.some((m) => m.t === 'react')).toBe(false);
  });

  it('a reaction whose index is not a number shows the first reaction on other screens, so garbage from a client cannot pick a different emoji for the room', async () => {
    const { hub, r, wConn } = await setup();
    await hub.onMessage(wConn, { t: 'react', e: 'wave' });
    expect(r.got.filter((m) => m.t === 'react')).toEqual([{ t: 'react', e: 0, by: 'Leo' }]);
  });
});

describe('tears without a valid layer', () => {
  async function setup() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wConn, rConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { hub, p, w, rConn };
  }

  it('a tear with no layer lands on the first layer while it is the one being opened, so a torn strip is not lost when the client leaves the layer out', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', s: 1, pts: [10, 10, 50, 50] });
    expect(p.opening.tears[0]).toEqual([{ s: 1, pts: [10, 10, 50, 50] }]);
    expect(p.opening.tears[1]).toBeUndefined();
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([{ t: 'tear', layer: 0, s: 1, pts: [10, 10, 50, 50] }]);
  });

  it('a tear with no layer is ignored once the first layer is open, so a stray tear cannot cut into a layer the recipient has already moved past', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 1, pts: [10, 10] });
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    await hub.onMessage(rConn, { t: 'tear', s: 2, pts: [1, 1] });
    expect(p.opening.tears[1]).toBeUndefined();
    expect(w.got.filter((m) => m.t === 'tear' && m.layer === 1)).toEqual([]);
  });
});

describe('tears on a layer that is not the one being opened', () => {
  async function setup() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wConn, rConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { hub, p, w, rConn };
  }

  it('a tear on a layer still under the one being opened is refused, so a strip cannot be torn off before the layers above it are opened', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 1, s: 1, pts: [10, 10, 50, 50] });
    expect(p.opening.tears[1]).toBeUndefined();
    expect(p.opening.startedAt).toBeFalsy();
    expect(w.got.filter((m) => m.t === 'tear' || m.t === 'started')).toEqual([]);
  });

  it('a tear on a layer already opened is refused, so a stale stroke cannot change a layer the recipient has moved past', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 1, pts: [10, 10] });
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 2, pts: [1, 1] });
    expect(p.opening.tears[0]).toEqual([{ s: 1, pts: [10, 10] }]);
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([{ t: 'tear', layer: 0, s: 1, pts: [10, 10] }]);
  });

  it('a tear for a layer past the last one is refused, so nothing is stored or shown for a layer that does not exist', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 2, s: 1, pts: [10, 10] });
    expect(p.opening.tears[2]).toBeUndefined();
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([]);
  });
});

describe('tears after the opening is complete', () => {
  it('a tear for the index just past the last layer is refused and not sent to late joiners, so a finished parcel does not show phantom strokes', async () => {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const r = fakeSock();
    hub.connect(r.sock);
    const [rConn] = [...hub.conns];
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    await hub.onMessage(rConn, { t: 'progress', n: 2 });
    expect(p.opening.progress).toBe(2);
    await hub.onMessage(rConn, { t: 'tear', layer: 2, s: 1, pts: [10, 10, 50, 50] });
    expect(p.opening.tears[2]).toBeUndefined();
    const late = fakeSock();
    hub.connect(late.sock);
    const lateConn = [...hub.conns][1];
    await hub.onMessage(lateConn, { t: 'hello', open: p.openKey });
    expect(late.got.find((m) => m.t === 'hi')).toMatchObject({ progress: 2, tears: [] });
  });
});
	
describe('tear point budget per layer', () => {
  async function setup() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const r = fakeSock();
    hub.connect(r.sock);
    const rConn = [...hub.conns][0];
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { hub, p, rConn };
  }
  const pointsOn = (p: any, layer: number) => (p.opening.tears[layer] ?? []).reduce((n: number, t: { pts: number[] }) => n + t.pts.length, 0);

  it('a layer stops taking tear points once its budget is spent, so no strip can grow past what the layer allows', async () => {
    const { hub, p, rConn } = await setup();
    for (let i = 0; i < 100 && pointsOn(p, 0) < LIMITS.tearPoints; i++) {
      const before = pointsOn(p, 0);
      await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 1, pts: Array(400).fill(5) });
      if (pointsOn(p, 0) === before) break;
    }
    const full = pointsOn(p, 0);
    expect(full).toBe(LIMITS.tearPoints);
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 1, pts: [3, 3, 3] });
    expect(pointsOn(p, 0)).toBe(full);
  });

  it('a single tear message keeps at most 400 points, so one oversized message cannot take more than the per-message allowance', async () => {
    const { hub, p, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 1, pts: Array(1000).fill(5) });
    expect(pointsOn(p, 0)).toBe(Math.min(400, LIMITS.tearPoints));
  });
});

describe('tears are saved', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a torn strip reaches storage after the save delay, so a closed tab does not lose what the recipient tore', async () => {
    const store = memStore();
    const hub = new Hub(store, () => 1000, 500);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    await vi.advanceTimersByTimeAsync(500);
    const r = fakeSock();
    hub.connect(r.sock);
    const rConn = [...hub.conns][0];
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 1, pts: [10, 10, 50, 50] });
    await vi.advanceTimersByTimeAsync(500);
    const again = await new Hub(store).loadByOpen(p.openKey);
    expect(again?.opening.tears[0]).toEqual([{ s: 1, pts: [10, 10, 50, 50] }]);
  });
});

describe('tear stroke groups', () => {
  async function setup() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wConn, rConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { hub, p, w, rConn };
  }
	
  it('a tear with stroke group 0 stays in group 0 for the recipient and watchers, so strokes meant to be one group are not split off', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 0, pts: [10, 10, 50, 50] });
    expect(p.opening.tears[0]).toEqual([{ s: 0, pts: [10, 10, 50, 50] }]);
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([{ t: 'tear', layer: 0, s: 0, pts: [10, 10, 50, 50] }]);
  });
	
  it('a tear with a negative stroke group is pulled to group 0, so a bad value cannot open a new group that other strokes never join', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: -4, pts: [10, 10] });
    expect(p.opening.tears[0]).toEqual([{ s: 0, pts: [10, 10] }]);
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([{ t: 'tear', layer: 0, s: 0, pts: [10, 10] }]);
  });
	
  it('a tear with stroke group 1000000 keeps that group, so the highest valid group stays the one strokes join', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 1000000, pts: [10, 10] });
    expect(p.opening.tears[0]).toEqual([{ s: 1000000, pts: [10, 10] }]);
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([{ t: 'tear', layer: 0, s: 1000000, pts: [10, 10] }]);
  });
	
  it('a tear with a stroke group above 1000000 is pulled back to 1000000, so an oversized value cannot land in a group no client expects', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 5000000, pts: [10, 10] });
    expect(p.opening.tears[0]).toEqual([{ s: 1000000, pts: [10, 10] }]);
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([{ t: 'tear', layer: 0, s: 1000000, pts: [10, 10] }]);
  });
	
  it('a tear with no stroke group is filed under group 0, so a client that leaves it out does not put its strokes in another group', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, pts: [10, 10] });
    expect(p.opening.tears[0]).toEqual([{ s: 0, pts: [10, 10] }]);
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([{ t: 'tear', layer: 0, s: 0, pts: [10, 10] }]);
  });
	
  it('a tear with a non-numeric stroke group is filed under group 0, so garbage from a client does not move its strokes into another group', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 'blue', pts: [10, 10] });
    expect(p.opening.tears[0]).toEqual([{ s: 0, pts: [10, 10] }]);
    expect(w.got.filter((m) => m.t === 'tear')).toEqual([{ t: 'tear', layer: 0, s: 0, pts: [10, 10] }]);
  });
});

describe('progress through the layers', () => {
  async function setup() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wConn, rConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { hub, p, w, rConn };
  }

  it('a valid tap on the next layer opens it and tells watchers which layer and whose note, so everyone sees the same layer open', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    expect(p.opening.progress).toBe(1);
    expect(w.got.filter((m) => m.t === 'progress')).toEqual([{ t: 'progress', n: 1, by: 'Leo', note: 'outside note', gift: undefined }]);
  });

  it('a recipient who skips ahead to the second layer is ignored, so no layer is shown as opened before the one above it', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 2 });
    expect(p.opening.progress).toBe(0);
    expect(w.got.filter((m) => m.t === 'progress')).toEqual([]);
  });

  it('a recipient who sends the layer they already opened again is ignored, so one layer cannot be counted as opened twice', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    expect(p.opening.progress).toBe(1);
    expect(w.got.filter((m) => m.t === 'progress').map((m) => m.n)).toEqual([1]);
  });

  it('a recipient who goes back to an earlier layer is ignored, so a rewind cannot reopen a layer already opened', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    await hub.onMessage(rConn, { t: 'progress', n: 2 });
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    expect(p.opening.progress).toBe(2);
    expect(w.got.filter((m) => m.t === 'progress').map((m) => m.n)).toEqual([1, 2]);
  });

  it('a progress message with no layer number, layer 0 or a non-numeric layer is ignored, so a bare tap cannot open a layer or break the opening', async () => {
    const { hub, p, w, rConn } = await setup();
    await expect(hub.onMessage(rConn, { t: 'progress' })).resolves.toBeUndefined();
    await expect(hub.onMessage(rConn, { t: 'progress', n: 0 })).resolves.toBeUndefined();
    await expect(hub.onMessage(rConn, { t: 'progress', n: 'two' })).resolves.toBeUndefined();
    expect(p.opening.progress).toBe(0);
    expect(w.got.filter((m) => m.t === 'progress')).toEqual([]);
  });

  it('a bare progress tap after the first layer is open is ignored, so a stray tap cannot skip the layer being opened', async () => {
    const { hub, p, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    await hub.onMessage(rConn, { t: 'progress' });
    expect(p.opening.progress).toBe(1);
    expect(w.got.filter((m) => m.t === 'progress').map((m) => m.n)).toEqual([1]);
  });
});

describe('opening start time', () => {
  async function setup() {
    let t = 1000;
    const hub = new Hub(memStore(), () => t, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wConn, rConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { hub, p, w, rConn, setTime: (v: number) => (t = v) };
  }

  it('a first layer opened by a tap with no tear still marks the opening as started at that moment, so a late joiner is told it has begun', async () => {
    const { hub, p, rConn, setTime } = await setup();
    setTime(5000);
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    expect(p.opening.startedAt).toBe(5000);
    const late = fakeSock();
    hub.connect(late.sock);
    await hub.onMessage([...hub.conns][2], { t: 'hello', open: p.openKey });
    expect(late.got.find((m) => m.t === 'hi')).toMatchObject({ progress: 1, started: true });
  });

  it('the start time is kept from the first tear, so a later tap does not move the recorded start of the opening forward', async () => {
    const { hub, p, rConn, setTime } = await setup();
    setTime(2000);
    await hub.onMessage(rConn, { t: 'tear', layer: 0, s: 1, pts: [10, 10] });
    setTime(5000);
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    expect(p.opening.startedAt).toBe(2000);
  });
});

describe('finishing the opening', () => {
  async function setup() {
    let t = 1000;
    const hub = new Hub(memStore(), () => t, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    hub.setGift(p, p.ownerKey, 'Tickets to Chicago');
    const w = fakeSock();
    const r = fakeSock();
    hub.connect(w.sock);
    hub.connect(r.sock);
    const [wConn, rConn] = [...hub.conns];
    await hub.onMessage(wConn, { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { hub, p, w, rConn, setTime: (v: number) => (t = v) };
  }

  it('records the moment the last layer opens, so the parcel knows it is finished and when', async () => {
    const { hub, p, rConn, setTime } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    expect(p.opening.doneAt).toBeFalsy();
    setTime(7000);
    await hub.onMessage(rConn, { t: 'progress', n: 2 });
    expect(p.opening.doneAt).toBe(7000);
  });

  it('sends the gift to watchers with the last layer, so people following along see the reveal the moment the final layer opens', async () => {
    const { hub, w, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    expect(w.got.at(-1)?.gift).toBeUndefined();
    await hub.onMessage(rConn, { t: 'progress', n: 2 });
    expect(w.got.at(-1)).toEqual({ t: 'progress', n: 2, by: 'Anna', note: 'inside note', gift: 'Tickets to Chicago' });
  });
});

describe('progress and thanks are saved', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function setup() {
    const DELAY = 500;
    const store = memStore();
    const hub = new Hub(store, () => 1000, DELAY);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    await vi.advanceTimersByTimeAsync(DELAY);
    const r = fakeSock();
    hub.connect(r.sock);
    const rConn = [...hub.conns][0];
    await hub.onMessage(rConn, { t: 'hello', open: p.openKey });
    return { DELAY, store, hub, p, rConn };
  }

  it('an opened layer reaches storage after the save delay, so a closed tab does not lose how far the recipient got', async () => {
    const { DELAY, store, hub, p, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    await vi.advanceTimersByTimeAsync(DELAY);
    const again = await new Hub(store).loadByOpen(p.openKey);
    expect(again?.opening.progress).toBe(1);
  });

  it('the thank-you reaches storage after the save delay, so a closed tab does not lose what the recipient wrote', async () => {
    const { DELAY, store, hub, p, rConn } = await setup();
    await hub.onMessage(rConn, { t: 'progress', n: 1 });
    await hub.onMessage(rConn, { t: 'progress', n: 2 });
    await vi.advanceTimersByTimeAsync(DELAY);
    await hub.onMessage(rConn, { t: 'thanks', text: 'Thank you all!' });
    await vi.advanceTimersByTimeAsync(DELAY);
    const again = await new Hub(store).loadByOpen(p.openKey);
    expect(again?.opening.thanks).toBe('Thank you all!');
  });
});
