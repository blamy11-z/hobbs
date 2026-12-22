import { describe, it, expect } from 'vitest';
import { Hub } from '../shared/parcel.ts';

const fakeSock = () => {
  const got: any[] = [];
  return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
};

describe('adding a layer', () => {
  it('gives each new layer an 8-character id, so a layer id saved by one screen still matches the layer on another', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    const layer = hub.addLayer(p, 'Anna', { pattern: 'kraft' }, 'Love you');
    expect(layer.id).toHaveLength(8);
    expect(p.layers.at(-1)?.id).toBe(layer.id);
  });

  it('gives each new layer a 16-character edit key, so the wrapper who saved that key can still change their layer', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    const layer = hub.addLayer(p, 'Anna', { pattern: 'kraft' }, 'Love you');
    expect(layer.editKey).toHaveLength(16);
  });

  it('tells connected viewers the parcel changed, so their screens show a newly wrapped layer without a reload', async () => {
    const hub = new Hub(null);
    const p = await hub.create('Mom', 'Anna');
    const w = fakeSock();
    const wc = hub.connect(w.sock);
    wc.onMessage(JSON.stringify({ t: 'hello', wrap: p.id, name: 'Leo' }));
    await new Promise((r) => setTimeout(r, 0));
    w.got.length = 0;
    hub.addLayer(p, 'Leo', { pattern: 'stars' }, 'Secret from Leo');
    await new Promise((r) => setTimeout(r, 0));
    expect(w.got).toContainEqual({ t: 'changed' });
  });
});
