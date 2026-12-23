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

const part = (page: string, title: string) => page.split(`## ${title}\n\n`)[1]?.split(/\n\n(?:## |<details>|Hobbs\. )/)[0] ?? '';
const bullets = (page: string, title: string) => part(page, title).split('\n').filter((line) => line.startsWith('- '));
const gap = (id: string, fn: string, line: number, op = 'condition', before = 'ready', after = 'false') =>
  event('break.tested', { sweep: 'before', id, file: 'src/a.ts', fn, line, op, before, after, verdict: 'missed' });

describe('renderMarkdown', () => {
  it('greets, says the result, then what to do, what went wrong and what was won', () => {
    const page = renderMarkdown(buildReport(events));
    expect(page.split('\n\n').slice(0, 2)).toEqual(['Good morning.', 'I broke your code 4 times. Your tests noticed 1. Now they notice 2.']);
    const order = ['## Needs you', '## What went wrong', '## What your tests notice now', '## Judged harmless', '<details>'].map((title) => page.indexOf(title));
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
      '2026-01-01 22:00 to 2026-01-02 06:00 UTC, 8 h 0 min. 0 pull requests merged, the Writer cost $1.25, no restart needed.',
    );
    expect(renderMarkdown(buildReport(events))).not.toContain('no restart needed');
    expect(renderMarkdown(buildReport(shift))).not.toContain('nobody touched it');
    expect(renderMarkdown(buildReport([written()]))).toContain('the Writer\'s cost was not logged');
    expect(renderMarkdown(buildReport([written(2), written()]))).toContain('the Writer cost at least $2.00');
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

  it('groups dropped cases by reason and cuts long ones at a word', () => {
    const drop = (caseId: string, fn: string) => event('case.dropped', { caseId, fn, reason: 'word '.repeat(60) });
    const lines = bullets(renderMarkdown(buildReport([drop('1', 'open'), drop('2', 'close')])), 'What went wrong');
    expect(lines).toEqual([`- Gave up on 2 cases (\`open\`, \`close\`): ${'word '.repeat(31).trim()}...`]);
  });

  it('treats reasons that differ only in the run as one and drops the test path', () => {
    const drop = (run: number) => event('case.dropped', { caseId: `r${run}`, fn: `f${run}`, reason: `the tests failed (run ${run} of 3): sample/tests/a.hobbs.test.ts > limits keeps 3` });
    const lines = bullets(renderMarkdown(buildReport([drop(1), drop(2), drop(3)])), 'What went wrong');
    expect(lines).toEqual(['- Gave up on 3 cases (`f1`, `f2`, `f3`): the tests failed: limits keeps 3.']);
  });

  it('cleans a very long reason without backtracking', () => {
    // The spaces caught the run number pattern, the unbroken word the test path pattern.
    const reason = ' '.repeat(100_000) + 'a'.repeat(100_000);
    const data = buildReport([event('case.dropped', { caseId: 'c', fn: 'open', reason })]);
    const started = performance.now();
    const page = renderMarkdown(data);
    expect(performance.now() - started).toBeLessThan(500);
    expect(page).toContain('Gave up on 1 case (`open`)');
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

  it('says how often and how fast the same break was opened', () => {
    const at = (time: string, caseId: string): Event => ({
      t: `2026-01-01T${time}:00.000Z`, kind: 'case.opened', case: { id: caseId, fn: 'Hub.create', breaks: [change('9')] },
    });
    const log = [at('11:06', 'a'), at('11:07', 'b'), at('11:08', 'c')];
    expect(bullets(renderMarkdown(buildReport(log)), 'What went wrong')).toEqual([
      '- I opened the same break 3 times in 2 min 0 s: `Hub.create` in src/a.ts, line 3: `a < b` becoming `a <= b`.',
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
    expect(page).not.toContain('I only add tests');
    expect(renderHtml(buildReport([]))).not.toMatch(/<footer>|<svg/);
  });

  it('signs off on the last line', () => {
    expect(renderMarkdown(buildReport(events)).trimEnd().split('\n').at(-1)).toBe('Hobbs. I only add tests. Your code is as you left it.');
  });

  const merged = (id: string, ops: string[]) => [
    event('case.opened', { case: { id, fn: id, breaks: ops.map((op, index) => ({ ...change(`${id}-${index}`), op })) } }),
    event('case.proved', { caseId: id, ok: true, catches: ops.map((_, index) => `${id}-${index}`) }),
    event('case.merged', { caseId: id }),
  ];

  it('shows the six strongest new tests and folds the others away', () => {
    const log = [
      ...['n1', 'n2', 'n3', 'n4', 'n5'].flatMap((id) => merged(id, ['number'])),
      ...merged('clear', ['condition']),
      ...merged('double', ['number', 'number']),
      tested('side', 'missed'), tested('side', 'caught', 'after'),
    ];
    const page = renderMarkdown(buildReport(log));
    const open = bullets(page, 'What your tests notice now');
    expect(open.map((line) => line.split(',')[0])).toEqual(['- `double`', '- `clear`', '- `n1`', '- `n2`', '- `n3`', '- `n4`', '- The new tests also caught 1 break on the side']);
    expect(page).toContain('own.\n\n<details>\n<summary>The other 1 new test</summary>\n\n- `n5`, catches 1 break\n\n</details>');
    expect(renderHtml(buildReport(log))).toContain('own.</li></ul>\n<details>\n<summary>The other 1 new test</summary>\n<ul><li><code>n5</code>, catches 1 break</li></ul>\n</details></section>');
    expect(renderMarkdown(buildReport(log.slice(3)))).not.toContain('The other');
  });

  const at = (time: string, kind: EventKind, data = {}): Event => ({ t: `2026-01-01T${time}Z`, kind, ...data });

  it('says when a stopped shift was picked up, with the date only on another day', () => {
    const log = [at('22:00:00', 'shift.started'), at('23:10:00', 'shift.resumed', { downMs: 15_000, inFlight: 'case 225e9a64 at write' })];
    expect(renderMarkdown(buildReport(log))).toContain('- Stopped during case 225e9a64 at write, down for 15 s. Picked it up at 23:10 UTC from that step.');
    const next: Event = { t: '2026-01-02T01:05:00Z', kind: 'shift.resumed', downMs: 1000 };
    expect(renderMarkdown(buildReport([...log, next]))).toContain('Picked it up at 2026-01-02 01:05 UTC from that step.');
  });

  it('tells stops during the same step in one line', () => {
    const stop = (time: string, step: string) => at(time, 'shift.resumed', { downMs: 60_000, inFlight: step });
    const log = [at('00:00:00', 'shift.started'), stop('01:01:00', 'sweep before'), stop('01:10:00', 'sweep before'), stop('01:32:00', 'sweep before'), stop('02:00:00', 'sweep after')];
    expect(bullets(renderMarkdown(buildReport(log)), 'What went wrong')).toEqual([
      '- Stopped 3 times in 32 min 0 s during sweep before, down for 3 min 0 s in all. Picked it up each time.',
      '- Stopped during sweep after, down for 1 min 0 s. Picked it up at 02:00 UTC from that step.',
    ]);
  });

  it('names a break that took the shift down', () => {
    const skipped = event('break.tested', { sweep: 'before', ...change('d'), verdict: 'invalid', reason: 'took the shift down twice' });
    expect(bullets(renderMarkdown(buildReport([skipped])), 'What went wrong')).toEqual([
      '- Skipped a break in src/a.ts, line 3: `a < b` becoming `a <= b`. It took the shift down twice.',
    ]);
  });

  it('tells how the night went and leaves the model limit out of what went wrong', () => {
    const log = [
      at('00:00:00', 'shift.started'),
      at('01:00:00', 'wait', { ms: 7_200_000, reason: 'model limit' }),
      at('03:30:00', 'wait', { ms: 600_000, reason: 'GitHub unreachable' }),
      at('04:00:00', 'shift.ended'),
    ];
    const page = renderMarkdown(buildReport(log));
    expect(page.split('\n\n')[3]).toBe('Worked 1 h 50 min, slept 2 h 10 min waiting for the model limit and other things.');
    expect(part(page, 'What went wrong')).toBe('- Waited 10 min 0 s in total, 1 time: GitHub unreachable.');
  });

  it('counts a crash during a wait once, as down', () => {
    const log = [
      at('00:00:00', 'shift.started'),
      at('01:00:00', 'wait', { ms: 7_200_000, reason: 'model limit' }),
      at('02:00:00', 'shift.resumed', { downMs: 600_000 }),
      at('04:00:00', 'shift.ended'),
    ];
    const data = buildReport(log);
    expect(renderMarkdown(data)).toContain('Worked 3 h 0 min, slept 50 min 0 s waiting for the model limit, was down 10 min 0 s.');
    expect(renderHtml(data)).toContain('<figcaption>Brass: working (3 h 0 min). Grey: asleep, waiting for the model limit (50 min 0 s). Gap: the process was down (10 min 0 s).</figcaption>');
  });

  it('does not call it work when it only watched for new commits', () => {
    const log = [
      at('00:00:00', 'shift.started'),
      at('02:00:00', 'break.tested', { sweep: 'after', ...change('1'), verdict: 'caught' }),
      at('03:00:00', 'shift.resumed', { downMs: 600_000 }),
      at('04:00:00', 'shift.ended'),
    ];
    const data = buildReport(log);
    expect(renderMarkdown(data)).toContain('Worked 2 h 0 min, watched for new commits 1 h 50 min with nothing left to do, was down 10 min 0 s.');
    expect(renderHtml(data)).toContain('<figcaption>Brass: working (2 h 0 min). Faint: done, watching for new commits (1 h 50 min). Gap: the process was down (10 min 0 s).</figcaption>');
  });

  it('does not tell of a watch that lasted a moment', () => {
    const log = [
      at('00:00:00', 'shift.started'),
      at('02:00:00', 'break.tested', { sweep: 'after', ...change('1'), verdict: 'caught' }),
      at('02:00:13', 'shift.ended'),
    ];
    expect(renderMarkdown(buildReport(log))).not.toContain('watched');
  });
});

describe('more than one file', () => {
  const long = `src/${'deeply/'.repeat(8)}nested-module-name.ts`;
  const on = (id: string, file: string, verdict: string) =>
    event('break.tested', { sweep: 'before', ...change(id), file, fn: `fn${id}`, verdict });
  // The long name is tested first, although src/a.ts sorts before it.
  const log = [
    on('z1', long, 'caught'), on('z2', long, 'missed'),
    on('a1', 'src/a.ts', 'missed'), on('a2', 'src/a.ts', 'missed'), on('a3', 'src/a.ts', 'invalid'),
    event('case.opened', { case: { id: 'm', file: 'src/a.ts', fn: 'fna1', breaks: [{ ...change('a1'), fn: 'fna1' }] } }),
    event('case.proved', { caseId: 'm', ok: true, catches: ['a1'] }),
    event('case.merged', { caseId: 'm', url, title: 'Notice when a breaks' }),
    event('case.pr', { caseId: 'o', file: long, fn: 'open', url }),
  ];
  const data = buildReport(log);
  const markdown = renderMarkdown(data);
  const html = renderHtml(data);

  it('adds a table by file, after what needs you, in the order first tested', () => {
    expect(markdown.indexOf('## Needs you')).toBeLessThan(markdown.indexOf('## File by file'));
    expect(markdown.indexOf('## File by file')).toBeLessThan(markdown.indexOf('## What went wrong'));
    expect(part(markdown, 'File by file').split('\n').slice(2)).toEqual([
      `| ${long} | 2 | 1 | 1 | 0 |`, '| src/a.ts | 2 | 0 | 1 | 1 |', '| all | 4 | 1 | 2 | 1 |',
    ]);
    expect(html).toContain('<rect class="was" x="0.00" y="0" width="50.00" height="4"/>');
    expect(html).toContain('<rect class="added" x="0.00" y="0" width="50.00" height="4"/>');
    expect(html).toContain('<span title="all">all</span>');
  });

  it('starts a new row of pins for every file, under its name cut in the middle', () => {
    const figure = html.slice(html.indexOf('<figure>'), html.indexOf('</figure>'));
    expect(figure.match(/<svg viewBox="0 0 300 24"/g)).toHaveLength(2);
    expect(figure.match(/<figcaption>/g)).toHaveLength(1);
    expect(figure).toContain('>src/deeply/deeply/de…sted-module-name.ts</p>');
    expect(html).toContain('>src/deeply/d…ule-name.ts</span>');
  });

  it('names the file wherever a line names a function', () => {
    expect(part(markdown, 'Needs you')).toContain(`[open](<${url}>) in ${long}`);
    expect(part(markdown, 'Needs you')).toContain('`fna2` in src/a.ts: 1 missed break');
    expect(part(markdown, 'What your tests notice now')).toContain('`fna1` in src/a.ts, catches 1 break');
  });

  it('changes nothing for one file', () => {
    const page = renderHtml(buildReport(events));
    expect(renderMarkdown(buildReport(events))).not.toContain('File by file');
    expect(page).not.toMatch(/class="files?"|\.files/);
  });
});

describe('spare models', () => {
  const limit = (from: string, to: string, reason = 'limit') => event('model.changed', { from, to, reason, toProvider: to === 'haiku' ? undefined : 'p' });
  const written = (id: string, model: string, provider?: string, attempt = 1) => event('case.written', { caseId: id, attempt, model, provider, costUsd: 0.5 });
  const merge = (id: string) => event('case.merged', { caseId: id, attempt: 1 });
  const wrong = (log: Event[]) => bullets(renderMarkdown(buildReport(log)), 'What went wrong');

  it('says how often the limit was hit and who wrote the tests instead', () => {
    const log = [limit('haiku', 'gemini'), limit('gemini', 'haiku', 'back'), limit('haiku', 'gemini'), written('1', 'haiku'), merge('1'), written('2', 'gemini', 'p'), merge('2')];
    expect(wrong(log)).toEqual(['- haiku ran into its usage limit 2 times. gemini took over and wrote 1 of the 2 tests.']);
    expect(wrong([limit('haiku', 'gemini', 'failed')])).toEqual([]);
  });

  it('names several spares with their numbers, by the merged attempt', () => {
    const log = [
      limit('haiku', 'gemini'), limit('gemini', 'llama'),
      written('1', 'gemini', 'p'), written('1', 'llama', 'p', 2), merge('1'), written('2', 'llama', 'p'), merge('2'),
    ];
    expect(wrong(log)).toEqual(['- haiku ran into its usage limit 1 time, gemini 1 time. Spare models took over: gemini wrote 1, llama wrote 1 of the 2 tests.']);
  });

  it('does not price the runs of a spare', () => {
    const page = renderMarkdown(buildReport([written('1', 'haiku'), written('2', 'gemini', 'p')]));
    expect(page).toContain('the Writer cost $0.50 plus 1 run on spare models');
  });

  it('leaves out the sentence about sleeping when nobody slept', () => {
    const log = [event('shift.started'), event('shift.ended')];
    expect(renderMarkdown(buildReport(log))).not.toContain('Worked');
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

  it('greets quietly, signs off and orders the sections like the markdown', () => {
    expect(page).toContain('<p class="hello">Good morning.</p>\n<h1>');
    expect(page).toContain('<footer>Hobbs. I only add tests. Your code is as you left it.</footer>\n</main>');
    expect([...page.matchAll(/<h2>([^<]+)/g)].map((match) => match[1])).toEqual(['Needs you', 'What went wrong', 'What your tests notice now', 'Judged harmless']);
  });

  it('says on each pin what its break was', () => {
    const numbered = event('break.tested', { sweep: 'before', ...change('n'), fn: '(module)', line: 11, before: '12', after: '13', verdict: 'missed' });
    const caught = tested('n', 'caught', 'after');
    const html = renderHtml(buildReport([numbered, { ...caught, fn: '(module)', line: 11, before: '12', after: '13' }]));
    expect(html).toContain('<title>line 11, top level: 12 becoming 13, noticed since tonight</title></line>');
    expect(page).toContain('<title>line 3, Hub.create: a &lt; b becoming a &lt;= b, still missed</title></circle>');
  });

  it('draws the night under the pins, with a gap even for a short stop', () => {
    const log = [
      { t: '2026-01-01T00:00:00Z', kind: 'shift.started' as const },
      { t: '2026-01-01T10:00:00Z', kind: 'shift.resumed' as const, downMs: 15_000 },
      { t: '2026-01-01T12:00:00Z', kind: 'shift.ended' as const },
    ];
    const html = renderHtml(buildReport([tested('1', 'caught'), ...log]));
    expect(html).toMatch(/<\/figure>\n<figure class="night">\n<svg viewBox="0 0 350 10"/);
    expect(html).toMatch(/<rect class="down" x="[\d.]+" y="0" width="1.00"/);
    expect(html).not.toContain('class="sleep" x');
    expect(html).not.toContain('Grey:');
    expect(renderHtml(buildReport([]))).not.toContain('class="night"');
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
