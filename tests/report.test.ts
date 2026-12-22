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

const part = (page: string, title: string) => page.split(`## ${title}\n\n`)[1]?.split(/\n\n(?:## |<details>)/)[0] ?? '';
const bullets = (page: string, title: string) => part(page, title).split('\n').filter((line) => line.startsWith('- '));
const gap = (id: string, fn: string, line: number, op = 'condition', before = 'ready', after = 'false') =>
  event('break.tested', { sweep: 'before', id, file: 'src/a.ts', fn, line, op, before, after, verdict: 'missed' });

describe('renderMarkdown', () => {
  it('says the result first, then what was won, what to do and what went wrong', () => {
    const page = renderMarkdown(buildReport(events));
    expect(page.split('\n')[0]).toBe('I broke your code 4 times. Your tests noticed 1. Now they notice 2.');
    const order = ['## What your tests notice now', '## Needs you', '## What went wrong', '## Judged harmless', '<details>'].map((title) => page.indexOf(title));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
    expect(part(page, 'What went wrong')).toContain('down for 2 min 5 s');
    expect(part(page, 'What went wrong')).toContain('Waited 1 h 5 min in total, 1 time: usage limit.');
    expect(part(page, 'Judged harmless')).toContain('1 break');
    expect(page).toContain('| 3 | `Hub.create` |'.replace('`Hub.create`', 'Hub.create'));
  });

  it('names a merged pull request by its title', () => {
    const merged = event('case.merged', { caseId: 'c1', title: 'Notice when a null sticker breaks the load' });
    const page = renderMarkdown(buildReport([...events, merged]));
    expect(part(page, 'What your tests notice now')).toBe(`- [A null sticker breaks the load](<${url}>): \`Hub.create\`, catches 1 break`);
  });

  it('falls back to the function name without a title', () => {
    const page = renderMarkdown(buildReport(events));
    expect(part(page, 'What your tests notice now')).toBe(`- [Hub.create](<${url}>), catches 1 break`);
  });

  it('tells when the shift ran, what it cost and whether anybody touched it', () => {
    const written = (costUsd?: number) => event('case.written', { caseId: 'c', costUsd });
    const shift = [
      { t: '2026-01-01T22:00:00.000Z', kind: 'shift.started' as const }, written(1.2), written(0.05),
      { t: '2026-01-02T06:00:00.000Z', kind: 'shift.ended' as const },
    ];
    expect(renderMarkdown(buildReport(shift))).toContain(
      '2026-01-01 22:00 to 2026-01-02 06:00 UTC, 8 h 0 min. 0 pull requests merged, models cost $1.25, nobody touched it.',
    );
    expect(renderMarkdown(buildReport(events))).not.toContain('nobody touched it');
    expect(renderMarkdown(buildReport([written()]))).toContain('model cost not logged');
    expect(renderMarkdown(buildReport([written(2), written()]))).toContain('models cost at least $2.00');
  });

  it('asks for at most five things, open pull requests first', () => {
    const open = event('case.pr', { caseId: 'p', fn: 'waiting', url });
    const gaps = ['a', 'b', 'c', 'd', 'e'].map((fn, index) => gap(`g${index}`, fn, index + 20));
    const big = [gap('x1', 'big', 11, 'number', '1', '2'), gap('x2', 'big', 12), gap('x3', 'big', 13, 'call', 'save()', ';')];
    const limit = gap('k', '(module)', 2, 'number', '80', '81');
    const lines = bullets(renderMarkdown(buildReport([...gaps, ...big, limit, open])), 'Needs you');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('Open, not merged: [waiting]');
    expect(lines[1]).toBe('- `big`: 3 missed breaks, lines 11-13. Try line 12, `ready` becoming `false`.');
    expect(lines[3]).toContain('1 limit at the top level (line 2) can be off by one');
    expect(lines[4]).toContain('4 more functions');
  });

  it('groups dropped cases by reason and cuts long ones', () => {
    const drop = (caseId: string, fn: string) => event('case.dropped', { caseId, fn, reason: 'x'.repeat(300) });
    const lines = bullets(renderMarkdown(buildReport([drop('1', 'open'), drop('2', 'close')])), 'What went wrong');
    expect(lines).toEqual([`- Gave up on 2 cases (\`open\`, \`close\`): ${'x'.repeat(157)}...`]);
  });

  it('counts breaks caught on the side instead of calling them a failure', () => {
    const log = [
      ...events,
      event('case.opened', { caseId: 'c3', breakIds: ['3'] }),
      event('case.dropped', { caseId: 'c3', reason: 'already caught' }),
      tested('3', 'caught', 'after'),
    ];
    const page = renderMarkdown(buildReport(log));
    expect(bullets(page, 'What your tests notice now').at(-1)).toBe('- The new tests also caught 1 break on the side, without a pull request of its own.');
    expect(part(page, 'What went wrong')).not.toContain('already caught');
    expect(part(page, 'What went wrong')).not.toContain('was opened');
    // The newest verdict counts.
    expect(buildReport([...log, tested('3', 'missed', 'after')]).caughtOnTheSide).toBe(0);
  });

  it('names a break that was opened more than twice, and when', () => {
    const at = (time: string, caseId: string): Event => ({
      t: `2026-01-01T${time}:00.000Z`, kind: 'case.opened', case: { id: caseId, fn: 'Hub.create', breaks: [change('9')] },
    });
    const log = [at('11:06', 'a'), at('11:07', 'b'), at('11:08', 'c')];
    expect(bullets(renderMarkdown(buildReport(log)), 'What went wrong')).toEqual([
      '- `Hub.create` in src/a.ts, line 3: `a < b` becoming `a <= b`, was opened 3 times between 2026-01-01 11:06 and 2026-01-01 11:08 UTC.',
    ]);
    expect(buildReport(log.slice(1)).reopened).toEqual([]);
  });

  it('lets a merged proof stand over an older recheck that saw the break missed', () => {
    const log = [
      tested('1', 'missed'), tested('1', 'missed', 'after'),
      event('case.proved', { caseId: 'c', ok: true, catches: ['1'] }), event('case.merged', { caseId: 'c' }),
    ];
    expect(buildReport(log).noticedNow).toBe(1);
  });

  it('says how long the longest stretch without a restart was', () => {
    const at = (time: string, kind: EventKind, data = {}): Event => ({ t: `2026-01-01T${time}:00.000Z`, kind, ...data });
    const log = [
      at('00:00', 'shift.started'), at('01:00', 'shift.resumed', { downMs: 600_000 }),
      at('03:30', 'shift.resumed', { downMs: 60_000 }), at('04:00', 'shift.ended'),
    ];
    expect(renderMarkdown(buildReport(log))).toContain('The longest stretch without a restart was 2 h 29 min.');
    expect(renderMarkdown(buildReport([at('00:00', 'shift.started')]))).not.toContain('longest stretch');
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

  it('draws one pin per break and keeps the full list closed', () => {
    const svg = page.slice(page.indexOf('<svg'), page.indexOf('</svg>'));
    expect(svg).toContain('<title>4 breaks');
    expect(svg.match(/class="before"/g)).toHaveLength(1);
    expect(svg.match(/class="tonight"/g)).toHaveLength(1);
    expect(svg.match(/class="missed"/g)).toHaveLength(2);
    expect(page).toContain('<details>\n<summary>Every break still missed (2)');
    expect(page).toContain('<meta name="color-scheme" content="light dark">');
  });

  it('wraps many pins into rows of equal length', () => {
    const many = Array.from({ length: 441 }, (_, index) => tested(`p${index}`, 'caught'));
    expect(renderHtml(buildReport(many))).toContain('viewBox="0 0 315 168"');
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
