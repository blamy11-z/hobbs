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

describe('sticker placement from untrusted input', () => {
  it('keeps a sticker placed at the exact top-left corner, so an edge sticker does not drift when saved', () => {
    expect(cleanPaper({ stickers: [{ k: 'star', x: 0, y: 0, r: 0 }] }).stickers).toEqual([{ k: 'star', x: 0, y: 0, r: 0 }]);
  });
  it('puts a sticker with no position or angle at the centre of the card, unrotated', () => {
    expect(cleanPaper({ stickers: [{ k: 'star' }] }).stickers).toEqual([{ k: 'star', x: 500, y: 500, r: 0 }]);
  });
  it('keeps a sticker dropped at the top edge with only a y position, and centres its missing x', () => {
    expect(cleanPaper({ stickers: [{ k: 'star', y: 0 }] }).stickers).toEqual([{ k: 'star', x: 500, y: 0, r: 0 }]);
  });
  it('keeps a sticker with an explicit zero angle upright, so it does not tilt when saved', () => {
    expect(cleanPaper({ stickers: [{ k: 'star', x: 300, y: 400, r: 0 }] }).stickers).toEqual([{ k: 'star', x: 300, y: 400, r: 0 }]);
  });
  it('keeps a sticker turned a half circle either way, so a flipped sticker does not snap back when saved', () => {
    expect(cleanPaper({ stickers: [{ k: 'star', x: 1, y: 1, r: -180 }, { k: 'star', x: 1, y: 1, r: 180 }] }).stickers.map((s) => s.r)).toEqual([-180, 180]);
  });
  it('pins a sticker dragged past the card edge to the edge instead of letting it float off the paper', () => {
    expect(cleanPaper({ stickers: [{ k: 'star', x: -5, y: 1200, r: 0 }] }).stickers).toEqual([{ k: 'star', x: 0, y: 1000, r: 0 }]);
  });
});

describe('sticker turning limits from untrusted input', () => {
  it('stops a sticker spun 181 degrees clockwise from being saved at 181, so no sticker lands at an angle the editor cannot show', () => {
    expect(cleanPaper({ stickers: [{ k: 'star', x: 1, y: 1, r: 181 }] }).stickers.map((s) => s.r)).toEqual([180]);
  });
  it('stops a sticker spun 181 degrees counter-clockwise from being saved at -181, so a crooked sticker cannot break the card on open', () => {
    expect(cleanPaper({ stickers: [{ k: 'star', x: 1, y: 1, r: -181 }] }).stickers.map((s) => s.r)).toEqual([-180]);
  });
  it('stops a sticker spun far past a full turn from keeping its extra spin, so a tampered card cannot send a sticker spinning off the paper', () => {
    expect(cleanPaper({ stickers: [{ k: 'star', x: 1, y: 1, r: 720 }, { k: 'star', x: 1, y: 1, r: -720 }] }).stickers.map((s) => s.r)).toEqual([180, -180]);
  });
});

describe('stroke ink from untrusted input', () => {
  it('gives a stroke with no colour the first ink, so an uncoloured line does not jump to the second ink when the card opens', () => {
    expect(cleanPaper({ strokes: [{ pts: [1, 2, 3, 4] }] }).strokes).toEqual([{ c: 0, pts: [1, 2, 3, 4] }]);
  });
  it('gives a stroke with a null colour the first ink, so a broken colour does not recolour the whole line', () => {
    expect(cleanPaper({ strokes: [{ c: null, pts: [1, 2, 3, 4] }] }).strokes).toEqual([{ c: 0, pts: [1, 2, 3, 4] }]);
  });
  it('gives a stroke with a text colour the first ink, so a card sent with a word as its colour still opens in its intended ink', () => {
    expect(cleanPaper({ strokes: [{ c: 'red', pts: [1, 2, 3, 4] }] }).strokes).toEqual([{ c: 0, pts: [1, 2, 3, 4] }]);
  });
  it('keeps a stroke with an explicit first ink on the first ink, so a stroke that was really drawn in it keeps its colour', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: [1, 2, 3, 4] }] }).strokes).toEqual([{ c: 0, pts: [1, 2, 3, 4] }]);
  });
  it('keeps a stroke drawn in the second ink in the second ink, so a valid colour is not overwritten by the fallback', () => {
    expect(cleanPaper({ strokes: [{ c: 1, pts: [1, 2, 3, 4] }] }).strokes).toEqual([{ c: 1, pts: [1, 2, 3, 4] }]);
  });
});

describe('tone and ribbon from untrusted input', () => {
  it('keeps a card with an explicit first tone on the first tone, so a card saved in the plain tone does not change its look when it opens', () => {
    expect(cleanPaper({ tone: 0 }).tone).toBe(0);
  });
  it('gives a card with no tone sent the first tone, so a card that lost its tone opens with the same look it was saved with', () => {
    expect(cleanPaper({ pattern: 'dots' }).tone).toBe(0);
  });
  it('gives a card with a non-number tone the first tone, so a garbled tone does not shift the card to a different look', () => {
    expect(cleanPaper({ tone: 'loud' }).tone).toBe(0);
  });
  it('keeps an explicit tone in the middle of the range, so a chosen tone is not replaced by the first one', () => {
    expect(cleanPaper({ tone: 2 }).tone).toBe(2);
  });
  it('keeps a card with an explicit first ribbon on the first ribbon, so the ribbon it was tied with does not move when saved', () => {
    expect(cleanPaper({ ribbon: 0 }).ribbon).toBe(0);
  });
  it('gives a card with no ribbon sent the first ribbon, so a card that lost its ribbon opens with the same ribbon it was saved with', () => {
    expect(cleanPaper({ tone: 1 }).ribbon).toBe(0);
  });
  it('keeps a card with no ribbon at all when it is sent -1, so an unribboned card does not gain a ribbon on open', () => {
    expect(cleanPaper({ ribbon: -1 }).ribbon).toBe(-1);
  });
});

describe('darkest tone and last ribbon from untrusted input', () => {
  it('keeps a card in the darkest tone, so a card chosen in the darkest tone does not fade to the one before it when saved', () => {
    expect(cleanPaper({ tone: 3 }).tone).toBe(3);
  });
  it('caps a tone past the darkest one at the darkest, so a tampered card cannot send a tone the palette does not have', () => {
    expect(cleanPaper({ tone: 4 }).tone).toBe(3);
  });
  it('keeps a card tied with the last ribbon on the last ribbon, so the top ribbon does not drop to the one before it when saved', () => {
    expect(cleanPaper({ ribbon: 4 }).ribbon).toBe(4);
  });
  it('caps a ribbon past the last one at the last, so a tampered card cannot tie a ribbon that does not exist', () => {
    expect(cleanPaper({ ribbon: 5 }).ribbon).toBe(4);
  });
  it('stops a ribbon of -2 from being saved as -2, so a broken ribbon value cannot break the card on open', () => {
    expect(cleanPaper({ ribbon: -2 }).ribbon).toBe(-1);
  });
});
