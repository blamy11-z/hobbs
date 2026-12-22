import { describe, expect, it } from 'vitest';
import { buildReport, renderHtml, renderMarkdown } from '../src/report.ts';
import type { Event, EventKind } from '../src/types.ts';

let minute = 0;
const event = (kind: EventKind, data: Record<string, unknown> = {}): Event => ({
  t: new Date(Date.UTC(2026, 0, 1, 0, minute++)).toISOString(), kind, ...data,
});
const change = (id: string) => ({ id, file: 'src/a.ts', line: 3, fn: 'Hub.create', before: 'a < b', after: 'a <= b' });
const tested = (id: string, verdict: string, sweep = 'before') => event('break.tested', { sweep, ...change(id), verdict });

const url = 'https://github.com/o/r/pull/4';
const events = [
  event('shift.started'),
  tested('1', 'caught'),
  tested('2', 'missed'),
  tested('3', 'missed'),
  tested('4', 'missed'),
  tested('5', 'invalid'),
  event('case.opened', { case: { id: 'c1', file: 'src/a.ts', fn: 'Hub.create', breaks: [change('2')] } }),
  event('case.proved', { caseId: 'c1', ok: true, catches: ['2'] }),
  event('case.pr', { caseId: 'c1', number: 4, url }),
  event('case.merged', { caseId: 'c1' }),
  event('case.opened', { caseId: 'c2', file: 'src/a.ts', fn: 'close', breakIds: ['3', '4'] }),
  event('case.judged', { caseId: 'c2', harmless: ['4'] }),
  event('case.dropped', { caseId: 'c2', reason: 'the gate stayed <red>' }),
  event('wait', { ms: 3_900_000, reason: 'usage limit' }),
  event('shift.resumed', { downMs: 125_000, step: 'prove' }),
  event('shift.ended'),
];

describe('buildReport', () => {
  it('counts only what the events say', () => {
    const data = buildReport(events);
    expect(data).toMatchObject({ tested: 4, noticedBefore: 1, noticedNow: 2, ended: true, open: [] });
    expect(data.merged).toMatchObject([{ fn: 'Hub.create', url, breaks: [{ id: '2' }] }]);
    expect(data.dropped).toMatchObject([{ fn: 'close', reason: 'the gate stayed <red>' }]);
    expect(data.missed.map((item) => [item.id, item.harmless])).toEqual([['3', false], ['4', true]]);
    expect(data.waits).toMatchObject([{ ms: 3_900_000, reason: 'usage limit' }]);
    expect(data.crashes).toMatchObject([{ ms: 125_000, step: 'prove' }]);
  });

  it('lets the second sweep overrule a merged proof', () => {
    expect(buildReport([...events, tested('2', 'missed', 'after')]).noticedNow).toBe(1);
    expect(buildReport([...events, tested('3', 'timeout', 'after')]).noticedNow).toBe(3);
  });

  it('measures a crash and a wait from the log when no duration was written', () => {
    const data = buildReport([event('wait'), event('shift.resumed')]);
    expect(data.waits[0]?.ms).toBe(60_000);
    expect(data.crashes[0]?.ms).toBe(60_000);
  });
});

describe('renderMarkdown', () => {
  it('says the result first, then merged, wrong and remaining work', () => {
    const page = renderMarkdown(buildReport(events));
    expect(page.split('\n')[0]).toBe('I broke your code 4 times. Your tests noticed 1. Now they notice 2.');
    expect(page.indexOf('## Merged')).toBeLessThan(page.indexOf('## What went wrong'));
    expect(page.indexOf('## What went wrong')).toBeLessThan(page.indexOf('## Still needs a person'));
    expect(page).toContain('before `a < b`, after `a <= b`');
    expect(page).toContain('down for 2 min 5 s');
    expect(page).toContain('Waited 1 h 5 min');
    expect(page.split('## Still needs a person')[1]?.match(/Write a test/g)).toHaveLength(1);
  });

  it('is calm about an empty log', () => {
    const page = renderMarkdown(buildReport([]));
    expect(page).toContain('I have not broken your code yet.');
    expect(page).toContain('Nothing went wrong.');
    expect(page).toContain('has not ended');
  });
});

describe('renderHtml', () => {
  const page = renderHtml(buildReport(events));

  it('is one self-contained page for a phone', () => {
    expect(page).toContain('name="viewport"');
    expect(page).not.toMatch(/<script|<link|<img|@import|url\(|gradient/);
    expect(page).toContain(`<a href="${url}">`);
  });

  it('escapes text from the code and the log', () => {
    expect(page).toContain('a &lt;= b');
    expect(page).toContain('the gate stayed &lt;red&gt;');
  });

  it('does not link anything but web addresses', () => {
    const bad = renderHtml(buildReport([event('case.merged', { caseId: 'c', url: 'javascript:alert(1)' })]));
    expect(bad).not.toContain('href=');
  });
});
