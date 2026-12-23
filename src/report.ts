import type { Event, Verdict } from './types.ts';

// Why a break was skipped. The crew logs it and the report looks for it.
export const TOOK_DOWN = 'took the shift down twice';

export interface ReportBreak { id: string; file: string; line: number; column: number; fn: string; op: string; before: string; after: string }
export interface ReportCase { id: string; file: string; fn: string; breaks: ReportBreak[]; caught: number; title?: string; url?: string; reason?: string }
export type Pin = 'before' | 'tonight' | 'missed';
// kept and added are the pins of the file, so that its bar cannot disagree with the picture.
export interface FileCount { file: string; breaks: number; before: number; now: number; tests: number; kept: number; added: number }
export interface Report {
  tested: number;
  noticedBefore: number;
  noticedNow: number;
  ended: boolean;
  from?: string;
  to?: string;
  // When it had nothing left to do and only watched for new commits.
  doneAt?: string;
  // Undefined when cases were written but none of them logged a price.
  cost?: number;
  unpriced: number;
  // Runs of a spare model, whose price nobody can know.
  spareRuns: number;
  // In the order the files were first tested.
  files: FileCount[];
  // Models that ran into their usage limit, and the spares that stood in with the tests each wrote.
  limits: { model: string; times: number }[];
  spares: { model: string; tests: number }[];
  merged: ReportCase[];
  dropped: ReportCase[];
  open: ReportCase[];
  waits: { at: string; ms: number; reason: string }[];
  crashes: { at: string; ms: number; step: string }[];
  // Breaks that were skipped because Hobbs died on them.
  tookDown: ReportBreak[];
  // Only when the shift was restarted at least once.
  longestStretch?: number;
  // Missed in the first sweep and caught now, without a merged case of their own.
  caughtOnTheSide: number;
  // Breaks opened more than twice.
  reopened: (ReportBreak & { times: number; from: string; to: string })[];
  missed: (ReportBreak & { harmless: boolean })[];
  // One per break, in source order.
  pins: Pin[];
  // The break behind each pin, so that a pin can say what it was.
  pinned: ReportBreak[];
}

interface CaseState {
  id: string; file: string; fn: string; title?: string; url?: string; reason?: string;
  breakIds: string[]; catches: string[]; merged: boolean;
  // Who wrote each attempt, and who wrote the one that was merged.
  writers: Map<unknown, Writer>; lastWriter?: Writer; writer?: Writer;
}

interface Writer { model: string; spare: boolean }

interface State {
  before: Map<string, Verdict>;
  after: Map<string, Verdict>;
  newest: Map<string, Verdict>;
  // When each break was put into a case.
  openings: Map<string, string[]>;
  breaks: Map<string, ReportBreak>;
  cases: Map<string, CaseState>;
  harmless: Set<string>;
  tookDown: Set<string>;
  waits: Report['waits'];
  crashes: Report['crashes'];
  written: number[];
  unpriced: number;
  spareRuns: number;
  changes: Fields[];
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
    found = { id, file: '', fn: '', breakIds: [], catches: [], merged: false, writers: new Map() };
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
  if (event.reason === TOOK_DOWN) state.tookDown.add(id);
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
  item.writer = item.writers.get(event.attempt) ?? item.lastWriter;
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
  const item = caseFor(state, event);
  // Only a spare is logged with its provider.
  const writer = { model: text(event.model), spare: text(event.provider) !== '' };
  item.writers.set(event.attempt, writer);
  item.lastWriter = writer;
  if (writer.spare) state.spareRuns += 1;
  else if (typeof event.costUsd === 'number' && Number.isFinite(event.costUsd)) state.written.push(event.costUsd);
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
    case 'model.changed': state.changes.push(event); break;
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

function fileCounts(state: State, ids: string[], pins: Pin[], merged: ReportCase[]): FileCount[] {
  const fileOf = (id: string) => state.breaks.get(id)?.file ?? '';
  const found = ids.map((id, index) => ({ id, file: fileOf(id), pin: pins[index]! })).filter((value) => value.file !== '');
  // A map remembers when each break was first tested; the pins are in source order instead.
  const order = [...state.before.keys()].map(fileOf);
  return groupBy(found, (value) => value.file)
    .sort((a, b) => order.indexOf(a[0]!.file) - order.indexOf(b[0]!.file))
    .map((group) => ({
      file: group[0]!.file,
      breaks: group.length,
      before: group.filter((value) => noticed(state.before.get(value.id))).length,
      now: group.filter((value) => value.pin !== 'missed').length,
      tests: merged.filter((value) => value.file === group[0]!.file).length,
      kept: group.filter((value) => value.pin === 'before').length,
      added: group.filter((value) => value.pin === 'tonight').length,
    }));
}

function limitsHit(changes: Fields[]): Report['limits'] {
  const hit = changes.filter((value) => value.reason === 'limit');
  return groupBy(hit, (value) => text(value.from)).map((group) => ({ model: text(group[0]!.from), times: group.length }));
}

function sparesUsed(changes: Fields[], cases: CaseState[]): Report['spares'] {
  // The first limit without a spare's provider is the model that was asked for.
  const main = changes.find((value) => value.reason === 'limit' && value.fromProvider === undefined)?.from;
  const took = changes.filter((value) => value.reason !== 'back' && (value.toProvider !== undefined || value.to !== main));
  const wrote = cases.flatMap((item) => (item.merged && item.writer?.spare ? [item.writer.model] : []));
  const names = new Set([...took.map((value) => text(value.to)), ...wrote].filter(Boolean));
  return [...names].map((model) => ({ model, tests: wrote.filter((name) => name === model).length }));
}

function doneAt(events: Event[], ended: boolean): string | undefined {
  if (!ended || !events.some((event) => event.kind === 'break.tested' && event.sweep === 'after')) return undefined;
  const last = events.filter((event) => !event.kind.startsWith('shift.')).at(-1);
  return last?.kind === 'wait' ? undefined : last?.t;
}

export function buildReport(events: Event[]): Report {
  const state: State = {
    before: new Map(), after: new Map(), newest: new Map(), openings: new Map(), breaks: new Map(), cases: new Map(),
    harmless: new Set(), tookDown: new Set(), waits: [], crashes: [], written: [], unpriced: 0, spareRuns: 0, changes: [], ended: false,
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
  const pins = ids.map((id) => pinFor(state, id, missed));
  const merged = cases.filter((item) => item.merged).map((item) => finished(state, item));
  return {
    tested: ids.length,
    noticedBefore: ids.filter((id) => noticed(state.before.get(id))).length,
    noticedNow: ids.length - missedIds.length,
    ended: state.ended,
    from,
    to,
    doneAt: doneAt(events, state.ended),
    longestStretch: longestStretch(from, to, state.crashes),
    caughtOnTheSide: ids.filter((id) => state.before.get(id) === 'missed' && state.newest.get(id) === 'caught' && !fixed.has(id)).length,
    reopened: reopened(state),
    cost: state.written.length === 0 && state.unpriced > 0 ? undefined : total(state.written),
    unpriced: state.unpriced,
    spareRuns: state.spareRuns,
    files: fileCounts(state, ids, pins, merged),
    limits: limitsHit(state.changes),
    spares: sparesUsed(state.changes, cases),
    merged,
    dropped: cases.filter((item) => !item.merged && item.reason !== undefined).map((item) => finished(state, item)),
    open: cases.filter((item) => !item.merged && item.reason === undefined).map((item) => finished(state, item)),
    waits: state.waits,
    crashes: state.crashes,
    tookDown: [...state.tookDown].flatMap((id) => state.breaks.get(id) ?? []),
    missed: missedIds.flatMap((id) => {
      const item = state.breaks.get(id);
      return item ? [{ ...item, harmless: state.harmless.has(id) }] : [];
    }),
    pins,
    pinned: ids.map((id) => state.breaks.get(id) ?? toBreak({ id })),
  };
}

// One outline shared by both formats, so that they cannot say different things.
type Part = string | { code: string } | { link: string; label: string };
type Line = Part[];
interface Folded { summary: string; lines: Line[] }
interface Section { title: string; empty: string; lines: Line[]; more?: Folded; files?: FileCount[] }

const GREETING = 'Good morning.';
const SIGN_OFF = 'Hobbs. I only add tests. Your code is as you left it.';
const MODEL_LIMIT = 'model limit';
const NOTICED_LINES = 6;
const NEEDS_LINES = 5;
const REASON_LENGTH = 160;
const EXAMPLES = 3;
const MAX_RANGES = 8;
const MODULE = '(module)';
// Longer file names are cut in the middle, so that a phone never scrolls sideways.
const LABEL_LENGTH = 40;
const CELL_LENGTH = 24;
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
  const spare = data.spareRuns > 0 ? ` plus ${counted(data.spareRuns, 'run')} on spare models` : '';
  return `${mainPrice(data)}${spare}`;
}

function mainPrice(data: Report): string {
  if (data.cost === undefined) return 'the Writer\'s cost was not logged';
  const amount = `$${data.cost.toFixed(2)}`;
  return data.unpriced > 0 ? `the Writer cost at least ${amount}` : `the Writer cost ${amount}`;
}

function subtitle(data: Report): string {
  const facts = [`${counted(data.merged.length, 'pull request')} merged`, price(data)];
  // The log knows about restarts only, not about who looked or typed.
  if (data.from && data.crashes.length === 0) facts.push('no restart needed');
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
function caseName(value: ReportCase, showFile: boolean): Line {
  const title = titleOf(value);
  const fallback = value.fn || value.file || value.id;
  const head: Line = value.url ? [{ link: value.url, label: title || fallback }] : [title || { code: fallback }];
  const name = title && value.fn ? [...head, ': ', named(value.fn)] : head;
  // Without a function the name may already be the file.
  return showFile && value.fn && value.file ? [...name, ` in ${value.file}`] : name;
}

function mergedLine(value: ReportCase, showFile: boolean): Line {
  const catches = value.caught > 0 ? [`, catches ${counted(value.caught, 'break')}`] : [];
  return [...caseName(value, showFile), ...catches];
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
const manyFiles = (data: Report) => data.files.length > 1;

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
    ...prs.map((value) => ['Open, not merged: ', ...caseName(value, showFile)]),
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

// A first word longer than the room stays whole, because half a word misleads.
function cut(value: string): string {
  if (value.length <= REASON_LENGTH) return value;
  const room = REASON_LENGTH - 3;
  const before = value.lastIndexOf(' ', room);
  const end = before > 0 ? before : value.indexOf(' ', room);
  return end < 0 ? value : `${value.slice(0, end).replace(/[,;:]$/, '')}...`;
}

// The run number differs between cases that failed for the same cause.
// Trimmed in plain code: a pattern that starts with \s* backtracks over every long run of spaces.
const cause = (reason: string) => reason.split(/\(run \d+ of \d+\)/)
  .map((part, index, parts) => (index < parts.length - 1 ? part.trimEnd() : part)).join('');
// The test name says enough; its path only pushes it out of the line.
// Each word is taken whole and then looked at, so no word is scanned twice.
const withoutPaths = (reason: string) => reason.replace(/[^\s;,]+(?: > )?/g, (word) => (/\.(?:test|spec)\.[cm]?[jt]sx? > $/.test(word) ? '' : word));
const sentenceEnd = (value: string) => (/[.!?]$/.test(value) ? value : `${value}.`);

function droppedLine(group: ReportCase[]): Line {
  const names = [...new Set(group.map((value) => value.fn || value.file || value.id))];
  const parts = names.flatMap((name, index): Line => [index === 0 ? '' : ', ', named(name)]);
  return [`Gave up on ${counted(group.length, 'case')} (`, ...parts, `): ${sentenceEnd(cut(withoutPaths(cause(group[0]!.reason!))))}`];
}

function reopenedLine(value: Report['reopened'][number]): Line {
  const what: Line = value.file === ''
    ? ['break ', { code: value.id }]
    : [named(value.fn), ` in ${value.file}, line ${value.line}: `, ...changed(value)];
  return [`I opened the same break ${value.times} times in ${duration(span(value.from, value.to))}: `, ...what, '.'];
}

const bestClarity = (value: ReportCase) => Math.min(CLEAREST.length + 2, ...value.breaks.map(clarity));

function sideLines(side: number): Line[] {
  if (side === 0) return [];
  return [[`The new tests also caught ${counted(side, 'break')} on the side, without a pull request of ${side === 1 ? 'its' : 'their'} own.`]];
}

function noticedSection(data: Report): Section {
  // The sort is stable, so equal cases stay in log order.
  const ranked = [...data.merged].sort((a, b) => b.caught - a.caught || bestClarity(a) - bestClarity(b))
    .map((value) => mergedLine(value, manyFiles(data)));
  const rest = ranked.slice(NOTICED_LINES);
  return {
    title: 'What your tests notice now',
    empty: 'Nothing new: no pull request was merged, so the locks are as I found them.',
    lines: [...ranked.slice(0, NOTICED_LINES), ...sideLines(data.caughtOnTheSide)],
    more: rest.length > 0 ? { summary: `The other ${counted(rest.length, 'new test')}`, lines: rest } : undefined,
  };
}

type Interval = [start: number, end: number];
// Times are milliseconds since the start of the shift.
interface Night {
  total: number; worked: number; slept: number; watched: number; down: number;
  sleeps: Interval[]; watches: Interval[]; downs: Interval[];
}
// A shift always ends a moment after its last step. Only a longer wait for commits is worth telling.
const WATCH_WORTH_TELLING = 600_000;

// Overlapping stretches count once.
function covered(intervals: Interval[]): number {
  let reached = 0;
  let sum = 0;
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    sum += Math.max(0, end - Math.max(start, reached));
    reached = Math.max(reached, end);
  }
  return sum;
}

function night(data: Report): Night | undefined {
  const start = Date.parse(data.from ?? '');
  const total = span(data.from, data.to);
  if (total === 0) return undefined;
  const clipped = (from: number, to: number): Interval => [Math.max(0, from - start), Math.min(total, to - start)];
  const restarts = data.crashes.map((value) => Date.parse(value.at));
  const sleeps = data.waits.map((value) => {
    const at = Date.parse(value.at);
    // A process that died no longer sleeps, however long it had planned to.
    return clipped(at, Math.min(at + value.ms, ...restarts.filter((restart) => restart > at)));
  });
  const downs = data.crashes.map((value) => clipped(Date.parse(value.at) - value.ms, Date.parse(value.at)));
  const down = covered(downs);
  const idle = covered([...sleeps, ...downs]);
  const done = Date.parse(data.doneAt ?? '');
  const watches = start + total - done >= WATCH_WORTH_TELLING ? [clipped(done, start + total)] : [];
  const worked = total - covered([...sleeps, ...downs, ...watches]);
  return { total, worked, slept: idle - down, watched: total - idle - worked, down, sleeps, watches, downs };
}

const happened = (ms: number) => Math.round(ms / 1000) > 0;

function waitingFor(data: Report): string {
  const limits = data.waits.filter((value) => value.reason === MODEL_LIMIT).length;
  if (limits === 0) return 'waiting';
  return limits === data.waits.length ? 'waiting for the model limit' : 'waiting for the model limit and other things';
}

function nightSentence(data: Report): string {
  const time = night(data);
  // A night with spare models may have no sleep to tell of.
  if (!time || !(happened(time.slept) || happened(time.watched))) return '';
  const parts: string[] = [];
  if (happened(time.worked)) parts.push(`worked ${duration(time.worked)}`);
  if (happened(time.slept)) parts.push(`slept ${duration(time.slept)} ${waitingFor(data)}`);
  if (happened(time.watched)) parts.push(`watched for new commits ${duration(time.watched)} with nothing left to do`);
  if (happened(time.down)) parts.push(`was down ${duration(time.down)}`);
  const sentence = parts.join(', ');
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

function crashLine(value: Report['crashes'][number], from: string | undefined): Line {
  const sameDay = value.at.slice(0, 10) === from?.slice(0, 10);
  const back = sameDay ? value.at.slice(11, 16) : when(value.at);
  return [`Stopped during ${value.step}, down for ${duration(value.ms)}. Picked it up at ${back} UTC from that step.`];
}

// A step that kept stopping is one line: each stop on its own would bury everything else.
function crashLines(crashes: Report['crashes'], from: string | undefined): Line[] {
  return groupBy(crashes, (value) => value.step).map((group) => {
    const first = group[0]!;
    if (group.length === 1) return crashLine(first, from);
    // From the moment it first stopped to the last time it was picked up.
    const over = Date.parse(group.at(-1)!.at) - Date.parse(first.at) + first.ms;
    const down = duration(total(group.map((value) => value.ms)));
    return [`Stopped ${group.length} times in ${duration(over)} during ${first.step}, down for ${down} in all. Picked it up each time.`];
  });
}

function tookDownLine(value: ReportBreak): Line {
  return [`Skipped a break in ${value.file}, line ${value.line}: `, ...changed(value), '. It took the shift down twice.'];
}

function takeover({ spares, merged }: Report): string {
  const [first, ...others] = spares;
  if (!first) return '';
  const all = `of the ${counted(merged.length, 'test')}`;
  if (others.length === 0) return ` ${first.model} took over and wrote ${first.tests} ${all}.`;
  const each = spares.map((spare) => `${spare.model} wrote ${spare.tests}`).join(', ');
  return ` Spare models took over: ${each} ${all}.`;
}

function limitLines(data: Report): Line[] {
  if (data.limits.length === 0) return [];
  const hit = data.limits.map(({ model, times }, index) => {
    const verb = index === 0 ? ' ran into its usage limit' : '';
    return `${model}${verb} ${counted(times, 'time')}`;
  });
  return [[`${hit.join(', ')}.${takeover(data)}`]];
}

function wentWrong(data: Report): Line[] {
  // Finding a break already caught is good news, unless the same break kept coming back.
  const dropped = data.dropped.filter((value) => value.reason !== 'already caught');
  // The night's sentence already tells the sleep for the model limit, and that is no fault.
  const told = happened(night(data)?.slept ?? 0);
  const waits = groupBy(data.waits.filter((value) => !told || value.reason !== MODEL_LIMIT), (value) => value.reason);
  return [
    ...limitLines(data),
    ...groupBy(dropped, (value) => cause(value.reason!)).map(droppedLine),
    ...data.reopened.map(reopenedLine),
    ...crashLines(data.crashes, data.from),
    ...data.tookDown.map(tookDownLine),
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
    { title: 'Needs you', empty: 'Nothing. Enjoy the coffee.', lines: needs(data) },
    ...(manyFiles(data) ? [{ title: 'File by file', empty: '', lines: [], files: data.files }] : []),
    { title: 'What went wrong', empty: 'Nothing went wrong.', lines: wentWrong(data) },
    noticedSection(data),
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

const bullets = (lines: Line[]) => lines.map((line) => `- ${line.map(markdownPart).join('')}`).join('\n');
const folded = (summary: string, content: string) => `<details>\n<summary>${summary}</summary>\n\n${content}\n\n</details>`;

const FILE_HEADS = ['file', 'breaks', 'noticed before', 'noticed now', 'new tests'];

// The files, then their sums.
function withSums(files: FileCount[]): FileCount[] {
  const sum = (key: Exclude<keyof FileCount, 'file'>) => total(files.map((value) => value[key]));
  return [...files, { file: 'all', breaks: sum('breaks'), before: sum('before'), now: sum('now'), tests: sum('tests'), kept: sum('kept'), added: sum('added') }];
}

const numbers = (value: FileCount) => [value.breaks, value.before, value.now, value.tests];

function markdownFiles(files: FileCount[]): string {
  const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  const body = withSums(files).map((value) => row([markdownText(value.file), ...numbers(value)]));
  return [row(FILE_HEADS), row(FILE_HEADS.map(() => '---')), ...body].join('\n');
}

function markdownSection(section: Section): string {
  if (section.files) return `## ${section.title}\n\n${markdownFiles(section.files)}`;
  const open = `## ${section.title}\n\n${bullets(section.lines) || section.empty}`;
  return section.more ? `${open}\n\n${folded(section.more.summary, bullets(section.more.lines))}` : open;
}

function markdownTable(data: Report): string[] {
  if (data.missed.length === 0) return [];
  const cell = (value: string) => (value.trim() === '' ? 'removed' : markdownCode(value).replaceAll('|', '\\|'));
  const body = rows(data).map(([line, fn, before, after]) => `| ${markdownText(line)} | ${markdownText(fn)} | ${cell(before)} | ${cell(after)} |`);
  const table = ['| line | function | before | after |', '| --- | --- | --- | --- |', ...body].join('\n');
  return [folded(tableTitle(data), table)];
}

export function renderMarkdown(data: Report): string {
  const top = [GREETING, headline(data), markdownText(subtitle(data)), nightSentence(data)].filter(Boolean);
  const body = sections(data).map(markdownSection);
  const end = data.tested > 0 ? [SIGN_OFF] : [];
  return `${[...top, ...body, ...markdownTable(data), ...end].join('\n\n')}\n`;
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

const htmlItems = (lines: Line[]) => lines.map((line) => `<li>${line.map(htmlPart).join('')}</li>`).join('\n');

// Cut by characters, so that no surrogate pair is split.
function middle(value: string, room: number): string {
  const chars = [...value];
  if (chars.length <= room) return value;
  const tail = Math.floor((room - 1) / 2);
  return `${chars.slice(0, room - 1 - tail).join('')}…${chars.slice(-tail).join('')}`;
}

function shareBar({ breaks, kept, added }: FileCount): string {
  const rect = (kind: string, start: number, count: number) =>
    `<rect class="${kind}" x="${((start / breaks) * 100).toFixed(2)}" y="0" width="${((count / breaks) * 100).toFixed(2)}" height="4"/>`;
  return `<svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">${rect('was', 0, kept)}${rect('added', kept, added)}</svg>`;
}

function htmlFiles(files: FileCount[]): string {
  const body = withSums(files).map((value) => {
    const name = `<span title="${escapeHtml(value.file)}">${escapeHtml(middle(value.file, CELL_LENGTH))}</span>`;
    const cells = numbers(value).map((count) => `<td>${count}</td>`).join('');
    return `<tr><td>${name}${shareBar(value)}</td>${cells}</tr>`;
  });
  const head = FILE_HEADS.map((title) => `<th>${title}</th>`).join('');
  return `<table class="files">\n<thead><tr>${head}</tr></thead>\n<tbody>${body.join('\n')}</tbody>\n</table>`;
}

function htmlSection(section: Section): string {
  if (section.files) return `<section><h2>${section.title}</h2>\n${htmlFiles(section.files)}</section>`;
  const items = htmlItems(section.lines);
  const content = items ? `<ul>${items}</ul>` : `<p>${section.empty}</p>`;
  const more = section.more ? `\n<details>\n<summary>${section.more.summary}</summary>\n<ul>${htmlItems(section.more.lines)}</ul>\n</details>` : '';
  return `<section><h2>${section.title}</h2>\n${content}${more}</section>`;
}

const PIN_STEP = 5;
const ROW_HEIGHT = 24;
const MAX_PER_ROW = 70;
// Short logs keep the same pin spacing instead of being blown up to the full width.
const MIN_PER_ROW = 60;

function pinShape(pin: Pin, x: number, base: number, title: string): string {
  const hover = `<title>${escapeHtml(oneLine(title))}</title>`;
  if (pin === 'missed') return `<circle class="missed" cx="${x}" cy="${base + 3}" r="1.6">${hover}</circle>`;
  const height = pin === 'tonight' ? 17 : 7;
  return `<line class="${pin}" x1="${x}" y1="${base}" x2="${x}" y2="${base - height}">${hover}</line>`;
}

const PIN_WORDS: Record<Pin, string> = { before: 'noticed from the start', tonight: 'noticed since tonight', missed: 'still missed' };

function plain(part: Part): string {
  if (typeof part === 'string') return part;
  return 'code' in part ? part.code : part.label;
}

function pinTitle(value: ReportBreak, pin: Pin, showFile: boolean): string {
  if (value.file === '') return `break ${value.id}, ${PIN_WORDS[pin]}`;
  const file = showFile ? `${value.file}, ` : '';
  const where = `${file}line ${value.line}, ${plain(named(value.fn))}`;
  return `${where}: ${changed(value).map(plain).join('')}, ${PIN_WORDS[pin]}`;
}

interface Pinned { pin: Pin; value: ReportBreak }

const pinsPerRow = (pins: number) => Math.ceil(pins / Math.ceil(pins / MAX_PER_ROW));

function pinSvg(group: Pinned[], width: number, title: string, showFile: boolean): string {
  const perRow = pinsPerRow(group.length);
  const shapes = group.map(({ pin, value }, index) => pinShape(pin, (index % perRow) * PIN_STEP + 2.5, Math.floor(index / perRow) * ROW_HEIGHT + 18, pinTitle(value, pin, showFile)));
  return `<svg viewBox="0 0 ${width} ${Math.ceil(group.length / perRow) * ROW_HEIGHT}" role="img"><title>${escapeHtml(title)}</title>
${shapes.join('')}
</svg>`;
}

function fileSvg(group: Pinned[], width: number): string {
  const { file } = group[0]!.value;
  const title = `${counted(group.length, 'break')} in ${file}, in source order.`;
  return `<p class="file" title="${escapeHtml(file)}">${escapeHtml(middle(file, LABEL_LENGTH))}</p>
${pinSvg(group, width, title, true)}`;
}

function picture(data: Report): string {
  const { pins, pinned } = data;
  if (pins.length === 0) return '';
  const count = (kind: Pin) => pins.filter((pin) => pin === kind).length;
  const legend = `Short pin: noticed from the start (${count('before')}). Tall brass pin: noticed since tonight (${count('tonight')}). Dot: still missed (${count('missed')}).`;
  const all = pins.map((pin, index) => ({ pin, value: pinned[index]! }));
  // Source order keeps the pins of one file together.
  const groups = manyFiles(data) ? groupBy(all, ({ value }) => value.file) : [all];
  // One width for every file, so that the pins keep the same spacing.
  const width = Math.max(MIN_PER_ROW, ...groups.map((group) => pinsPerRow(group.length))) * PIN_STEP;
  const drawn = manyFiles(data)
    ? groups.map((group) => fileSvg(group, width))
    : [pinSvg(all, width, `${counted(pins.length, 'break')} in source order. ${legend}`, false)];
  return `<figure>
${drawn.join('\n')}
<figcaption>${legend}</figcaption>
</figure>\n`;
}

const BAR_WIDTH = 350;
const BAR_HEIGHT = 10;
// Narrower than this, a stop of seconds would vanish in a night of hours.
const MIN_GAP = 1;

function barPart(kind: string, [start, end]: Interval, total: number, narrowest: number): string {
  if (end <= start) return '';
  const width = Math.max(narrowest, ((end - start) / total) * BAR_WIDTH);
  const x = Math.min((start / total) * BAR_WIDTH, BAR_WIDTH - width);
  return `<rect class="${kind}" x="${x.toFixed(2)}" y="0" width="${width.toFixed(2)}" height="${BAR_HEIGHT}"/>`;
}

function barCaption(data: Report, time: Night): string {
  const parts: string[] = [];
  if (happened(time.worked)) parts.push(`Brass: working (${duration(time.worked)}).`);
  if (happened(time.slept)) parts.push(`Grey: asleep, ${waitingFor(data)} (${duration(time.slept)}).`);
  if (happened(time.watched)) parts.push(`Faint: done, watching for new commits (${duration(time.watched)}).`);
  if (happened(time.down)) parts.push(`Gap: the process was down (${duration(time.down)}).`);
  return parts.join(' ');
}

function nightBar(data: Report): string {
  const time = night(data);
  if (!time) return '';
  const caption = barCaption(data, time);
  // The stops are drawn last, so that they cut through any sleep they interrupted.
  const shapes = [
    barPart('work', [0, time.total], time.total, 0),
    ...time.sleeps.map((value) => barPart('sleep', value, time.total, 0)),
    ...time.watches.map((value) => barPart('watch', value, time.total, 0)),
    ...time.downs.map((value) => barPart('down', value, time.total, MIN_GAP)),
  ];
  return `<figure class="night">
<svg viewBox="0 0 ${BAR_WIDTH} ${BAR_HEIGHT}" role="img"><title>${caption}</title>
${shapes.join('')}
</svg>
<figcaption>${caption}</figcaption>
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
:root { --paper: #ffffff; --ink: #1b222c; --quiet: #646e7a; --rule: #dde1e6; --brass: #9a6b14; }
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
.night { margin-top: 1.25rem; }
.work { fill: var(--brass); }
.sleep { fill: var(--quiet); }
.watch { fill: var(--rule); }
.down { fill: var(--paper); }
.hello, footer { color: var(--quiet); font-size: .85rem; }
footer { margin-top: 2.5rem; }
details { margin-top: 2.5rem; }
section details { margin-top: 0; padding-top: .6rem; border-top: 1px solid var(--rule); }
section summary { margin-bottom: .6rem; }
summary { cursor: pointer; color: var(--brass); }
table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: .82rem; margin-top: .75rem; }
table code { font-size: 1em; }
th, td { text-align: left; vertical-align: top; padding: .25rem .4rem .25rem 0; border-top: 1px solid var(--rule); }
th:first-child { width: 3rem; }
th:nth-child(2) { width: 28%; }
`;

// Only a page with more than one file needs these.
const FILE_STYLE = `.file { color: var(--quiet); font-size: .75rem; margin-top: .5rem; }
.files th:first-child { width: auto; }
.files th:nth-child(n+2) { width: 3.25rem; }
.files svg { height: .25rem; margin-top: .2rem; }
.was { fill: var(--quiet); }
.added { fill: var(--brass); }
`;

export function renderHtml(data: Report): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Hobbs report</title>
<style>${STYLE}${manyFiles(data) ? FILE_STYLE : ''}</style>
</head>
<body>
<main>
<p class="hello">${GREETING}</p>
<h1>${escapeHtml(headline(data))}</h1>
<p>${escapeHtml(subtitle(data))}</p>
${picture(data)}${nightBar(data)}${sections(data).map(htmlSection).join('\n')}
${htmlTable(data)}${data.tested > 0 ? `<footer>${SIGN_OFF}</footer>\n` : ''}</main>
</body>
</html>
`;
}
