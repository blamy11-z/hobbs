import { describe, it, expect } from 'vitest';
import { Hub, handleApi, cleanPaper, wrapView, LIMITS, type Store } from '../shared/parcel.ts';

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

describe('stroke limits', () => {
  it('keeps all 80 strokes of a paper, so a drawing at the limit is not cut short', () => {
    const strokes = Array.from({ length: 80 }, (_, i) => ({ c: 0, pts: [i, 1] }));
    expect(cleanPaper({ strokes }).strokes).toHaveLength(80);
  });

  it('drops the 81st stroke and keeps the first 80 in order, so a crowded paper never holds more strokes than its limit', () => {
    const strokes = Array.from({ length: 81 }, (_, i) => ({ c: 0, pts: [i, 1] }));
    const kept = cleanPaper({ strokes }).strokes;
    expect(kept).toHaveLength(80);
    expect(kept[79].pts).toEqual([79, 1]);
  });
});

describe('gift, thanks and sticker limits', () => {
  const memStore = (): Store => {
    const m = new Map<string, unknown>();
    return { get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  };
  const fakeSock = () => {
    const got: any[] = [];
    return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  async function openedParcel() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const r = fakeSock();
    const rc = hub.connect(r.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', open: p.openKey });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [10, 10] }));
    await tick();
    rc.onMessage(JSON.stringify({ t: 'progress', n: 1 }));
    rc.onMessage(JSON.stringify({ t: 'progress', n: 2 }));
    await tick();
    return { hub, p, rc };
  }

  it('keeps a gift of exactly 300 characters whole, so a gift that fits the card reaches the recipient in full', async () => {
    const hub = new Hub(null);
    const { id, ownerKey } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Anna', paper: {}, note: 'hi' });
    expect((await call(hub, 'PUT', `/api/parcels/${id}/gift`, { ownerKey, gift: 'g'.repeat(300) })).status).toBe(200);
    const sent = await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey });
    const open = await call(hub, 'GET', `/api/open/${sent.data.openKey}`);
    expect(open.data.gift).toBe('g'.repeat(300));
  });

  it('keeps a gift of 301 characters from reaching the recipient, so the card never holds more than its 300-character room', async () => {
    const hub = new Hub(null);
    const { id, ownerKey } = (await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).data;
    await call(hub, 'POST', `/api/parcels/${id}/layers`, { by: 'Anna', paper: {}, note: 'hi' });
    await call(hub, 'PUT', `/api/parcels/${id}/gift`, { ownerKey, gift: 'g'.repeat(301) });
    const sent = await call(hub, 'POST', `/api/parcels/${id}/send`, { ownerKey });
    const open = await call(hub, 'GET', `/api/open/${sent.data.openKey}`);
    expect((open.data.gift ?? '').length).toBeLessThanOrEqual(300);
  });

  it('keeps a thanks message of exactly 300 characters whole, so the sender sees all of a thank-you that fits', async () => {
    const { p, rc } = await openedParcel();
    rc.onMessage(JSON.stringify({ t: 'thanks', text: 't'.repeat(300) }));
    await tick();
    expect(wrapView(p).thanks).toBe('t'.repeat(300));
  });

  it('keeps a thanks message of 301 characters from being stored, so the thanks never exceeds its 300-character room', async () => {
    const { p, rc } = await openedParcel();
    rc.onMessage(JSON.stringify({ t: 'thanks', text: 't'.repeat(301) }));
    await tick();
    expect((wrapView(p).thanks ?? '').length).toBeLessThanOrEqual(300);
  });

  it('keeps 24 stickers on a tear and drops a 25th, so a tear never overflows its sticker slots', () => {
    const stickers = (n: number) => Array.from({ length: n }, (_, i) => ({ k: 'star', x: i * 10, y: 10, r: 30 }));
    expect(cleanPaper({ stickers: stickers(24) }).stickers).toHaveLength(24);
    const kept = cleanPaper({ stickers: stickers(25) }).stickers;
    expect(kept).toHaveLength(24);
    expect(kept[23].x).toBe(230);
  });
});

describe('tear and creation limits', () => {
  const memStore = (): Store => {
    const m = new Map<string, unknown>();
    return { get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  };
  const fakeSock = () => {
    const got: any[] = [];
    return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('keeps exactly 30000 tear numbers on one layer and drops the 30001st, so a layer cannot hold more tearing than the paper allows', async () => {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const r = fakeSock();
    const rc = hub.connect(r.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', open: p.openKey });
    const chunk = Array.from({ length: 100 }, (_, i) => i);
    // A tear is stored as soon as it arrives, and waiting a timer turn after each one takes seconds.
    for (let i = 0; i < 300; i++) rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: chunk }));
    // Points are kept in pairs, so a lone number is dropped even without the limit.
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [1, 2] }));
    await tick();
    const stored = (p.opening.tears[0] as any[]).reduce((n: number, t: any) => n + t.pts.length, 0);
    expect(stored).toBe(30000);
  });

  it('lets one address make 30 parcels in an hour and refuses the 31st with 429, so one sender cannot flood the post office', async () => {
    const hub = new Hub(null);
    for (let i = 0; i < 30; i++) expect((await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).status).toBe(201);
    expect((await call(hub, 'POST', '/api/parcels', { to: 'Mom', from: 'Anna' })).status).toBe(429);
  });
});

describe('ribbon limit', () => {
  it('keeps a ribbon of 4 as it is, so the top ribbon a sender can pick still shows', () => {
    expect(cleanPaper({ ribbon: 4 }).ribbon).toBe(4);
  });

  it('turns a ribbon of 5 into 4, so a ribbon value the paper does not draw is never stored', () => {
    expect(cleanPaper({ ribbon: 5 }).ribbon).toBe(4);
    expect(cleanPaper({ ribbon: 9 }).ribbon).toBe(4);
  });
});

describe('ink and reaction limits', () => {
  const memStore = (): Store => {
    const m = new Map<string, unknown>();
    return { get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  };
  const fakeSock = () => {
    const got: any[] = [];
    return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  async function openedWithTwoViewers() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const w = fakeSock();
    const r = fakeSock();
    const wc = hub.connect(w.sock);
    const rc = hub.connect(r.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', wrap: p.id, name: 'Leo' });
    await hub.onMessage([...hub.conns][1], { t: 'hello', open: p.openKey });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: [10, 10] }));
    await tick();
    rc.onMessage(JSON.stringify({ t: 'progress', n: 1 }));
    rc.onMessage(JSON.stringify({ t: 'progress', n: 2 }));
    await tick();
    return { wc, r };
  }

  it('keeps a stroke in ink 4, the last ink the paper offers, so a drawing in the fifth color keeps that color', () => {
    expect(cleanPaper({ strokes: [{ c: 4, pts: [1, 2] }] }).strokes[0].c).toBe(4);
  });

  it('turns a stroke in ink 5 or higher into ink 4, so a paper never stores an ink color it does not offer', () => {
    expect(cleanPaper({ strokes: [{ c: 5, pts: [1, 2] }] }).strokes[0].c).toBe(4);
    expect(cleanPaper({ strokes: [{ c: 9, pts: [1, 2] }] }).strokes[0].c).toBe(4);
  });

  it('turns a reaction of index 4 into index 3 before the room hears it, so no viewer is sent a reaction the paper does not show', async () => {
    const { wc, r } = await openedWithTwoViewers();
    wc.onMessage(JSON.stringify({ t: 'react', e: 4 }));
    await tick();
    expect(r.got.at(-1)).toEqual({ t: 'react', e: 3, by: 'Leo' });
  });
});

describe('stroke and tear point limits', () => {
  const memStore = (): Store => {
    const m = new Map<string, unknown>();
    return { get: async (k) => structuredClone(m.get(k) ?? null), set: async (k, v) => void m.set(k, structuredClone(v)) };
  };
  const fakeSock = () => {
    const got: any[] = [];
    return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('keeps a stroke of exactly 1200 numbers whole, so a long pen line up to the limit is not cut short', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: Array(1200).fill(5) }] }).strokes[0].pts).toHaveLength(1200);
  });

  it('keeps at most 1200 numbers of a stroke of 1201 numbers, so one pen line cannot grow a paper past its point limit', () => {
    const pts = cleanPaper({ strokes: [{ c: 0, pts: Array(1201).fill(5) }] }).strokes[0].pts;
    expect(pts.length).toBeLessThanOrEqual(LIMITS.strokePoints);
  });

  it('stores at most 30000 tear numbers when one message carries 30001, so a layer cannot hold more tearing than the paper allows', async () => {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    const r = fakeSock();
    const rc = hub.connect(r.sock);
    await hub.onMessage([...hub.conns][0], { t: 'hello', open: p.openKey });
    rc.onMessage(JSON.stringify({ t: 'tear', layer: 0, s: 1, pts: Array.from({ length: 30001 }, (_, i) => i) }));
    await tick();
    const stored = ((p.opening.tears[0] ?? []) as any[]).reduce((n: number, t: any) => n + t.pts.length, 0);
    expect(stored).toBeLessThanOrEqual(LIMITS.tearPoints);
  });
});

describe('published point limits', () => {
  it('publishes a pen line limit of 1200 numbers, so whoever draws up to the published limit is not promised more line than a paper is meant to hold', () => {
    expect(LIMITS.strokePoints).toBe(1200);
  });

  it('publishes a tear limit of 30000 numbers per layer, so whoever tears up to the published limit is not promised more tearing than a layer is meant to hold', () => {
    expect(LIMITS.tearPoints).toBe(30000);
  });

  it('publishes a paper drawing limit of 8000 numbers, so whoever draws up to the published limit is not promised more drawing than a paper is meant to hold', () => {
    expect(LIMITS.paperPoints).toBe(8000);
  });
});

describe('paper drawing limit', () => {
  const strokesEndingWith = (last: number) => [
    ...Array.from({ length: 6 }, () => ({ c: 0, pts: Array(1200).fill(5) })),
    { c: 0, pts: Array(last).fill(5) },
  ];
  const numbersKept = (p: ReturnType<typeof cleanPaper>) => p.strokes.reduce((n, s) => n + s.pts.length, 0);

  it('keeps a paper drawn with exactly 8000 numbers whole, so a full paper of drawing is not cut short', () => {
    expect(numbersKept(cleanPaper({ strokes: strokesEndingWith(800) }))).toBe(8000);
  });

  it('cuts a paper drawn with 8001 numbers back to 8000, so a paper never holds more drawing than its limit allows', () => {
    expect(numbersKept(cleanPaper({ strokes: strokesEndingWith(801) }))).toBe(8000);
  });
});
