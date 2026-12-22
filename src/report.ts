import type { Event, Verdict } from './types.ts';

export interface ReportBreak { id: string; file: string; line: number; column: number; fn: string; op: string; before: string; after: string }
export interface ReportCase { id: string; file: string; fn: string; breaks: ReportBreak[]; caught: number; title?: string; url?: string; reason?: string }
export type Pin = 'before' | 'tonight' | 'missed';
export interface Report {
  tested: number;
  noticedBefore: number;
  noticedNow: number;
  ended: boolean;
  from?: string;
  to?: string;
  // Undefined when cases were written but none of them logged a price.
  cost?: number;
  unpriced: number;
  merged: ReportCase[];
  dropped: ReportCase[];
  open: ReportCase[];
  waits: { at: string; ms: number; reason: string }[];
  crashes: { at: string; ms: number; step: string }[];
  // Only when the shift was restarted at least once.
  longestStretch?: number;
  // Missed in the first sweep and caught now, without a merged case of their own.
  caughtOnTheSide: number;
  // Breaks opened more than twice.
  reopened: (ReportBreak & { times: number; from: string; to: string })[];
  missed: (ReportBreak & { harmless: boolean })[];
  // One per break, in source order.
  pins: Pin[];
}

interface CaseState {
  id: string; file: string; fn: string; title?: string; url?: string; reason?: string;
  breakIds: string[]; catches: string[]; merged: boolean;
}

interface State {
  before: Map<string, Verdict>;
  after: Map<string, Verdict>;
  newest: Map<string, Verdict>;
  // When each break was put into a case.
  openings: Map<string, string[]>;
  breaks: Map<string, ReportBreak>;
  cases: Map<string, CaseState>;
  harmless: Set<string>;
  waits: Report['waits'];
  crashes: Report['crashes'];
  written: number[];
  unpriced: number;
  ended: boolean;
  startedAt?: string;
  endedAt?: string;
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
    id: text(data.id), file: text(data.file), line: Number(data.line) || 0, column: Number(data.column) || 0,
    fn: text(data.fn), op: text(data.op), before: text(data.before), after: text(data.after),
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
    found = { id, file: '', fn: '', breakIds: [], catches: [], merged: false };
    state.cases.set(id, found);
  }
  found.file = text(nested.file, text(data.file, found.file));
  found.fn = text(nested.fn, text(data.fn, found.fn));
  found.title = text(data.title, found.title) || undefined;
  found.url = text(data.url, found.url) || undefined;
  return found;
}

function breakTested(state: State, event: Event): void {
  const data = fields(event.break ?? event);
  const id = remember(state, data);
  const sweep = event.sweep === 'after' ? state.after : state.before;
  sweep.set(id, (event.verdict ?? data.verdict) as Verdict);
  state.newest.set(id, (event.verdict ?? data.verdict) as Verdict);
}

function caseOpened(state: State, event: Event): void {
  const item = caseFor(state, event);
  const breaks = list(fields(event.case).breaks ?? event.breaks);
  const ids = breaks.map((value) => (typeof value === 'string' ? value : remember(state, value)));
  item.breakIds = ids.length > 0 ? ids : list(event.breakIds).map(String);
  for (const id of item.breakIds) state.openings.set(id, [...(state.openings.get(id) ?? []), event.t]);
}

function caseMerged(state: State, event: Event): void {
  const item = caseFor(state, event);
  item.merged = true;
  // A recheck that saw the break missed is older than the merge, so the proof stands in again.
  for (const id of item.catches) if (state.after.get(id) === 'missed') state.after.delete(id);
}

function caseJudged(state: State, event: Event): void {
  caseFor(state, event);
  for (const id of list(event.harmless)) state.harmless.add(String(id));
  for (const value of list(event.judgments)) {
    const judgment = fields(value);
    if (judgment.real === false || judgment.harmless === true) state.harmless.add(text(judgment.id, text(judgment.breakId)));
  }
}

function caseProved(state: State, event: Event): void {
  const item = caseFor(state, event);
  if (event.ok !== false) item.catches = list(event.catches).map(String);
}

function caseWritten(state: State, event: Event): void {
  caseFor(state, event);
  if (typeof event.costUsd === 'number' && Number.isFinite(event.costUsd)) state.written.push(event.costUsd);
  else state.unpriced += 1;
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
  state.ended = false;
}

function apply(state: State, events: Event[], index: number): void {
  const event = events[index]!;
  switch (event.kind) {
    case 'break.tested': breakTested(state, event); break;
    case 'case.opened': caseOpened(state, event); break;
    case 'case.judged': caseJudged(state, event); break;
    case 'case.proved': caseProved(state, event); break;
    case 'case.written': caseWritten(state, event); break;
    case 'case.pr':
    case 'case.gate': caseFor(state, event); break;
    case 'case.merged': caseMerged(state, event); break;
    case 'case.dropped': caseFor(state, event).reason = text(event.reason, text(event.reasons, 'no reason logged')); break;
    case 'wait': waited(state, event, events[index + 1]); break;
    case 'shift.resumed': resumed(state, event, events[index - 1]); break;
    case 'shift.ended': state.ended = true; state.endedAt = event.t; break;
    case 'shift.started': state.startedAt ??= event.t; break;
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
    breaks, caught: item.catches.length, title: item.title, url: item.url, reason: item.reason,
  };
}

function sourceOrder(a: ReportBreak | undefined, b: ReportBreak | undefined): number {
  if (!a || !b) return 0;
  return a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column;
}

function pinFor(state: State, id: string, missed: Set<string>): Pin {
  if (missed.has(id)) return 'missed';
  return noticed(state.before.get(id)) ? 'before' : 'tonight';
}

function total(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0);
}

// The time down does not count: a stretch ends when the process was last alive.
function longestStretch(from: string | undefined, to: string | undefined, crashes: Report['crashes']): number | undefined {
  if (crashes.length === 0) return undefined;
  let start = from;
  let longest = 0;
  for (const crash of crashes) {
    longest = Math.max(longest, span(start, crash.at) - crash.ms);
    start = crash.at;
  }
  return Math.max(longest, span(start, to));
}

function reopened(state: State): Report['reopened'] {
  return [...state.openings]
    .filter(([, at]) => at.length > 2)
    .map(([id, at]) => ({ ...(state.breaks.get(id) ?? toBreak({ id })), times: at.length, from: at[0]!, to: at.at(-1)! }));
}

export function buildReport(events: Event[]): Report {
  const state: State = {
    before: new Map(), after: new Map(), newest: new Map(), openings: new Map(), breaks: new Map(), cases: new Map(),
    harmless: new Set(), waits: [], crashes: [], written: [], unpriced: 0, ended: false,
  };
  events.forEach((_, index) => apply(state, events, index));
  const cases = [...state.cases.values()];
  const fixed = new Set(cases.filter((item) => item.merged).flatMap((item) => item.catches));
  const ids = [...state.before]
    .filter(([, verdict]) => verdict !== 'invalid')
    .map(([id]) => id)
    .sort((a, b) => sourceOrder(state.breaks.get(a), state.breaks.get(b)));
  const missedIds = ids.filter((id) => !verdictNow(state, id, fixed));
  const missed = new Set(missedIds);
  const from = state.startedAt ?? events[0]?.t;
  const to = state.ended ? state.endedAt : events.at(-1)?.t;
  return {
    tested: ids.length,
    noticedBefore: ids.filter((id) => noticed(state.before.get(id))).length,
    noticedNow: ids.length - missedIds.length,
    ended: state.ended,
    from,
    to,
    longestStretch: longestStretch(from, to, state.crashes),
    caughtOnTheSide: ids.filter((id) => state.before.get(id) === 'missed' && state.newest.get(id) === 'caught' && !fixed.has(id)).length,
    reopened: reopened(state),
    cost: state.written.length === 0 && state.unpriced > 0 ? undefined : total(state.written),
    unpriced: state.unpriced,
    merged: cases.filter((item) => item.merged).map((item) => finished(state, item)),
    dropped: cases.filter((item) => !item.merged && item.reason !== undefined).map((item) => finished(state, item)),
    open: cases.filter((item) => !item.merged && item.reason === undefined).map((item) => finished(state, item)),
    waits: state.waits,
    crashes: state.crashes,
    missed: missedIds.flatMap((id) => {
      const item = state.breaks.get(id);
      return item ? [{ ...item, harmless: state.harmless.has(id) }] : [];
    }),
    pins: ids.map((id) => pinFor(state, id, missed)),
  };
}

// One outline shared by both formats, so that they cannot say different things.
type Part = string | { code: string } | { link: string; label: string };
type Line = Part[];
interface Section { title: string; empty: string; lines: Line[] }

const NEEDS_LINES = 5;
const REASON_LENGTH = 160;
const EXAMPLES = 3;
const MAX_RANGES = 8;
const MODULE = '(module)';
// The kinds of break that are easiest to understand come first; numbers say the least.
const CLEAREST = ['condition', 'return', 'call', 'logic', 'not'];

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

const counted = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const when = (iso: string) => iso.slice(0, 16).replace('T', ' ');

function times(data: Report): string {
  const { from, to, ended } = data;
  if (!from || !to) return 'The shift has not ended and the log has no times.';
  const until = when(to).startsWith(from.slice(0, 10)) ? when(to).slice(11) : when(to);
  const ran = duration(span(from, to));
  if (ended) return `${when(from)} to ${until} UTC, ${ran}.`;
  return `Started ${when(from)} UTC, has not ended: ${ran} in at the last entry (${until}).`;
}

function price(data: Report): string {
  if (data.cost === undefined) return 'model cost not logged';
  const amount = `$${data.cost.toFixed(2)}`;
  return data.unpriced > 0 ? `models cost at least ${amount}` : `models cost ${amount}`;
}

function subtitle(data: Report): string {
  const facts = [`${counted(data.merged.length, 'pull request')} merged`, price(data)];
  if (data.from && data.crashes.length === 0) facts.push('nobody touched it');
  const sentence = facts.join(', ');
  const stretch = data.longestStretch === undefined ? '' : ` The longest stretch without a restart was ${duration(data.longestStretch)}.`;
  return `${times(data)} ${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.${stretch}`;
}

const named = (fn: string): Part => (fn === '' || fn === MODULE ? 'top level' : { code: fn });

function titleOf(value: ReportCase): string {
  const title = (value.title ?? '').replace(/^notice when\s+/i, '');
  return title.charAt(0).toUpperCase() + title.slice(1);
}

// The title as a link, then the function; without a title the function is the link.
function caseName(value: ReportCase): Line {
  const title = titleOf(value);
  const fallback = value.fn || value.file || value.id;
  const head: Line = value.url ? [{ link: value.url, label: title || fallback }] : [title || { code: fallback }];
  return title && value.fn ? [...head, ': ', named(value.fn)] : head;
}

function mergedLine(value: ReportCase): Line {
  const catches = value.caught > 0 ? [`, catches ${counted(value.caught, 'break')}`] : [];
  return [...caseName(value), ...catches];
}

function groupBy<T>(values: T[], key: (value: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const group = groups.get(key(value));
    if (group) group.push(value);
    else groups.set(key(value), [value]);
  }
  return [...groups.values()];
}

function ranges(numbers: number[]): string {
  const runs: [number, number][] = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run && n === run[1] + 1) run[1] = n;
    else runs.push([n, n]);
  }
  const shown = runs.slice(0, MAX_RANGES).map(([first, last]) => (first === last ? `${first}` : `${first}-${last}`)).join(', ');
  // A longer list gets skipped; the table has every line anyway.
  return runs.length > MAX_RANGES ? `${shown} and ${runs.length - MAX_RANGES} more places` : shown;
}

function clarity(value: ReportBreak): number {
  if (value.op === 'number') return CLEAREST.length + 1;
  const rank = CLEAREST.indexOf(value.op);
  return rank < 0 ? CLEAREST.length : rank;
}

function changed(value: ReportBreak): Line {
  if (value.after.trim() === '' || value.after.trim() === ';') return ['removing ', { code: value.before }];
  return [{ code: value.before }, ' becoming ', { code: value.after }];
}

const linesOf = (group: ReportBreak[]) => `${new Set(group.map((value) => value.line)).size === 1 ? 'line' : 'lines'} ${ranges(group.map((value) => value.line))}`;
const manyFiles = (data: Report) => new Set(data.missed.map((value) => value.file)).size > 1;

function groupLine(group: ReportBreak[], showFile: boolean): Line {
  const example = [...group].sort((a, b) => clarity(a) - clarity(b) || a.before.length - b.before.length)[0]!;
  const file = showFile ? ` in ${example.file}` : '';
  return [
    named(example.fn), `${file}: ${counted(group.length, 'missed break')}, ${linesOf(group)}. Try line ${example.line}, `,
    ...changed(example), '.',
  ];
}

function constantsLine(group: ReportBreak[], showFile: boolean): Line {
  const where = showFile ? '' : ` (${linesOf(group)})`;
  return [`${counted(group.length, 'limit')} at the top level${where} can be off by one without any test noticing.`];
}

function closingLine(prs: number, functions: number, constants: number): Line {
  const rest: string[] = [];
  if (prs > 0) rest.push(counted(prs, 'more open pull request'));
  if (functions > 0) rest.push(counted(functions, 'more function'));
  if (constants > 0) rest.push(counted(constants, 'top-level limit'));
  const table = functions + constants > 0 ? ' The table at the bottom has every missed break.' : '';
  return [`Also waiting: ${rest.join(', ')}.${table}`];
}

function needs(data: Report): Line[] {
  const prs = data.open.filter((value) => value.url);
  const covered = new Set(prs.flatMap((value) => value.breaks.map((change) => change.id)));
  const left = data.missed.filter((value) => !value.harmless && !covered.has(value.id));
  const isConstant = (value: ReportBreak) => value.op === 'number' && value.fn === MODULE;
  const constants = left.filter(isConstant);
  const groups = groupBy(left.filter((value) => !isConstant(value)), (value) => `${value.file}\n${value.fn}`)
    .sort((a, b) => b.length - a.length);
  const showFile = manyFiles(data);
  const lines = [
    ...prs.map((value) => ['Open, not merged: ', ...caseName(value)]),
    ...groups.map((group) => groupLine(group, showFile)),
  ];
  const tail = constants.length > 0 ? [constantsLine(constants, showFile)] : [];
  if (lines.length + tail.length <= NEEDS_LINES) return [...lines, ...tail];
  // One line goes to the closing count, and the constants keep theirs unless pull requests fill the rest.
  const room = NEEDS_LINES - 1;
  const kept = prs.length < room ? tail : [];
  const shown = Math.min(lines.length, room - kept.length);
  const hiddenPrs = Math.max(0, prs.length - shown);
  const hiddenFunctions = lines.length - shown - hiddenPrs;
  const hiddenConstants = kept.length > 0 ? 0 : constants.length;
  return [...lines.slice(0, shown), ...kept, closingLine(hiddenPrs, hiddenFunctions, hiddenConstants)];
}

const cut = (value: string) => (value.length > REASON_LENGTH ? `${value.slice(0, REASON_LENGTH - 3)}...` : value);
const sentenceEnd = (value: string) => (/[.!?]$/.test(value) ? value : `${value}.`);

function droppedLine(group: ReportCase[]): Line {
  const names = [...new Set(group.map((value) => value.fn || value.file || value.id))];
  const parts = names.flatMap((name, index): Line => [index === 0 ? '' : ', ', named(name)]);
  return [`Gave up on ${counted(group.length, 'case')} (`, ...parts, `): ${sentenceEnd(cut(group[0]!.reason!))}`];
}

function reopenedLine(value: Report['reopened'][number]): Line {
  const what: Line = value.file === ''
    ? ['Break ', { code: value.id }]
    : [named(value.fn), ` in ${value.file}, line ${value.line}: `, ...changed(value)];
  return [...what, `, was opened ${value.times} times between ${when(value.from)} and ${when(value.to)} UTC.`];
}

function noticedLines(data: Report): Line[] {
  const side = data.caughtOnTheSide;
  const lines = data.merged.map(mergedLine);
  if (side === 0) return lines;
  return [...lines, [`The new tests also caught ${counted(side, 'break')} on the side, without a pull request of ${side === 1 ? 'its' : 'their'} own.`]];
}

function wentWrong(data: Report): Line[] {
  // Finding a break already caught is good news, unless the same break kept coming back.
  const dropped = data.dropped.filter((value) => value.reason !== 'already caught');
  const waits = groupBy(data.waits, (value) => value.reason);
  return [
    ...groupBy(dropped, (value) => value.reason!).map(droppedLine),
    ...data.reopened.map(reopenedLine),
    ...data.crashes.map((value) => [`Stopped unexpectedly during ${value.step}, down for ${duration(value.ms)}, back at ${when(value.at)} UTC.`]),
    ...waits.map((group) => [`Waited ${duration(total(group.map((value) => value.ms)))} in total, ${counted(group.length, 'time')}: ${sentenceEnd(cut(group[0]!.reason))}`]),
  ];
}

function shrugged(data: Report): Line[] {
  const harmless = data.missed.filter((value) => value.harmless);
  if (harmless.length === 0) return [];
  const examples = [...harmless].sort((a, b) => clarity(a) - clarity(b)).slice(0, EXAMPLES);
  return [
    [`I rattled ${counted(harmless.length, 'break')} and found nothing behind ${harmless.length === 1 ? 'it' : 'them'} that a test could care about. Disagree if you do.`],
    ...examples.map((value): Line => [named(value.fn), `, line ${value.line}: `, ...changed(value)]),
  ];
}

function sections(data: Report): Section[] {
  return [
    { title: 'What your tests notice now', empty: 'Nothing new: no pull request was merged, so the locks are as I found them.', lines: noticedLines(data) },
    { title: 'Needs you', empty: 'Nothing. Enjoy the coffee.', lines: needs(data) },
    { title: 'What went wrong', empty: 'Nothing went wrong.', lines: wentWrong(data) },
    { title: 'Judged harmless', empty: 'Nothing was judged harmless.', lines: shrugged(data) },
  ];
}

const tableTitle = (data: Report) => `Every break still missed (${data.missed.length})`;

function rows(data: Report): [line: string, fn: string, before: string, after: string][] {
  const showFile = manyFiles(data);
  return data.missed.map((value) => [
    showFile ? `${value.file}:${value.line}` : `${value.line}`,
    value.fn === MODULE ? 'top level' : value.fn, value.before, value.after,
  ]);
}

const oneLine = (value: string) => value.replace(/\s+/g, ' ');
const isWeb = (url: string) => /^https?:\/\//i.test(url);

function markdownCode(value: string): string {
  const flat = oneLine(value);
  const runs = flat.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(0, ...runs.map((run) => run.length)) + 1);
  const pad = flat === '' || flat.startsWith('`') || flat.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${flat}${pad}${fence}`;
}

const markdownText = (value: string) => oneLine(value).replace(/[\\`*_[\]<>|]/g, '\\$&');

function markdownPart(part: Part): string {
  if (typeof part === 'string') return markdownText(part);
  if ('code' in part) return markdownCode(part.code);
  if (!isWeb(part.link)) return markdownText(part.label);
  return `[${markdownText(part.label)}](<${part.link.replace(/[<>\s]/g, (char) => encodeURIComponent(char))}>)`;
}

function markdownSection(section: Section): string {
  const lines = section.lines.map((line) => `- ${line.map(markdownPart).join('')}`).join('\n');
  return `## ${section.title}\n\n${lines || section.empty}`;
}

function markdownTable(data: Report): string[] {
  if (data.missed.length === 0) return [];
  const cell = (value: string) => (value.trim() === '' ? 'removed' : markdownCode(value).replaceAll('|', '\\|'));
  const body = rows(data).map(([line, fn, before, after]) => `| ${markdownText(line)} | ${markdownText(fn)} | ${cell(before)} | ${cell(after)} |`);
  const table = ['| line | function | before | after |', '| --- | --- | --- | --- |', ...body].join('\n');
  return [`<details>\n<summary>${tableTitle(data)}</summary>\n\n${table}\n\n</details>`];
}

export function renderMarkdown(data: Report): string {
  const body = sections(data).map(markdownSection);
  return `${[headline(data), markdownText(subtitle(data)), ...body, ...markdownTable(data)].join('\n\n')}\n`;
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ENTITIES[char]!);
const htmlCode = (value: string) => `<code>${escapeHtml(oneLine(value))}</code>`;

function htmlPart(part: Part): string {
  if (typeof part === 'string') return escapeHtml(part);
  if ('code' in part) return htmlCode(part.code);
  // Anything but a web address stays plain text.
  return isWeb(part.link) ? `<a href="${escapeHtml(part.link)}">${escapeHtml(part.label)}</a>` : escapeHtml(part.label);
}

function htmlSection(section: Section): string {
  const items = section.lines.map((line) => `<li>${line.map(htmlPart).join('')}</li>`).join('\n');
  const content = items ? `<ul>${items}</ul>` : `<p>${section.empty}</p>`;
  return `<section><h2>${section.title}</h2>\n${content}</section>`;
}

const PIN_STEP = 5;
const ROW_HEIGHT = 24;
const MAX_PER_ROW = 70;
// Short logs keep the same pin spacing instead of being blown up to the full width.
const MIN_PER_ROW = 60;

function pinShape(pin: Pin, x: number, base: number): string {
  if (pin === 'missed') return `<circle class="missed" cx="${x}" cy="${base + 3}" r="1.6"/>`;
  const height = pin === 'tonight' ? 17 : 7;
  return `<line class="${pin}" x1="${x}" y1="${base}" x2="${x}" y2="${base - height}"/>`;
}

function picture(pins: Pin[]): string {
  if (pins.length === 0) return '';
  const count = (kind: Pin) => pins.filter((pin) => pin === kind).length;
  const legend = `Short pin: noticed from the start (${count('before')}). Tall brass pin: noticed since tonight (${count('tonight')}). Dot: still missed (${count('missed')}).`;
  const rowCount = Math.ceil(pins.length / MAX_PER_ROW);
  const perRow = Math.ceil(pins.length / rowCount);
  const shapes = pins.map((pin, index) => pinShape(pin, (index % perRow) * PIN_STEP + 2.5, Math.floor(index / perRow) * ROW_HEIGHT + 18));
  const size = `${Math.max(perRow, MIN_PER_ROW) * PIN_STEP} ${rowCount * ROW_HEIGHT}`;
  return `<figure>
<svg viewBox="0 0 ${size}" role="img"><title>${counted(pins.length, 'break')} in source order. ${legend}</title>
${shapes.join('')}
</svg>
<figcaption>${legend}</figcaption>
</figure>\n`;
}

function htmlTable(data: Report): string {
  if (data.missed.length === 0) return '';
  const body = rows(data)
    .map(([line, fn, before, after]) => `<tr><td>${escapeHtml(line)}</td><td>${escapeHtml(fn)}</td><td>${htmlCode(before)}</td><td>${after.trim() === '' ? 'removed' : htmlCode(after)}</td></tr>`)
    .join('\n');
  return `<details>
<summary>${tableTitle(data)}</summary>
<table>
<thead><tr><th>line</th><th>function</th><th>before</th><th>after</th></tr></thead>
<tbody>${body}</tbody>
</table>
</details>\n`;
}

const STYLE = `
:root { --paper: #ffffff; --ink: #1b222c; --quiet: #7b8491; --rule: #dde1e6; --brass: #9a6b14; }
@media (prefers-color-scheme: dark) { :root { --paper: #14171b; --ink: #e3e6ea; --quiet: #8b939e; --rule: #2c323a; --brass: #d9a441; } }
body { margin: 0; background: var(--paper); color: var(--ink); font: 1rem/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
main { max-width: 42rem; margin: 0 auto; padding: 2rem 1.1rem 3rem; overflow-wrap: anywhere; }
h1 { font-size: 1.5rem; line-height: 1.3; margin: 0 0 .75rem; }
h2 { font-size: 1.05rem; color: var(--brass); margin: 2.5rem 0 .75rem; }
ul { list-style: none; margin: 0; padding: 0; }
li { padding: .6rem 0; border-top: 1px solid var(--rule); }
p { margin: 0; }
a { color: var(--brass); }
code { font: .9em ui-monospace, Consolas, Menlo, monospace; }
figure { margin: 2rem 0 0; }
svg { display: block; width: 100%; height: auto; }
line { stroke-width: 1.6; }
.before { stroke: var(--quiet); }
.tonight { stroke: var(--brass); }
.missed { fill: var(--ink); }
figcaption { color: var(--quiet); font-size: .85rem; margin-top: .75rem; }
details { margin-top: 2.5rem; }
summary { cursor: pointer; color: var(--brass); }
table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: .75rem; margin-top: .75rem; }
th, td { text-align: left; vertical-align: top; padding: .25rem .4rem .25rem 0; border-top: 1px solid var(--rule); }
th:first-child { width: 3rem; }
th:nth-child(2) { width: 28%; }
`;

export function renderHtml(data: Report): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Hobbs report</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${escapeHtml(headline(data))}</h1>
<p>${escapeHtml(subtitle(data))}</p>
${picture(data.pins)}${sections(data).map(htmlSection).join('\n')}
${htmlTable(data)}</main>
</body>
</html>
`;
}
