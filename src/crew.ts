import {
  closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow, inputStep, outputStep, tool, toolStep,
  workflowEdge,
} from '@future-agi/omega-core';
import type { AgentWorkflowCheckpoint, AgentWorkflowStreamEvent } from '@future-agi/omega-core';
import ts from 'typescript';
import { authorEnv } from './author.ts';
import { git, gitWith, openBench, ownsGitLink, type Bench, type RunTests } from './bench.ts';
import { applyBreak, listBreaks } from './breaks.ts';
import type { PullRequest } from './github.ts';
import { redact, redactKeys, type Log } from './log.ts';
import { prove, type Proof } from './proof.ts';
import { TOOK_DOWN } from './report.ts';
import type { Gate, Issue } from './sonar.ts';
import { TirionLimitError, mainProvider, tirionModel, type TirionOptions, type TirionResult } from './tirion.ts';
import type { Break, Case, Config, EventKind, Relief, Verdict } from './types.ts';

export interface GitHub {
  // Returns a ref that names the newest base branch.
  fetchBase(): Promise<string>;
  pushBranch(branch: string): Promise<void>;
  ensurePullRequest(branch: string, title: string, body: string): Promise<PullRequest>;
  updatePullRequest(number: number, title: string, body: string): Promise<void>;
  mergePullRequest(number: number): Promise<void>;
  closePullRequest(number: number, comment: string): Promise<void>;
}

export interface Outside {
  runTirion: (options: TirionOptions) => Promise<TirionResult>;
  runTests: RunTests;
  github: GitHub;
  sonar: (project: string, pullRequest: number, headSha: string, timeoutMs: number) => Promise<Gate>;
  clock: () => number;
  sleep: (ms: number) => Promise<void>;
}

export interface Crew {
  root: string;
  runDir: string;
  config: Config;
  outside: Outside;
  log: Log;
  print: (line: string) => void;
  // The time by which the crew must stop waiting, so that the last sweep still fits.
  deadline: () => number;
  onStep?: (step: string, phase: 'start' | 'done') => void;
}

export type CaseResult = 'merged' | 'dropped' | 'open';

interface Results {
  judge?: { go: boolean };
  prove?: Proof;
  gate?: { status: Gate['status']; issues: Issue[] };
  merge?: { merged: boolean };
}

export interface CaseState {
  case: Case;
  checked: boolean;
  base: string;
  attempt: number;
  reasons: string[];
  loses: string;
  missing: string;
  head?: string;
  pr?: PullRequest;
  writes: number;
  timeouts: number;
  step: string;
  results: Results;
  checkpoint?: AgentWorkflowCheckpoint;
}

export class Unreachable extends Error {}

// Tirion gave no usable work: it would not start, the network or the provider was down. Not the case's fault.
export class TirionFailed extends Error {}
export class WriterFailed extends TirionFailed {}

const MINUTE = 60_000;
export const OUTSIDE_WAIT_MS = 5 * MINUTE;
const UNKNOWN_RESET_MS = 15 * MINUTE;
// With spares at hand a model of unknown reset time can be left alone for longer.
const UNKNOWN_OFF_MS = 60 * MINUTE;
const SET_ASIDE_MS = 30 * MINUTE;
// Tirion keeps retrying a provider that is out of quota until its own time is up.
const SPARE_RUN_MS = 5 * MINUTE;
const WRITER_MS = 20 * MINUTE;
const TIRION_TRIES = 3;
const NETWORK = /ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|fetch failed|could not resolve|unable to access|error connecting|connection (?:refused|reset|timed out)|timed out|unreachable|network|HTTP 5\d\d|rate limit|could not read from remote/i;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function outsideCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof Unreachable || !NETWORK.test(message(error))) throw error;
    throw new Unreachable(message(error));
  }
}

// Written beside and renamed over, so that a kill leaves either the old file or the new one.
export function saveJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  const fd = openSync(temporary, 'w');
  try {
    writeFileSync(fd, redact(JSON.stringify(value)));
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temporary, path);
}

export function loadJson<T>(path: string): T | undefined {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : undefined;
}

const checkpointPath = (runDir: string, caseId: string) => join(runDir, 'checkpoints', `${caseId}.json`);

export function loadCase(runDir: string, caseId: string): CaseState | undefined {
  return loadJson<CaseState>(checkpointPath(runDir, caseId));
}

const save = (crew: Crew, state: CaseState) => saveJson(checkpointPath(crew.runDir, state.case.id), state);

// A step repeated after a crash must not write its line a second time.
function logOnce(crew: Crew, kind: EventKind, state: CaseState, data: Record<string, unknown> = {}): void {
  const seen = crew.log.events.some((event) => event.kind === kind && event.caseId === state.case.id && event.attempt === state.attempt);
  if (!seen) crew.log.append(kind, { caseId: state.case.id, attempt: state.attempt, ...data });
}

// Returns false when the deadline comes first and the caller should give up for now.
export async function pause(crew: Crew, ms: number, reason: string, data: Record<string, unknown> = {}): Promise<boolean> {
  const now = crew.outside.clock();
  const wanted = now + ms;
  const until = Math.min(wanted, crew.deadline());
  if (until <= now) return false;
  crew.log.append('wait', { ...data, reason, until: new Date(until).toISOString(), ms: until - now });
  crew.print(`waiting ${Math.ceil((until - now) / MINUTE)} min: ${reason}`);
  await crew.outside.sleep(until - now);
  return until === wanted;
}

export async function latestBase(crew: Crew): Promise<string> {
  let ref = crew.config.baseBranch;
  for (let failures = 1; ; failures++) {
    try {
      ref = await outsideCall(() => crew.outside.github.fetchBase());
      break;
    } catch (error) {
      if (!(error instanceof Unreachable)) break;
      if (failures >= 2 && !(await pause(crew, OUTSIDE_WAIT_MS, 'GitHub unreachable'))) break;
    }
  }
  return git(crew.root, 'rev-parse', '--verify', `${ref}^{commit}`).trim();
}

export async function tryBreak(crew: Crew, bench: Bench, testDir: string, b: Break): Promise<Verdict> {
  const path = join(bench.dir, b.file);
  const source = readFileSync(path, 'utf8');
  try {
    writeFileSync(path, applyBreak(source, b));
    const run = await crew.outside.runTests(bench, testDir, crew.config.testTimeoutMs);
    // Running out of memory turns any build red, just as never ending does.
    if (run.timedOut || run.outOfMemory) return 'timeout';
    // A busy machine times tests out on any code. A break that makes a test wait forever fails again.
    if (run.onlyTimeouts) return (await crew.outside.runTests(bench, testDir, crew.config.testTimeoutMs)).ok ? 'missed' : 'caught';
    if (run.failed.length > 0) return 'caught';
    return run.ok ? 'missed' : 'invalid';
  } finally {
    writeFileSync(path, source);
  }
}

// The breaks being tried and how often each was started, so that a restart knows what Hobbs died on.
// Several, because a case picked up first may try its breaks before the interrupted sweep comes round again.
function holdBreak(path: string, key: string, tries: number): void {
  const held = loadJson<Record<string, number>>(path) ?? {};
  if (tries > 0) held[key] = tries;
  else delete held[key];
  saveJson(path, held);
}

interface Tried { verdict: Verdict; ms: number }

// Tries a break and logs its verdict. One that was in hand both times Hobbs died is not tried a third time.
export async function testBreak(
  crew: Crew, bench: Bench, testDir: string, b: Break, round: { sweep: 'before' | 'after'; round: string },
): Promise<Tried> {
  const path = join(crew.runDir, 'in-hand.json');
  const key = `${round.round} ${b.id}`;
  const tries = loadJson<Record<string, number>>(path)?.[key] ?? 0;
  if (tries >= 2) {
    const skipped: Tried = { verdict: 'invalid', ms: 0 };
    crew.log.append('break.tested', { ...round, ...b, ...skipped, reason: TOOK_DOWN });
    crew.print(`skipped ${b.file}:${b.line} "${b.before}" to "${b.after}": it ${TOOK_DOWN}`);
    holdBreak(path, key, 0);
    return skipped;
  }
  holdBreak(path, key, tries + 1);
  try {
    const started = crew.outside.clock();
    const verdict = await tryBreak(crew, bench, testDir, b);
    const ms = crew.outside.clock() - started;
    crew.log.append('break.tested', { ...round, ...b, verdict, ms });
    return { verdict, ms };
  } finally {
    // An error that Hobbs survives is not a way down.
    holdBreak(path, key, 0);
  }
}

export function testFileFor(testDir: string, fn: string): string {
  const name = fn.replace(/([a-z0-9])([A-Z])/g, '$1-$2').split(/[^A-Za-z0-9]+/).filter(Boolean).join('-').toLowerCase();
  return `${testDir}/${name || 'module'}.hobbs.test.ts`;
}

// The statement, or class member, that holds the break, with the line numbers the breaks refer to.
export function functionSource(source: string, at: number): string {
  const tree = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const holds = (node: ts.Node) => node.getStart(tree) <= at && at < node.end;
  let node: ts.Node | undefined = tree.statements.find(holds);
  if (node && ts.isClassDeclaration(node)) node = node.members.find(holds) ?? node;
  const lineOf = (position: number) => tree.getLineAndCharacterOfPosition(position).line;
  const first = node ? lineOf(node.getStart(tree)) : 0;
  const last = node ? lineOf(node.end) : lineOf(source.length);
  return source.split(/\r?\n/).slice(first, last + 1).map((line, index) => `${first + index + 1}| ${line}`).join('\n');
}

export const describeBreak = (b: Break) => `line ${b.line}: "${b.before}" becomes "${b.after}"`;

export interface PromptInput {
  case: Case;
  source: string;
  missing: string;
  example: string;
  reasons: string[];
  sonarRules: string[];
}

export function writerPrompt(input: PromptInput): string {
  const { case: c } = input;
  const testFile = testFileFor(c.testDir, c.fn);
  const sections = [
    `The tests of this repository do not notice when ${c.fn} in ${c.file} is broken. Write the tests that would.`,
    `The function:\n${input.source}`,
    `Each of these changes, made one at a time, leaves every test green:\n${c.breaks.map(describeBreak).join('\n')}`,
    `What no test checks:\n${input.missing}`,
    input.example ? `Learn the style from the existing test file ${input.example}.` : '',
    `The only file you may create or edit is ${testFile}. If it exists, append to it. Change nothing else, and do not commit.`,
    [
      'Rules:',
      '- Test behavior through exported functions.',
      '- Do not read source files.',
      '- No .only and no .skip.',
      '- No snapshot tests.',
      '- Each test name says what a person would lose if it broke.',
      '- No comments about mutation testing.',
      `- Run your tests before you finish, with exactly this command (npx may be blocked): \`node node_modules/vitest/vitest.mjs run --dir ${c.testDir} ${testFile}\``,
      `- The whole folder must stay green: \`node node_modules/vitest/vitest.mjs run --dir ${c.testDir}\``,
    ].join('\n'),
    input.sonarRules.length > 0 ? `SonarQube turned earlier pull requests red for these. Do not repeat them:\n${input.sonarRules.map((rule) => `- ${rule}`).join('\n')}` : '',
    input.reasons.length > 0 ? `Your last attempt was rejected:\n${input.reasons.map((reason) => `- ${reason}`).join('\n')}` : '',
  ];
  return sections.filter(Boolean).join('\n\n');
}

function sonarRules(crew: Crew): string[] {
  const red = crew.log.events.filter((event) => event.kind === 'case.gate' && event.status === 'ERROR');
  return [...new Set(red.flatMap((event) => (event.issues as Issue[]).map((issue) => `${issue.rule}: ${issue.message}`)))];
}

// A comma, an article or a conjunction at the end leaves a title in the middle of a thought.
const DANGLING = /(?:,| (?:a|an|the|and|or|but|nor|so|yet|if|when|while|because|unless|until|although|though|whether|than|as))$/i;

// One ending at a time: a repeated group before $ backtracks from every position.
function trimDangling(title: string): string {
  let kept = title;
  while (DANGLING.test(kept)) kept = kept.replace(DANGLING, '');
  return kept;
}

export function pullRequestTitle(loses: string, fn: string): string {
  const phrase = loses.replace(/\s+/g, ' ').trim().replace(/^notice when /i, '').replace(/\.$/, '') || `${fn} stops working`;
  const title = `Notice when ${phrase}`;
  if (title.length <= 70) return title;
  const clause = [...title.matchAll(/,(?= )| (?:and|or)(?= )/gi)].findLast((found) => found.index <= 70);
  const cut = clause ? trimDangling(title.slice(0, clause.index)) : '';
  if (cut.length > 'Notice when '.length) return cut;
  return trimDangling(title.slice(0, title.lastIndexOf(' ', 70)));
}

const cell = (text: string) => `\`${text.replace(/\s+/g, ' ').replaceAll('`', "'").replaceAll('|', '\\|') || ' '}\``;

export function pullRequestBody(c: Case, catches: string[]): string {
  const rows = c.breaks.map((b) => `| ${b.line} | ${cell(b.before)} | ${cell(b.after)} | ${catches.includes(b.id) ? 'yes' : 'no'} |`);
  return [
    `Hobbs changed \`${c.fn}\` in \`${c.file}\` one line at a time, and the tests stayed green. This adds tests only.`,
    ['| line | was | became | now caught |', '| --- | --- | --- | --- |', ...rows].join('\n'),
    'How it was proved: the test folder passed three times in a row on the real code, and for every row marked "yes" a new test failed with that change applied.',
    'SonarQube decides: this is merged only if its quality gate passes.',
  ].join('\n\n');
}

// The JSON object inside an answer that may have words around it.
function answerJson(answer: string): { breaks?: unknown; loses?: unknown } | undefined {
  try {
    return JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as { breaks?: unknown; loses?: unknown };
  } catch {
    return undefined;
  }
}

export function parseVerdict(answer: string, breaks: Break[]): { judgments: { id: string; real: boolean; missing: string }[]; loses: string } {
  // An unreadable answer dismisses nothing: the proof still decides what counts.
  const data = answerJson(answer) ?? {};
  const list = (Array.isArray(data.breaks) ? data.breaks : []) as { id?: unknown; real?: unknown; missing?: unknown }[];
  const judgments = breaks.map((b) => {
    const found = list.find((item) => item?.id === b.id);
    const missing = typeof found?.missing === 'string' ? found.missing : `Nothing checks ${describeBreak(b)}.`;
    return { id: b.id, real: found?.real !== false, missing };
  });
  return { judgments, loses: typeof data.loses === 'string' ? data.loses : '' };
}

function inspectorPrompt(crew: Crew, state: CaseState): string {
  const c = state.case;
  const source = git(crew.root, 'show', `${state.base}:${c.file}`);
  const breaks = c.breaks.map((b) => `${b.id} ${describeBreak(b)}`).join('\n');
  return [
    `The tests stay green when ${c.fn} in ${c.file} is changed in these ways, one at a time.`,
    functionSource(source, c.breaks[0]!.start),
    breaks,
    'For each change decide whether it alters behavior a caller could observe, and describe the missing behavior in plain words.',
    'Answer with JSON only: {"breaks":[{"id":"...","real":true,"missing":"..."}],"loses":"what a person would lose, completing the sentence: Notice when ..."}',
    'Write "loses" in at most 9 words, with no lists: name one thing.',
  ].join('\n\n');
}

function judge(crew: Crew, state: CaseState, answer: string): { go: boolean } {
  const { judgments, loses } = parseVerdict(answer, state.case.breaks);
  const harmless = judgments.filter((item) => !item.real).map((item) => item.id);
  logOnce(crew, 'case.judged', state, { judgments, harmless, loses });
  state.case.breaks = state.case.breaks.filter((b) => !harmless.includes(b.id));
  state.loses = loses;
  state.missing = judgments.filter((item) => item.real).map((item) => item.missing).join('\n');
  state.results.judge = { go: state.case.breaks.length > 0 };
  return state.results.judge;
}

const sessionsFile = (crew: Crew) => join(crew.root, '.hobbs', 'tirion-sessions.json');

export function removeBench(root: string, dir: string): void {
  try {
    const link = join(dir, 'node_modules');
    // Unlinked first so that nothing ever walks into the real node_modules.
    if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link);
    git(root, 'worktree', 'remove', '--force', dir);
  } catch {
    // A leftover scratch folder is reset before it is ever used again.
  }
}

// Stages everything in the worktree and names what is there.
function stageAll(crew: Crew, bench: Bench): string {
  // A rewritten .git file could make git run programs of the Writer's choosing.
  if (!ownsGitLink(crew.root, bench.dir)) throw new Error('the Writer changed .git');
  git(bench.dir, 'add', '-A');
  git(bench.dir, 'reset', '-q', '--', 'node_modules');
  return git(bench.dir, 'write-tree').trim();
}

// One commit by the crew on top of the base, whatever the Writer did with git.
function commitAll(crew: Crew, bench: Bench, title: string): string {
  stageAll(crew, bench);
  git(bench.dir, 'reset', '--soft', bench.base);
  if (git(bench.dir, 'diff', '--cached', '--name-only').trim() === '') return bench.base;
  // A spare's run has its key in the environment, so its Writer could have copied it into a file.
  const staged = git(bench.dir, 'diff', '--cached', '--text');
  if (redactKeys(staged) !== staged) throw new Error('the Writer put an API key into its files');
  const date = `@${Math.floor(crew.outside.clock() / 1000)} +0000`;
  gitWith(authorEnv(date), bench.dir, '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-q', '-m', title);
  return git(bench.dir, 'rev-parse', 'HEAD').trim();
}

function exampleTest(dir: string, testDir: string): string {
  const files = readdirSync(join(dir, testDir), { recursive: true, encoding: 'utf8' }).map((file) => file.replaceAll('\\', '/')).sort();
  const found = files.find((file) => /\.test\.[tj]sx?$/.test(file) && !file.endsWith('.hobbs.test.ts'));
  return found ? `${testDir}/${found}` : '';
}

// The test of the last attempt, so the Writer improves it instead of starting over.
function carryOver(crew: Crew, state: CaseState, bench: Bench): void {
  if (!state.head) return;
  const file = testFileFor(state.case.testDir, state.case.fn);
  try {
    const previous = git(crew.root, 'show', `${state.head}:${file}`);
    mkdirSync(dirname(join(bench.dir, file)), { recursive: true });
    writeFileSync(join(bench.dir, file), previous);
  } catch {
    // The last attempt wrote no such file.
  }
}

const branchOf = (state: CaseState) => `hobbs/${state.case.id}`;
const titleOf = (state: CaseState) => pullRequestTitle(state.loses, state.case.fn);

// A Tirion that cannot even be run answers like one that failed.
async function runModel(crew: Crew, options: TirionOptions): Promise<TirionResult> {
  try {
    return await crew.outside.runTirion(options);
  } catch (error) {
    return { ok: false, text: message(error), sessionId: '', costUsd: 0, ms: 0 };
  }
}

// Who can do a job: the model that was asked for (no spare), or a spare.
interface Hand { model: string; spare?: Relief }

// Everyone who can do one job. The model that was asked for is always among them.
type Hands = [Hand, ...Hand[]];

type Change = Record<string, unknown>;

const changes = (crew: Crew): Change[] => crew.log.events.filter((event) => event.kind === 'model.changed');

// Which spare an event means; none means the main model. A spare may carry a main model's name, so the
// provider is logged beside the name.
function spareNamed(crew: Crew, model: unknown, provider: unknown): Relief | undefined {
  const mains = [...crew.config.writerModels, crew.config.inspectorModel];
  return crew.config.relief?.find((spare) => spare.model === model
    && (provider === undefined ? !mains.includes(spare.model) : spare.provider === provider));
}

// Read from the log alone, so that a restart knows exactly what the killed process knew.
function offUntil(crew: Crew, spare: Relief | undefined, events: Change[]): number {
  const times = events
    .filter((event) => event.reason !== 'back' && spareNamed(crew, event.from, event.fromProvider) === spare)
    .map((event) => Date.parse(String(event.until)));
  return Math.max(0, ...times);
}

// The main model's limit holds for every model of its provider.
function freeAt(crew: Crew, hand: Hand, events: Change[]): number {
  const own = offUntil(crew, hand.spare, events);
  return hand.spare?.provider === mainProvider() ? Math.max(own, offUntil(crew, undefined, events)) : own;
}

const freeHand = (crew: Crew, hands: Hand[], events: Change[]) => hands.find((hand) => freeAt(crew, hand, events) <= crew.outside.clock());

function firstBack(crew: Crew, hands: Hands, events: Change[]): Hand {
  return hands.reduce((best, hand) => (freeAt(crew, hand, events) < freeAt(crew, best, events) ? hand : best), hands[0]);
}

const hourOf = (ms: number) => `${new Date(ms).toISOString().slice(11, 16)} UTC`;

// A model whose time is over gets the job back.
function noteReturn(crew: Crew, hand: Hand): void {
  const last = changes(crew).at(-1);
  if (!last || spareNamed(crew, last.to, last.toProvider) === hand.spare) return;
  const until = new Date(freeAt(crew, hand, changes(crew)) || crew.outside.clock()).toISOString();
  crew.log.append('model.changed', {
    from: last.to, to: hand.model, reason: 'back', until, fromProvider: last.toProvider, toProvider: hand.spare?.provider,
  });
  crew.print(`${hand.model} is back and takes over from ${String(last.to)}`);
}

interface Setback { reason: 'limit' | 'failed'; until: number }

// What takes this hand off the job, if anything does.
function setbackOf(crew: Crew, hand: Hand, result: TirionResult, failed: Turn['failed']): Setback | undefined {
  const now = crew.outside.clock();
  if (result.limit) {
    const reset = Date.parse(result.limit.resetsAt ?? '');
    // At least a minute, so that a reset time already past cannot make the same model run again and again.
    return { reason: 'limit', until: Number.isNaN(reset) ? now + UNKNOWN_OFF_MS : Math.max(now + MINUTE, reset) };
  }
  // With the main model back, a spare's failure is handled like any other.
  if (!hand.spare || offUntil(crew, undefined, changes(crew)) <= now || !failed(result)) return undefined;
  return { reason: 'failed', until: now + SET_ASIDE_MS };
}

// Logs the change of hands and returns who is free to take over, if anyone is.
function handOver(crew: Crew, hands: Hands, hand: Hand, setback: Setback): Hand | undefined {
  const change = { from: hand.model, reason: setback.reason, until: new Date(setback.until).toISOString(), fromProvider: hand.spare?.provider };
  const events = [...changes(crew), change];
  const next = freeHand(crew, hands, events);
  // With nobody free it is still logged, naming who is first back, or a restart would forget this model is off.
  const to = next ?? firstBack(crew, hands, events);
  crew.log.append('model.changed', { ...change, to: to.model, toProvider: to.spare?.provider });
  const what = setback.reason === 'limit' ? 'is at its limit' : 'failed and is set aside';
  const then = next ? `${to.model} takes over` : `no model is free, ${to.model} is first back at ${hourOf(freeAt(crew, to, events))}`;
  crew.print(`${hand.model} ${what} until ${hourOf(setback.until)}, ${then}`);
  return next;
}

function allOff(crew: Crew, hands: Hands): TirionResult {
  const events = changes(crew);
  const resetsAt = new Date(freeAt(crew, firstBack(crew, hands, events), events)).toISOString();
  return { ok: false, text: 'every model is at its limit', sessionId: '', costUsd: 0, ms: 0, limit: { resetsAt } };
}

interface Turn {
  // Whether a run that hit no limit gave nothing usable.
  failed: (result: TirionResult) => boolean;
  // Undoes what the last model left behind, before the next one gets the same request.
  rewind?: () => void;
}

interface Answer { result: TirionResult; model: string; provider?: string }

async function askTirion(crew: Crew, options: TirionOptions, turn: Turn): Promise<Answer> {
  const relief = crew.config.relief ?? [];
  if (relief.length === 0) return { result: await runModel(crew, options), model: options.model };
  const hands: Hands = [{ model: options.model }, ...relief.map((spare) => ({ model: spare.model, spare }))];
  let hand = freeHand(crew, hands, changes(crew));
  if (hand) noteReturn(crew, hand);
  // Bounded, so that short limits which end during a long run cannot keep one request going for ever.
  for (let runs = 0; hand && runs <= hands.length; runs++) {
    if (runs > 0) turn.rewind?.();
    const { model, spare } = hand;
    const asked = spare ? { ...options, model, provider: spare.provider, keyVariable: spare.keyVariable, timeoutMs: Math.min(options.timeoutMs, SPARE_RUN_MS) } : options;
    const result = await runModel(crew, asked);
    const setback = setbackOf(crew, hand, result, turn.failed);
    if (!setback) return { result, model, provider: spare?.provider };
    hand = handOver(crew, hands, hand, setback);
  }
  return { result: allOff(crew, hands), model: options.model };
}

async function write(crew: Crew, state: CaseState): Promise<{ ok: boolean }> {
  state.writes += 1;
  save(crew, state);
  // A new folder each time: a Writer orphaned by a kill may still be typing in the old one.
  const bench = await openBench(crew.root, `write-${state.case.id}-${state.writes}`, state.base);
  try {
    carryOver(crew, state, bench);
    const c = state.case;
    const prompt = writerPrompt({
      case: c,
      source: functionSource(readFileSync(join(bench.dir, c.file), 'utf8'), c.breaks[0]!.start),
      missing: state.missing,
      example: exampleTest(bench.dir, c.testDir),
      reasons: state.reasons,
      sonarRules: sonarRules(crew),
    });
    const left = crew.deadline() - crew.outside.clock();
    const { writerModels } = crew.config;
    const model = writerModels[Math.min(state.attempt, writerModels.length) - 1]!;
    // Taken after carryOver: the last attempt's test is not this Writer's work.
    const before = stageAll(crew, bench);
    const wroteNothing = () => stageAll(crew, bench) === before;
    const { result, ...writer } = await askTirion(crew, {
      cwd: bench.dir, prompt, model, access: 'auto', sessionsFile: sessionsFile(crew),
      timeoutMs: Math.max(5 * MINUTE, Math.min(WRITER_MS, left)),
    }, {
      failed: (answer) => !answer.ok && wroteNothing(),
      rewind: () => {
        stageAll(crew, bench);
        git(bench.dir, 'read-tree', '--reset', '-u', before);
      },
    });
    if (result.limit) throw new TirionLimitError(result.limit.resetsAt);
    // What Tirion says about itself decides nothing: whatever it wrote goes to the proof.
    if (!result.ok && wroteNothing()) throw new WriterFailed(`the Writer failed: ${result.text.slice(0, 300)}`);
    state.head = commitAll(crew, bench, titleOf(state));
    git(crew.root, 'update-ref', `refs/heads/${branchOf(state)}`, state.head);
    // The model that really wrote it, and its provider when that was a spare.
    logOnce(crew, 'case.written', state, { ...writer, complete: result.ok, sessionId: result.sessionId, costUsd: result.costUsd, ms: result.ms });
    return { ok: true };
  } finally {
    removeBench(crew.root, bench.dir);
  }
}

// The proof takes a red Hobbs test on broken code as a catch, so a timeout alone would pass it. It is wrapped here
// to get the same second look. Only those runs name test files; the three runs on the real code stay strict.
// A run out of memory names no failing test, so when it happens again the files that ran are named as failed.
function secondLook(runTests: RunTests): RunTests {
  return async (...args) => {
    const run = await runTests(...args);
    const files = args[3];
    if (files === undefined || !(run.onlyTimeouts || run.outOfMemory)) return run;
    const again = await runTests(...args);
    return again.outOfMemory ? { ...again, failed: [...again.failed, ...files] } : again;
  };
}

async function proveStep(crew: Crew, state: CaseState): Promise<{ ok: boolean }> {
  const bench = await openBench(crew.root, 'prover', state.head!);
  // The reset already removed any break a crash left, so the saved copy of the old source must not come back.
  rmSync(`${bench.dir}.restore.json`, { force: true });
  const proof = await prove({ ...bench, base: state.base }, state.case, secondLook(crew.outside.runTests), crew.config.testTimeoutMs);
  state.results.prove = proof;
  logOnce(crew, 'case.proved', state, { ok: proof.ok, catches: proof.catches, reasons: proof.reasons });
  return { ok: proof.ok };
}

async function openPullRequest(crew: Crew, state: CaseState): Promise<{ ok: boolean }> {
  const { github } = crew.outside;
  const title = titleOf(state);
  await outsideCall(() => github.pushBranch(branchOf(state)));
  const body = pullRequestBody(state.case, state.results.prove!.catches);
  const pr = await outsideCall(() => github.ensurePullRequest(branchOf(state), title, body));
  // An earlier attempt's description would show an outdated table.
  if (pr.existed && pr.state === 'OPEN') await outsideCall(() => github.updatePullRequest(pr.number, title, body));
  state.pr = pr;
  logOnce(crew, 'case.pr', state, { number: state.pr.number, url: state.pr.url, title });
  return { ok: true };
}

async function gate(crew: Crew, state: CaseState): Promise<{ ok: boolean }> {
  const { sonarProject, gateTimeoutMs } = crew.config;
  const found = await outsideCall(() => crew.outside.sonar(sonarProject, state.pr!.number, state.head!, gateTimeoutMs));
  if (found.status === 'TIMEOUT') {
    state.timeouts += 1;
    save(crew, state);
    if (state.timeouts >= 3) throw new Error('SonarQube never judged this pull request');
    throw new Unreachable('SonarQube did not answer in time');
  }
  state.results.gate = { status: found.status, issues: found.issues };
  logOnce(crew, 'case.gate', state, { status: found.status, issues: found.issues, sonarUrl: found.url });
  return { ok: found.status === 'OK' };
}

async function merge(crew: Crew, state: CaseState): Promise<{ ok: boolean }> {
  await outsideCall(() => crew.outside.github.mergePullRequest(state.pr!.number));
  state.results.merge = { merged: true };
  logOnce(crew, 'case.merged', state, { url: state.pr!.url, title: titleOf(state) });
  return { ok: true };
}

const passed = (source: string, target: string, path: string) => workflowEdge(source, target, { condition: { path, equals: true } });
const otherwise = (source: string) => workflowEdge(source, 'final', { kind: 'fallback' });

// One workflow per attempt; only the first one asks the Inspector.
function workflowFor(crew: Crew, state: CaseState, spec: Parameters<typeof agentStep>[1], keep: (error: unknown) => void) {
  const step = (name: string, run: (answer: string) => Promise<object> | object, args: Record<string, string> = {}) => {
    const made = tool({
      name,
      description: name,
      inputSchema: args.answer ? { answer: 'string' } : {},
      execute: async (input: { answer?: string }) => {
        try {
          return (await run(input.answer ?? '')) as never;
        } catch (error) {
          // Omega keeps only the text of a failure; the crew needs to know what kind it was.
          keep(error);
          throw error;
        }
      },
    });
    return { made, node: toolStep(name, made, { arguments: args }) };
  };
  const inspected = state.attempt === 1;
  const work = [
    step('write', () => write(crew, state)),
    step('prove', () => proveStep(crew, state)),
    step('open_pr', () => openPullRequest(crew, state)),
    step('gate', () => gate(crew, state)),
    step('merge', () => merge(crew, state)),
  ];
  const first = inspected ? [step('judge', (answer) => judge(crew, state, answer), { answer: '{{nodes.inspect.content}}' })] : [];
  const inspect = inspected ? [agentStep('inspect', spec, { input: '{{input.prompt}}' })] : [];
  const entry = inspected
    ? [workflowEdge('input', 'inspect'), workflowEdge('inspect', 'judge'), passed('judge', 'write', 'output.content.go'), otherwise('judge')]
    : [workflowEdge('input', 'write')];
  const flow = defineWorkflow({
    id: 'hobbs-case',
    name: 'Hobbs case',
    outputNodeId: 'final',
    steps: [inputStep(), ...inspect, ...[...first, ...work].map((item) => item.node), outputStep('final', { input: 'done' })],
    edges: [
      ...entry,
      workflowEdge('write', 'prove'),
      passed('prove', 'open_pr', 'output.content.ok'), otherwise('prove'),
      workflowEdge('open_pr', 'gate'),
      passed('gate', 'merge', 'output.content.ok'), otherwise('gate'),
      workflowEdge('merge', 'final'),
    ],
  });
  return { flow, tools: [...first, ...work].map((item) => item.made) };
}

const HIDDEN = new Set(['input', 'judge', 'final']);

async function runAttempt(crew: Crew, state: CaseState, progress: () => void, succeeded: () => void): Promise<void> {
  // Every step is saved; only the bookkeeping after the last one can still be owed.
  if (state.checkpoint && state.checkpoint.nextNodeIds.length === 0) return;
  let failure: unknown;
  const keep = (error: unknown) => { failure = error; };
  // An error report is JSON too, so only an answer that lists breaks counts.
  const listsBreaks = (result: TirionResult) => Array.isArray(answerJson(result.text)?.breaks);
  const model = tirionModel(crew.config.inspectorModel, {
    cwd: crew.root,
    timeoutMs: 5 * MINUTE,
    run: async (options) => {
      const turn = { failed: (answer: TirionResult) => !answer.ok && !listsBreaks(answer) };
      const { result } = await askTirion(crew, { ...options, sessionsFile: sessionsFile(crew) }, turn);
      if (result.limit) keep(new TirionLimitError(result.limit.resetsAt));
      else if (!result.ok) {
        if (listsBreaks(result)) return { ...result, ok: true };
        keep(new TirionFailed(`the Inspector failed: ${result.text.slice(0, 300)}`));
      }
      return result;
    },
  });
  const spec = { id: 'inspector', name: 'Inspector', instructions: 'You judge whether a code change alters behavior. Edit nothing.', model: model.id, tools: [] };
  const { flow, tools } = workflowFor(crew, state, spec, keep);
  const registry = new ToolRegistry();
  for (const made of tools) registry.register(made);
  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools: registry, providers: new ProviderRegistry().register(model) }),
    agents: [spec],
    journal: false,
    onEvent: (event: AgentWorkflowStreamEvent) => {
      if (event.kind !== 'workflow.step.started' || HIDDEN.has(event.nodeId!)) return;
      state.step = event.nodeId!;
      save(crew, state);
      crew.onStep?.(`${state.case.id} ${state.attempt} ${event.nodeId}`, 'start');
      crew.print(`case ${state.case.id}: ${event.nodeId} (attempt ${state.attempt})`);
    },
    onCheckpoint: (checkpoint) => {
      if (checkpoint.phase === 'failed') return;
      const before = new Set(state.checkpoint?.completedNodeIds);
      state.checkpoint = checkpoint;
      save(crew, state);
      for (const node of checkpoint.completedNodeIds) {
        if (before.has(node) || HIDDEN.has(node)) continue;
        succeeded();
        crew.onStep?.(`${state.case.id} ${state.attempt} ${node}`, 'done');
      }
      progress();
    },
  });
  const input = { input: { prompt: state.attempt === 1 ? inspectorPrompt(crew, state) : '' } };
  const done = state.checkpoint
    ? await runner.resume(flow.workflow, input, { checkpoint: state.checkpoint, allowGraphChange: true })
    : await runner.run(flow.workflow, input);
  if (done.status !== 'succeeded') throw failure ?? new Error(`the workflow ${done.status}: ${JSON.stringify(done.output)}`);
}

function rejection(results: Results): string[] {
  if (results.gate) return results.gate.issues.map((issue) => `SonarQube ${issue.rule} at ${issue.file}:${issue.line}: ${issue.message}`);
  return results.prove?.reasons ?? ['the attempt produced no proof'];
}

async function drop(crew: Crew, state: CaseState, reason: string): Promise<CaseResult> {
  if (state.pr) {
    try {
      await crew.outside.github.closePullRequest(state.pr.number, `Hobbs gave up on this case: ${reason}`);
    } catch (error) {
      crew.print(`could not close pull request ${state.pr.number}: ${redact(message(error))}`);
    }
  }
  logOnce(crew, 'case.dropped', state, { reason: redact(reason) });
  crew.print(`case ${state.case.id} dropped: ${redact(reason)}`);
  return 'dropped';
}

// Tests the case again on the newest code: an earlier test may already catch its breaks.
async function recheck(crew: Crew, state: CaseState): Promise<string | undefined> {
  state.base = await latestBase(crew);
  const bench = await openBench(crew.root, 'prover', state.base);
  const path = join(bench.dir, state.case.file);
  const now = existsSync(path) ? listBreaks(state.case.file, readFileSync(path, 'utf8')) : [];
  const same = now.filter((b) => state.case.breaks.some((old) => old.id === b.id));
  if (same.length === 0) return 'the code changed';
  const round = `recheck:${state.case.id}`;
  const missed: Break[] = [];
  for (const b of same) {
    // A verdict logged before a crash stands, so that the log and this decision can never disagree.
    let verdict = crew.log.events.find((event) => event.kind === 'break.tested' && event.id === b.id && event.round === round)?.verdict;
    // Without a logged verdict a caught break stays open, and the same case is opened again and again.
    verdict ??= (await testBreak(crew, bench, state.case.testDir, b, { sweep: 'after', round })).verdict;
    if (verdict === 'missed') missed.push(b);
  }
  if (missed.length === 0) {
    const skipped = crew.log.events.some((event) => event.kind === 'break.tested' && event.round === round && event.reason === TOOK_DOWN);
    return skipped ? `a break ${TOOK_DOWN}` : 'already caught';
  }
  state.case.breaks = missed;
  state.checked = true;
  save(crew, state);
  return undefined;
}

async function advance(crew: Crew, state: CaseState, progress: () => void, succeeded: () => void): Promise<CaseResult> {
  if (!state.checked) {
    const reason = await recheck(crew, state);
    if (reason) return drop(crew, state, reason);
  }
  for (;;) {
    await runAttempt(crew, state, progress, succeeded);
    const { judge: judged, merge: merged } = state.results;
    if (merged) {
      logOnce(crew, 'case.merged', state, { url: state.pr!.url, title: titleOf(state) });
      return 'merged';
    }
    if (judged && !judged.go) return drop(crew, state, 'every break was judged harmless');
    const reasons = rejection(state.results);
    if (state.attempt >= crew.config.maxAttempts) return drop(crew, state, reasons.join('; '));
    Object.assign(state, { attempt: state.attempt + 1, reasons, results: {}, checkpoint: undefined, step: 'write' });
    save(crew, state);
  }
}

function newState(c: Case): CaseState {
  return {
    case: structuredClone(c), checked: false, base: '', attempt: 1, reasons: [], loses: '', missing: '',
    writes: 0, timeouts: 0, step: 'recheck', results: {},
  };
}

async function waitForReset(crew: Crew, state: CaseState, error: TirionLimitError): Promise<boolean> {
  const reset = Date.parse(error.resetsAt ?? '') - crew.outside.clock();
  const ms = Number.isNaN(reset) ? UNKNOWN_RESET_MS : Math.max(MINUTE, reset);
  return pause(crew, ms, 'model limit', { caseId: state.case.id, resetsAt: error.resetsAt });
}

export async function runCase(crew: Crew, c: Case): Promise<CaseResult> {
  const state = loadCase(crew.runDir, c.id) ?? newState(c);
  save(crew, state);
  let unreachable = 0;
  const progress = () => { unreachable = 0; };
  let tirionFailures = 0;
  const succeeded = () => { tirionFailures = 0; };
  for (;;) {
    try {
      return await advance(crew, state, progress, succeeded);
    } catch (error) {
      if (error instanceof TirionLimitError) {
        if (!(await waitForReset(crew, state, error))) return 'open';
      } else if (error instanceof Unreachable) {
        unreachable += 1;
        const data = { caseId: state.case.id, error: message(error).slice(0, 200) };
        if (unreachable >= 2 && !(await pause(crew, OUTSIDE_WAIT_MS, 'GitHub or SonarQube unreachable', data))) return 'open';
      } else if (error instanceof TirionFailed) {
        tirionFailures += 1;
        // Bounded, so that one bad case can never block the whole shift.
        if (tirionFailures >= TIRION_TRIES) return drop(crew, state, message(error));
        const data = { caseId: state.case.id, error: message(error).slice(0, 200) };
        if (!(await pause(crew, OUTSIDE_WAIT_MS, 'Tirion failed', data))) return 'open';
      } else {
        return drop(crew, state, message(error));
      }
    }
  }
}
