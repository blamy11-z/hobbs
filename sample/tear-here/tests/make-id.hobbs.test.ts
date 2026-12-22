import { describe, it, expect } from 'vitest';
import { makeId } from '../shared/parcel.ts';

describe('makeId', () => {
  it('gives default ids exactly 10 characters, the length stored links and records expect', () => {
    expect(makeId()).toHaveLength(10);
    for (let i = 0; i < 50; i++) expect(makeId().length).toBe(10);
  });
  it('gives the requested length, so callers asking for a shorter or longer id get exactly that', () => {
    expect(makeId(4)).toHaveLength(4);
    expect(makeId(25)).toHaveLength(25);
  });
  it('gives an empty id for zero, so a caller asking for nothing gets nothing extra', () => {
    expect(makeId(0)).toBe('');
  });
  it('gives different ids each time, so two parcels never share an address', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(makeId());
    expect(seen.size).toBe(200);
  });
});
