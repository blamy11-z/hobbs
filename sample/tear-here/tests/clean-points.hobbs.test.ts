import { describe, it, expect } from 'vitest';
import { Hub, cleanPaper } from '../shared/parcel.ts';

describe('stroke points sent in the wrong shape', () => {
  it('drops a stroke whose points arrive as text instead of drawing it from the letters', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: 'abcd' }] }).strokes).toEqual([]);
  });
  it('drops a stroke whose points are an object with a length instead of drawing it from its fields', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: { length: 4, 0: 1, 1: 2, 2: 3, 3: 4 } }] }).strokes).toEqual([]);
  });
  it('keeps the rest of the paper when one stroke has null points instead of failing the whole save', () => {
    const p = cleanPaper({ pattern: 'dots', strokes: [{ c: 0, pts: null }, { c: 2, pts: [1, 2] }] });
    expect(p.pattern).toBe('dots');
    expect(p.strokes).toEqual([{ c: 2, pts: [1, 2] }]);
  });
  it('never hands back a stroke without a list of points, so the paper can still be drawn', () => {
    for (const pts of ['abcd', null, undefined, 7, {}]) {
      const p = cleanPaper({ strokes: [{ c: 0, pts }, { c: 2, pts: [1, 2] }] });
      expect(Array.isArray(p.strokes)).toBe(true);
      for (const s of p.strokes) expect(Array.isArray(s.pts)).toBe(true);
    }
  });
});

describe('tear points sent in the wrong shape while a present is being opened', () => {
  async function opening() {
    const hub = new Hub(null, () => 1000, 0);
    const p = await hub.create('Mom', 'Anna');
    hub.addLayer(p, 'Anna', {}, 'inside note');
    hub.send(p, p.ownerKey);
    const sock = () => {
      const got: any[] = [];
      return { got, sock: { send: (s: string) => got.push(JSON.parse(s)), close() {} } };
    };
    const watcher = sock();
    hub.connect(watcher.sock);
    hub.connect(sock().sock);
    const [wrapper, recipient] = [...hub.conns];
    await hub.onMessage(wrapper, { t: 'hello', wrap: p.id, name: 'Anna' });
    await hub.onMessage(recipient, { t: 'hello', open: p.openKey });
    const tear = (pts: unknown) => hub.onMessage(recipient, { t: 'tear', layer: 0, s: 1, pts });
    const seen = () => watcher.got.filter((m) => m.t === 'tear');
    return { p, tear, seen };
  }

  const wrongShapes: [string, unknown][] = [
    ['text', 'abcd'],
    ['an object with a length', { length: 4, 0: 1, 1: 2, 2: 3, 3: 4 }],
    ['null', null],
    ['missing', undefined],
    ['a number', 7],
  ];

  for (const [label, pts] of wrongShapes) {
    it(`ignores a tear whose points are ${label}, so the paper is not torn where nobody touched it and the opening carries on`, async () => {
      const { p, tear, seen } = await opening();
      await expect(tear(pts)).resolves.not.toThrow();
      expect(seen()).toEqual([]);
      expect(p.opening.tears[0] ?? []).toEqual([]);
      await tear([10, 20]);
      expect(seen().map((m) => m.pts)).toEqual([[10, 20]]);
      expect(p.opening.tears[0]).toEqual([{ s: 1, pts: [10, 20] }]);
    });
  }
});

describe('stroke coordinates at the paper edges', () => {
  it('pulls a coordinate past the top-left edge back to exactly -50, not -51, so strokes stay on the same part of the paper', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: [-51, -51, -100, -50] }] }).strokes).toEqual([{ c: 0, pts: [-50, -50, -50, -50] }]);
  });
  it('pulls a coordinate past the bottom-right edge back to exactly 1050, not 1051, so strokes stay on the same part of the paper', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: [1051, 1051, 1100, 1050] }] }).strokes).toEqual([{ c: 0, pts: [1050, 1050, 1050, 1050] }]);
  });
  it('keeps coordinates sitting exactly on either edge, so a stroke drawn to the paper border is not shortened', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: [-50, 1050, 1049, -49] }] }).strokes).toEqual([{ c: 0, pts: [-50, 1050, 1049, -49] }]);
  });
});

describe('stroke coordinates that are not numbers', () => {
  it('stores a missing, text or NaN coordinate as 0, so a bad point lands on the same spot every time and never shifts a stroke to 1', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: ['abc', undefined, NaN, 'x'] }] }).strokes).toEqual([{ c: 0, pts: [0, 0, 0, 0] }]);
  });
  it('keeps a valid coordinate beside a bad one, so one junk value does not erase the good point next to it', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: [500, 'abc', 700, undefined] }] }).strokes).toEqual([{ c: 0, pts: [500, 0, 700, 0] }]);
  });
  it('treats an infinite coordinate as junk and sets it to 0, so it is not pulled to the 1050 edge', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: [Infinity, -Infinity] }] }).strokes).toEqual([{ c: 0, pts: [0, 0] }]);
  });
  it('reads a numeric text coordinate as its number, so a point sent as "120" lands at 120 and not at 0', () => {
    expect(cleanPaper({ strokes: [{ c: 0, pts: ['120', '340'] }] }).strokes).toEqual([{ c: 0, pts: [120, 340] }]);
  });
});
