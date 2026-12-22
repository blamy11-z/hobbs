import { describe, it, expect } from 'vitest';
import { cleanPaper } from '../shared/parcel.ts';

describe('paper cleaning from untrusted input', () => {
  it('gives a plain paper when nothing was sent, so an empty card still opens', () => {
    const blank = { pattern: 'stripes', tone: 0, ribbon: 0, stickers: [], strokes: [] };
    expect(cleanPaper(null)).toEqual(blank);
    expect(cleanPaper(undefined)).toEqual(blank);
  });
  it('skips a null sticker instead of failing the whole card', () => {
    expect(cleanPaper({ stickers: [null, { k: 'star', x: 1, y: 2, r: 3 }] }).stickers).toEqual([{ k: 'star', x: 1, y: 2, r: 3 }]);
  });
  it('skips an undefined sticker instead of failing the whole card', () => {
    expect(cleanPaper({ stickers: [undefined, { k: 'star', x: 1, y: 2, r: 3 }] }).stickers).toEqual([{ k: 'star', x: 1, y: 2, r: 3 }]);
  });
  it('skips a null stroke so one bad line does not lose the rest of the drawing', () => {
    expect(cleanPaper({ strokes: [null, { c: 1, pts: [1, 2, 3, 4] }] }).strokes).toEqual([{ c: 1, pts: [1, 2, 3, 4] }]);
  });
});
