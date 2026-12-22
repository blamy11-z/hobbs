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

describe('replies to closed sockets', () => {
  async function setup() {
    const hub = new Hub(memStore(), () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.addLayer(p, 'Leo', {}, 'outside note');
    hub.send(p, p.ownerKey);
    return { hub, p };
  }

  it('does not send a hung-up reader any reply, so a closed socket never gets stray parcel messages', async () => {
    const { hub, p } = await setup();
    const r = fakeSock();
    const rc = hub.connect(r.sock);
    rc.onMessage(JSON.stringify({ t: 'hello', open: p.openKey }));
    await new Promise((r) => setTimeout(r, 0));
    expect(r.got.at(-1)).toMatchObject({ t: 'presence', recipient: true });
    rc.onClose();
    const before = r.got.length;
    rc.onMessage(JSON.stringify({ t: 'hello', open: p.openKey }));
    await new Promise((r) => setTimeout(r, 0));
    expect(r.got.length).toBe(before);
  });
});
