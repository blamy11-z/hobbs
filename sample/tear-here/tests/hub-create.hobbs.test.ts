import { describe, it, expect } from 'vitest';
import { Hub, LIMITS } from '../shared/parcel.ts';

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
