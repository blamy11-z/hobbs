import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, openBench, type Bench } from './bench.ts';
import { listBreaks } from './breaks.ts';
import {
  OUTSIDE_WAIT_MS, latestBase, loadCase, loadJson, outsideCall, runCase, saveJson, tryBreak,
  type Crew, type Outside,
} from './crew.ts';
import { openLog, readEvents, redact } from './log.ts';
import { buildReport, renderHtml, renderMarkdown } from './report.ts';
import type { Break, Case, Config, Event, Target } from './types.ts';

export interface ShiftOptions {
  root: string;
  outside: Outside;
  print?: (line: string) => void;
  onStep?: Crew['onStep'];
  // Hours from now at which the run ends; an unfinished run otherwise keeps the end it had.
  extend?: number;
}

export interface ShiftState {
  phase: 'before' | 'cases' | 'after' | 'watch';
  // The contents of each target at its last sweep, to notice new commits that touch it.
  blobs: Record<string, string>;
}

const MINUTE = 60_000;
const CASE_MINIMUM_MS = 10 * MINUTE;
const WATCH_MS = 5 * MINUTE;
const BREAKS_PER_CASE = 3;
const ALREADY_CAUGHT = 'already caught';
// A break that was found caught this often is never opened again, whatever the verdicts say.
const ALREADY_CAUGHT_LIMIT = 2;

interface Shift extends Crew {
  endsAt: number;
  state: ShiftState;
}

const statePath = (runDir: string) => join(runDir, 'state.json');
const heartbeatPath = (runDir: string) => join(runDir, 'heartbeat');
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[:.]/g, '-');

export function latestRun(root: string): string | undefined {
  const runs = join(root, 'runs');
  if (!existsSync(runs)) return undefined;
  const names = readdirSync(runs, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const last = names.at(-1);
  return last === undefined ? undefined : join(runs, last);
}

export const hasEnded = (events: Event[]) => events.some((event) => event.kind === 'shift.ended');

function openRun(root: string, now: number): string {
  const last = latestRun(root);
  return last && !hasEnded(readEvents(last)) ? last : join(root, 'runs', stamp(now));
}

export function writeReport(runDir: string): string {
  const data = buildReport(readEvents(runDir));
  const markdown = renderMarkdown(data);
  writeFileSync(join(runDir, 'report.md'), markdown);
  writeFileSync(join(runDir, 'report.html'), renderHtml(data));
  return markdown;
}

export function unfinishedCases(events: Event[]): Case[] {
  const closed = new Set(events.filter((event) => event.kind === 'case.merged' || event.kind === 'case.dropped').map((event) => event.caseId));
  return events.filter((event) => event.kind === 'case.opened' && !closed.has(event.caseId)).map((event) => event.case as Case);
}

// The newest verdict of every break, in the order the breaks were first tested.
function verdicts(events: Event[]): Map<string, Event> {
  const found = new Map<string, Event>();
  for (const event of events) if (event.kind === 'break.tested') found.set(String(event.id), event);
  return found;
}

export function nextCase(events: Event[], config: Config): Case | undefined {
  const retired = new Set(events.filter((event) => event.kind === 'case.dropped' && event.reason === ALREADY_CAUGHT).map((event) => event.caseId));
  const opened = events.filter((event) => event.kind === 'case.opened');
  const counted = opened.filter((event) => !retired.has(event.caseId)).map((event) => event.case as Case);
  const taken = new Set(counted.flatMap((c) => c.breaks.map((b) => b.id)));
  const found = opened.filter((event) => retired.has(event.caseId)).flatMap((event) => (event.case as Case).breaks.map((b) => b.id));
  for (const id of found) if (found.filter((other) => other === id).length >= ALREADY_CAUGHT_LIMIT) taken.add(id);
  for (const event of events) {
    if (event.kind === 'case.judged') for (const id of event.harmless as string[]) taken.add(id);
  }
  const full = (b: Break) => counted.filter((c) => c.file === b.file && c.fn === b.fn).length >= config.casesPerFunction;
  const open = [...verdicts(events).values()]
    .filter((event) => event.verdict === 'missed')
    .map(({ t, kind, sweep, round, verdict, ms, ...rest }) => rest as unknown as Break)
    .filter((b) => !taken.has(b.id) && !full(b) && config.targets.some((target) => target.file === b.file));
  const first = open[0];
  if (!first) return undefined;
  const breaks = open.filter((b) => b.file === first.file && b.fn === first.fn).slice(0, BREAKS_PER_CASE);
  const id = createHash('sha256').update(`${opened.length}|${breaks.map((b) => b.id).join('|')}`).digest('hex').slice(0, 8);
  const { testDir } = config.targets.find((target) => target.file === first.file)!;
  return { id, file: first.file, fn: first.fn, testDir, breaks };
}

interface Round { base: string; name: string; sweep?: 'before' | 'after' }

// One red run is often only a busy machine, and giving up would cost the whole sweep of this target.
async function testsPass(crew: Crew, bench: Bench, testDir: string): Promise<boolean> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if ((await crew.outside.runTests(bench, testDir, crew.config.testTimeoutMs)).ok) return true;
  }
  return false;
}

async function sweepTarget(crew: Crew, bench: Bench, target: Target, round: Round): Promise<void> {
  const path = join(bench.dir, target.file);
  if (!existsSync(path)) throw new Error(`${target.file} does not exist on the base branch`);
  const known = new Set(crew.log.events.filter((event) => event.kind === 'break.tested').map((event) => `${event.id} ${event.round}`));
  const todo = listBreaks(target.file, readFileSync(path, 'utf8')).filter((b) => !known.has(`${b.id} ${round.name}`));
  if (todo.length === 0) return;
  // With tests already red, every break would look caught.
  if (!(await testsPass(crew, bench, target.testDir))) throw new Error('the tests already fail on the base branch');
  for (const b of todo) {
    const started = crew.outside.clock();
    const verdict = await tryBreak(crew, bench, target.testDir, b);
    const seen = crew.log.events.some((event) => event.kind === 'break.tested' && event.id === b.id);
    const sweep = round.sweep ?? (seen ? 'after' : 'before');
    const ms = crew.outside.clock() - started;
    crew.log.append('break.tested', { sweep, round: round.name, ...b, verdict, ms });
    crew.print(`broke ${b.file}:${b.line} "${b.before}" to "${b.after}": ${verdict} (${(ms / 1000).toFixed(1)} s)`);
  }
}

export async function sweepTargets(crew: Crew, targets: Target[], round: Round): Promise<void> {
  for (const target of targets) {
    try {
      const bench = await openBench(crew.root, 'breaker', round.base);
      await sweepTarget(crew, bench, target, round);
    } catch (error) {
      const reason = redact(error instanceof Error ? error.message : String(error));
      crew.log.append('case.dropped', { caseId: `sweep:${target.file}`, file: target.file, reason });
      crew.print(`could not sweep ${target.file}: ${reason}`);
    }
  }
}

const totalMs = (events: Event[]) => events.reduce((sum, event) => sum + Number(event.ms), 0);

// Tests added during the night make every run longer, so the last sweep is priced at the recent pace,
// and never below what the first one took.
export function sweepCost(events: Event[]): number {
  const tested = events.filter((event) => event.kind === 'break.tested');
  const first = tested.filter((event) => event.round === 'before');
  const newest = tested.slice(-20);
  const average = totalMs(newest) / Math.max(1, newest.length);
  return Math.max(totalMs(first), first.length * average);
}

async function runCases(shift: Shift): Promise<boolean> {
  const later = new Set<string>();
  let merged = false;
  for (;;) {
    let c = unfinishedCases(shift.log.events).find((item) => !later.has(item.id));
    if (!c) {
      if (shift.deadline() - shift.outside.clock() < CASE_MINIMUM_MS) return merged;
      c = nextCase(shift.log.events, shift.config);
      if (!c) return merged;
      shift.log.append('case.opened', { caseId: c.id, case: c });
      shift.print(`case ${c.id}: ${c.breaks.length} missed in ${c.fn} (${c.file})`);
    }
    const result = await runCase(shift, c);
    if (result === 'open') later.add(c.id);
    merged ||= result === 'merged';
  }
}

function blobOf(root: string, base: string, file: string): string {
  try {
    return git(root, 'rev-parse', '--verify', `${base}:${file}`).trim();
  } catch {
    return '';
  }
}

function enter(shift: Shift, phase: ShiftState['phase']): void {
  shift.state.phase = phase;
  saveJson(statePath(shift.runDir), shift.state);
}

function remember(shift: Shift, base: string, targets: Target[]): void {
  for (const target of targets) shift.state.blobs[target.file] = blobOf(shift.root, base, target.file);
  saveJson(statePath(shift.runDir), shift.state);
}

async function sweepAll(shift: Shift, name: 'before' | 'after'): Promise<void> {
  const base = await latestBase(shift);
  shift.print(`sweep ${name}: breaking every target`);
  await sweepTargets(shift, shift.config.targets, { base, name, sweep: name });
  remember(shift, base, shift.config.targets);
}

async function lookAgain(shift: Shift): Promise<void> {
  const ref = await outsideCall(() => shift.outside.github.fetchBase());
  const base = git(shift.root, 'rev-parse', '--verify', `${ref}^{commit}`).trim();
  const changed = shift.config.targets.filter((target) => blobOf(shift.root, base, target.file) !== shift.state.blobs[target.file]);
  if (changed.length === 0) return;
  shift.print(`new commits changed ${changed.map((target) => target.file).join(', ')}`);
  await sweepTargets(shift, changed, { base, name: base });
  remember(shift, base, changed);
  if (!(await runCases(shift))) return;
  const after = await latestBase(shift);
  await sweepTargets(shift, changed, { base: after, name: `${after}:merged`, sweep: 'after' });
}

async function watch(shift: Shift): Promise<void> {
  // A case opened by the watch may have been cut off.
  await runCases(shift);
  let failures = 0;
  for (;;) {
    const left = shift.endsAt - shift.outside.clock();
    if (left <= 0) return;
    await shift.outside.sleep(Math.min(WATCH_MS, left));
    if (shift.outside.clock() >= shift.endsAt) return;
    try {
      await lookAgain(shift);
      failures = 0;
    } catch (error) {
      failures += 1;
      const reason = redact(error instanceof Error ? error.message : String(error));
      shift.print(`could not look for new commits: ${reason}`);
      if (failures === 2) shift.log.append('wait', { reason: 'GitHub unreachable', ms: OUTSIDE_WAIT_MS, error: reason.slice(0, 200) });
    }
  }
}

// What the shift was doing, for the line that says where it was picked up.
export function position(runDir: string, events: Event[]): { caseId?: string; step: string } {
  const open = unfinishedCases(events)[0];
  if (open) return { caseId: open.id, step: loadCase(runDir, open.id)?.step ?? 'recheck' };
  const phase = loadJson<ShiftState>(statePath(runDir))?.phase ?? 'before';
  const names = { before: 'sweep before', cases: 'between cases', after: 'sweep after', watch: 'watching for commits' };
  return { step: names[phase] };
}

function lastAlive(runDir: string, events: Event[]): number {
  const beat = existsSync(heartbeatPath(runDir)) ? Date.parse(readFileSync(heartbeatPath(runDir), 'utf8')) : 0;
  return Math.max(Date.parse(events.at(-1)!.t), beat || 0);
}

function begin(shift: Shift, extend: number | undefined): void {
  const { log, runDir, config } = shift;
  const started = log.events.find((event) => event.kind === 'shift.started');
  const now = shift.outside.clock();
  if (!started) {
    shift.endsAt = now + (extend ?? config.hours) * 60 * MINUTE;
    log.append('shift.started', { hours: extend ?? config.hours, endsAt: new Date(shift.endsAt).toISOString() });
    shift.print(`shift started, ends ${new Date(shift.endsAt).toISOString()}`);
    return;
  }
  const newest = log.events.findLast((event) => (event.kind === 'shift.started' || event.kind === 'shift.resumed') && event.endsAt !== undefined);
  shift.endsAt = extend === undefined ? Date.parse(String(newest?.endsAt)) : now + extend * 60 * MINUTE;
  const endsAt = extend === undefined ? undefined : new Date(shift.endsAt).toISOString();
  const downMs = Math.max(0, now - lastAlive(runDir, log.events));
  const { caseId, step } = position(runDir, log.events);
  const inFlight = caseId ? `case ${caseId} at ${step}` : step;
  log.append('shift.resumed', { downMs, caseId, step, inFlight, endsAt });
  shift.print(`picked up ${inFlight} after ${Math.round(downMs / 1000)} s down`);
  if (endsAt) shift.print(`the shift now ends ${endsAt}`);
}

export async function startShift(config: Config, options: ShiftOptions): Promise<{ runDir: string; events: Event[] }> {
  const { root, outside, print = () => {}, onStep, extend } = options;
  const runDir = openRun(root, outside.clock());
  const log = openLog(runDir, () => new Date(outside.clock()));
  const state = loadJson<ShiftState>(statePath(runDir)) ?? { phase: 'before', blobs: {} };
  const shift: Shift = {
    root, runDir, config, outside, log, print, onStep, state, endsAt: 0,
    deadline: () => shift.endsAt - sweepCost(log.events),
  };
  begin(shift, extend);
  const beat = () => {
    try {
      writeFileSync(heartbeatPath(runDir), new Date(outside.clock()).toISOString());
    } catch {
      // Without it the time spent down is only counted from the last event.
    }
  };
  beat();
  const heart = setInterval(beat, 5000);
  heart.unref();
  try {
    if (shift.state.phase === 'before') {
      await sweepAll(shift, 'before');
      enter(shift, 'cases');
    }
    if (shift.state.phase === 'cases') {
      await runCases(shift);
      enter(shift, 'after');
    }
    if (shift.state.phase === 'after') {
      await sweepAll(shift, 'after');
      enter(shift, 'watch');
    }
    await watch(shift);
    log.append('shift.ended');
    writeReport(runDir);
    print('shift ended, report written');
  } finally {
    clearInterval(heart);
  }
  return { runDir, events: log.events };
}

// A single sweep outside any shift; kept out of runs/ so that no shift mistakes it for unfinished work.
export async function sweepOnce(config: Config, options: ShiftOptions): Promise<Event[]> {
  const { root, outside, print = () => {} } = options;
  const runDir = join(root, '.hobbs', 'sweeps', stamp(outside.clock()));
  const log = openLog(runDir, () => new Date(outside.clock()));
  const crew: Crew = { root, runDir, config, outside, log, print, deadline: () => outside.clock() };
  await sweepTargets(crew, config.targets, { base: await latestBase(crew), name: 'before', sweep: 'before' });
  return log.events;
}
