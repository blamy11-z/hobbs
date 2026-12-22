import type { Event, Verdict } from './types.ts';

export interface ReportBreak { id: string; file: string; line: number; fn: string; before: string; after: string }
export interface ReportCase { id: string; file: string; fn: string; breaks: ReportBreak[]; url?: string; reason?: string }
export interface Report {
  tested: number;
  noticedBefore: number;
  noticedNow: number;
  ended: boolean;
  merged: ReportCase[];
  dropped: ReportCase[];
  open: ReportCase[];
  waits: { at: string; ms: number; reason: string }[];
  crashes: { at: string; ms: number; step: string }[];
  missed: (ReportBreak & { harmless: boolean })[];
}

interface CaseState extends ReportCase { breakIds: string[]; catches: string[]; merged: boolean }

interface State {
  before: Map<string, Verdict>;
  after: Map<string, Verdict>;
  breaks: Map<string, ReportBreak>;
  cases: Map<string, CaseState>;
  harmless: Set<string>;
  waits: Report['waits'];
  crashes: Report['crashes'];
  ended: boolean;
}

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  return value !== null && typeof value === 'object' ? (value as Fields) : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown, fallback = ''): string {
  if (Array.isArray(value)) return value.map((item) => text(item)).join('; ') || fallback;
  return typeof value === 'string' && value !== '' ? value : fallback;
}

function toBreak(value: unknown): ReportBreak {
  const data = fields(value);
  return {
    id: text(data.id), file: text(data.file), line: Number(data.line) || 0,
    fn: text(data.fn), before: text(data.before), after: text(data.after),
  };
}

function remember(state: State, value: unknown): string {
  const item = toBreak(value);
  if (item.id !== '' && item.file !== '') state.breaks.set(item.id, item);
  return item.id;
}

function caseFor(state: State, data: Fields): CaseState {
  const nested = fields(data.case);
  const id = text(data.caseId, text(nested.id, text(data.case, text(data.id))));
  let found = state.cases.get(id);
  if (!found) {
    found = { id, file: '', fn: '', breaks: [], breakIds: [], catches: [], merged: false };
    state.cases.set(id, found);
  }
  found.file = text(nested.file, text(data.file, found.file));
  found.fn = text(nested.fn, text(data.fn, found.fn));
  found.url = text(data.url, found.url) || undefined;
  return found;
}

function breakTested(state: State, event: Event): void {
  const data = fields(event.break ?? event);
  const id = remember(state, data);
  const sweep = event.sweep === 'after' ? state.after : state.before;
  sweep.set(id, (event.verdict ?? data.verdict) as Verdict);
}

function caseOpened(state: State, event: Event): void {
  const item = caseFor(state, event);
  const breaks = list(fields(event.case).breaks ?? event.breaks);
  const ids = breaks.map((value) => (typeof value === 'string' ? value : remember(state, value)));
  item.breakIds = ids.length > 0 ? ids : list(event.breakIds).map(String);
}

function caseJudged(state: State, event: Event): void {
  caseFor(state, event);
  for (const id of list(event.harmless)) state.harmless.add(String(id));
  for (const value of list(event.judgments)) {
    const judgment = fields(value);
    if (judgment.real === false || judgment.harmless === true) state.harmless.add(text(judgment.id, text(judgment.breakId)));
  }
}

// Falls back to the neighbouring event when the duration was not logged.
function span(from: string | undefined, to: string | undefined): number {
  return Math.max(0, Date.parse(to ?? '') - Date.parse(from ?? '')) || 0;
}

function waited(state: State, event: Event, next: Event | undefined): void {
  const until = text(event.until, text(event.resetsAt));
  const planned = until ? span(event.t, until) : span(event.t, next?.t);
  const ms = typeof event.ms === 'number' ? event.ms : planned;
  state.waits.push({ at: event.t, ms, reason: text(event.reason, 'no reason logged') });
}

function resumed(state: State, event: Event, previous: Event | undefined): void {
  const ms = typeof event.downMs === 'number' ? event.downMs : span(previous?.t, event.t);
  state.crashes.push({ at: event.t, ms, step: text(event.inFlight, text(event.step, 'unknown step')) });
}

function apply(state: State, events: Event[], index: number): void {
  const event = events[index]!;
  switch (event.kind) {
    case 'break.tested': breakTested(state, event); break;
    case 'case.opened': caseOpened(state, event); break;
    case 'case.judged': caseJudged(state, event); break;
    case 'case.proved': {
      const item = caseFor(state, event);
      if (event.ok !== false) item.catches = list(event.catches).map(String);
      break;
    }
    case 'case.pr':
    case 'case.gate':
    case 'case.written': caseFor(state, event); break;
    case 'case.merged': caseFor(state, event).merged = true; break;
    case 'case.dropped': caseFor(state, event).reason = text(event.reason, text(event.reasons, 'no reason logged')); break;
    case 'wait': waited(state, event, events[index + 1]); break;
    case 'shift.resumed': resumed(state, event, events[index - 1]); state.ended = false; break;
    case 'shift.ended': state.ended = true; break;
    case 'shift.started': break;
  }
}

const noticed = (verdict: Verdict | undefined) => verdict === 'caught' || verdict === 'timeout';

// The second sweep is the authority; until it reaches a break, a merged proof stands in.
function verdictNow(state: State, id: string, fixed: Set<string>): boolean {
  const after = state.after.get(id);
  if (after !== undefined && after !== 'invalid') return noticed(after);
  return noticed(state.before.get(id)) || fixed.has(id);
}

function finished(state: State, item: CaseState): ReportCase {
  const ids = item.catches.length > 0 ? item.catches : item.breakIds;
  const breaks = ids.flatMap((id) => state.breaks.get(id) ?? []);
  return {
    id: item.id, file: item.file || breaks[0]?.file || '', fn: item.fn || breaks[0]?.fn || '',
    breaks, url: item.url, reason: item.reason,
  };
}

export function buildReport(events: Event[]): Report {
  const state: State = {
    before: new Map(), after: new Map(), breaks: new Map(), cases: new Map(),
    harmless: new Set(), waits: [], crashes: [], ended: false,
  };
  events.forEach((_, index) => apply(state, events, index));
  const cases = [...state.cases.values()];
  const fixed = new Set(cases.filter((item) => item.merged).flatMap((item) => item.catches));
  const ids = [...state.before].filter(([, verdict]) => verdict !== 'invalid').map(([id]) => id);
  const missedIds = ids.filter((id) => !verdictNow(state, id, fixed));
  return {
    tested: ids.length,
    noticedBefore: ids.filter((id) => noticed(state.before.get(id))).length,
    noticedNow: ids.length - missedIds.length,
    ended: state.ended,
    merged: cases.filter((item) => item.merged).map((item) => finished(state, item)),
    dropped: cases.filter((item) => !item.merged && item.reason !== undefined).map((item) => finished(state, item)),
    open: cases.filter((item) => !item.merged && item.reason === undefined).map((item) => finished(state, item)),
    waits: state.waits,
    crashes: state.crashes,
    missed: missedIds.flatMap((id) => {
      const item = state.breaks.get(id);
      return item ? [{ ...item, harmless: state.harmless.has(id) }] : [];
    }),
  };
}

function headline(data: Report): string {
  if (data.tested === 0) return 'I have not broken your code yet.';
  const times = data.tested === 1 ? 'once' : `${data.tested} times`;
  return `I broke your code ${times}. Your tests noticed ${data.noticedBefore}. Now they notice ${data.noticedNow}.`;
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${seconds % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// One outline shared by both formats, so that they cannot say different things.
type Part = string | { code: string } | { link: string };
interface Item { line: Part[]; changes: ReportBreak[] }
interface Section { title: string; empty: string; items: Item[] }

const item = (line: Part[], changes: ReportBreak[] = []): Item => ({ line, changes });
const place = (value: ReportBreak): Part[] => [{ code: value.fn || '(module)' }, ` in ${value.file}, line ${value.line}`];
const subject = (value: ReportCase): Part[] => [{ code: value.fn || value.id }, value.file ? ` in ${value.file}` : ''];
const link = (value: ReportCase): Part[] => (value.url ? [' ', { link: value.url }] : []);

function wentWrong(data: Report): Item[] {
  return [
    ...data.dropped.map((value) => item(['Gave up on ', ...subject(value), `: ${value.reason}`, ...link(value)])),
    ...data.crashes.map((value) => item([`Stopped unexpectedly and was down for ${duration(value.ms)}, during ${value.step}. Resumed at ${value.at}.`])),
    ...data.waits.map((value) => item([`Waited ${duration(value.ms)} from ${value.at}: ${value.reason}`])),
    ...data.missed.map((value) => item(
      ['Still missed: ', ...place(value), value.harmless ? ' (judged harmless)' : ''],
      [value],
    )),
  ];
}

function needsPerson(data: Report): Item[] {
  const covered = new Set(data.open.flatMap((value) => value.breaks.map((change) => change.id)));
  return [
    ...data.open.map((value) => item(['Not merged yet: ', ...subject(value), ...link(value)])),
    ...data.missed
      .filter((value) => !value.harmless && !covered.has(value.id))
      .map((value) => item(['Write a test for ', ...place(value)])),
  ];
}

function sections(data: Report): Section[] {
  const merged = data.merged.map((value) => item([...subject(value), ...link(value)], value.breaks));
  return [
    { title: 'Merged', empty: 'No tests were merged.', items: merged },
    { title: 'What went wrong', empty: 'Nothing went wrong.', items: wentWrong(data) },
    { title: 'Still needs a person', empty: 'Nothing.', items: needsPerson(data) },
  ];
}

const oneLine = (value: string) => value.replace(/\s+/g, ' ');

function markdownCode(value: string): string {
  const flat = oneLine(value);
  const runs = flat.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((run) => run.length)) + 1);
  const pad = flat === '' || flat.startsWith('`') || flat.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${flat}${pad}${fence}`;
}

function markdownPart(part: Part): string {
  if (typeof part === 'string') return oneLine(part).replace(/[\\`*_[\]<>]/g, '\\$&');
  return 'code' in part ? markdownCode(part.code) : `<${part.link}>`;
}

function markdownItem(value: Item): string {
  const changes = value.changes.map((change) => `\n  - before ${markdownCode(change.before)}, after ${markdownCode(change.after)}`);
  return `- ${value.line.map(markdownPart).join('')}${changes.join('')}`;
}

export function renderMarkdown(data: Report): string {
  const body = sections(data).map((section) => {
    const items = section.items.map(markdownItem).join('\n') || section.empty;
    return `## ${section.title}\n\n${items}`;
  });
  const running = data.ended ? [] : ['The shift has not ended; these numbers are from so far.'];
  return `${[headline(data), ...running, ...body].join('\n\n')}\n`;
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ENTITIES[char]!);

function htmlPart(part: Part): string {
  if (typeof part === 'string') return escapeHtml(part);
  if ('code' in part) return `<code>${escapeHtml(part.code)}</code>`;
  const url = escapeHtml(part.link);
  // Anything but a web address stays plain text.
  return /^https?:\/\//.test(part.link) ? `<a href="${url}">${url}</a>` : url;
}

function htmlItem(value: Item): string {
  const changes = value.changes.map((change) =>
    `<dl><dt>before</dt><dd><code>${escapeHtml(change.before)}</code></dd><dt>after</dt><dd><code>${escapeHtml(change.after)}</code></dd></dl>`);
  return `<li><p>${value.line.map(htmlPart).join('')}</p>${changes.join('')}</li>`;
}

function htmlSection(section: Section): string {
  const content = section.items.length > 0 ? `<ul>${section.items.map(htmlItem).join('\n')}</ul>` : `<p>${section.empty}</p>`;
  return `<section><h2>${section.title}</h2>\n${content}</section>`;
}

const STYLE = `
body { margin: 0; background: #eef2f5; color: #1b222c; font: 1rem/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { max-width: 42rem; margin: 0 auto; padding: 1.5rem 1.1rem 3rem; overflow-wrap: anywhere; }
h1 { font-size: 1.5rem; line-height: 1.3; margin: 0 0 1.5rem; }
h2 { font-size: 1.05rem; color: #775a1c; border-bottom: 1px solid #775a1c; padding-bottom: .25rem; margin: 2rem 0 .75rem; }
ul { list-style: none; margin: 0; padding: 0; }
li { padding: .6rem 0; border-bottom: 1px solid #d3dbe2; }
p { margin: 0; }
a { color: #775a1c; }
code { font: .9em ui-monospace, Consolas, Menlo, monospace; white-space: pre-wrap; }
dl { display: grid; grid-template-columns: 4rem 1fr; margin: .35rem 0 0; }
dt { color: #526070; }
dd { margin: 0; min-width: 0; }
`;

export function renderHtml(data: Report): string {
  const running = data.ended ? '' : '<p>The shift has not ended; these numbers are from so far.</p>\n';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hobbs report</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${escapeHtml(headline(data))}</h1>
${running}${sections(data).map(htmlSection).join('\n')}
</main>
</body>
</html>
`;
}
