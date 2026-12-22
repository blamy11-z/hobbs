import { describe, it, expect } from 'vitest';
import { Hub, isOpened } from '../shared/parcel.ts';

const sealed = async (layers: number) => {
  const hub = new Hub(null);
  const p = await hub.create('Mom', 'Anna', '1.2.3.4');
  for (let i = 0; i < layers; i++) hub.addLayer(p, 'P' + i, {}, 'note ' + i);
  if (layers) hub.send(p, p.ownerKey);
  return p;
};

describe('isOpened', () => {
  it('a parcel with no layers is never shown as opened, even at progress zero', async () => {
    const p = await sealed(0);
    p.opening.progress = 0;
    expect(isOpened(p)).toBe(false);
  });
  it('a parcel with one layer still wrapped is not shown as opened', async () => {
    const p = await sealed(1);
    p.opening.progress = 0;
    expect(isOpened(p)).toBe(false);
  });
  it('a parcel whose only layer is torn off is shown as opened, so the recipient sees the gift', async () => {
    const p = await sealed(1);
    p.opening.progress = 1;
    expect(isOpened(p)).toBe(true);
  });
  it('a parcel with layers still wrapped is not shown as opened before the last one is torn', async () => {
    const p = await sealed(2);
    p.opening.progress = 1;
    expect(isOpened(p)).toBe(false);
  });
  it('a parcel with every layer torn off is shown as opened, so the recipient is not left at the last layer', async () => {
    const p = await sealed(2);
    p.opening.progress = 2;
    expect(isOpened(p)).toBe(true);
  });
});
