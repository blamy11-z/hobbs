import { spawn, type ChildProcess } from 'node:child_process';
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { keepAwake } from './awake.ts';
import { git, gitWith, NETWORK_VARIABLES, runTests } from './bench.ts';
import { loadConfig } from './config.ts';
import type { Outside } from './crew.ts';
import { closePullRequest, ensurePullRequest, mergePullRequest, pushBranch, updatePullRequest } from './github.ts';
import { readEvents, redact } from './log.ts';
import { pickEnv } from './programs.ts';
import { buildReport } from './report.ts';
import { waitForGate } from './sonar.ts';
import type { TirionOptions, TirionResult } from './tirion.ts';
import type { Config, Event } from './types.ts';

const USAGE = 'usage: hobbs shift [--hours N | --extend N] | sweep | report [run] | status | plug-test';
const print = (line: string) => console.log(redact(line));

// Omega takes seconds to load, so only the commands that need it pay for it.
const shiftModule = () => import('./shift.ts');

export async function realOutside(root: string, config: Config): Promise<Outside> {
  const { runTirion } = await import('./tirion.ts');
  const options = { cwd: root, base: config.baseBranch };
  return {
    runTirion,
    runTests,
    github: {
      fetchBase: async () => {
        gitWith(pickEnv(NETWORK_VARIABLES), root, 'fetch', '--quiet', 'origin', config.baseBranch);
        return `origin/${config.baseBranch}`;
      },
      pushBranch: (branch) => pushBranch(branch, options),
      ensurePullRequest: (branch, title, body) => ensurePullRequest(branch, title, body, options),
      updatePullRequest: (number, title, body) => updatePullRequest(number, title, body, options),
      mergePullRequest: (number) => mergePullRequest(number, options),
      closePullRequest: (number, comment) => closePullRequest(number, comment, options),
    },
    sonar: (project, pullRequest, headSha, timeoutMs) => waitForGate(project, pullRequest, headSha, timeoutMs),
    clock: Date.now,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  };
}

// The plug test: a tiny shift in a temp folder whose child process is killed and started again.

const PLUG_SOURCE = 'export function canVote(age: number): boolean {\n  return age >= 18;\n}\n';
const PLUG_TEST = `import { expect, it } from 'vitest';
import { canVote } from '../src/vote.ts';

it('lets an adult vote', () => expect(canVote(40)).toBe(true));
`;
const PLUG_WRITTEN = `import { expect, it } from 'vitest';
import { canVote } from '../src/vote.ts';

it('a voter loses the vote on the 18th birthday', () => expect(canVote(18)).toBe(true));
it('a child could vote', () => expect(canVote(17)).toBe(false));
`;
// Where a child is stopped dead: while the Writer works, and between opening a pull request and logging it.
const KILLS = ['write', 'open_pr'];
const STAGE_LIMIT_MS = 5 * 60_000;
const PLUG_CONFIG: Config = {
  repo: 'stand-in/plug', sonarProject: 'stand-in', baseBranch: 'main', targets: [{ file: 'src/vote.ts', testDir: 'tests' }],
  hours: 1, writerModels: ['stand-in-writer'], inspectorModel: 'stand-in-inspector', testTimeoutMs: 120_000, gateTimeoutMs: 1000,
  maxAttempts: 2, casesPerFunction: 2,
};

interface PlugPull { branch: string; state: 'OPEN' | 'MERGED' }

async function hang(dir: string, point: string, wanted: string): Promise<void> {
  if (point !== wanted) return;
  writeFileSync(join(dir, '.hobbs', `hang-${point}`), 'here');
  await new Promise(() => setInterval(() => {}, 1000));
}

async function standInOutside(dir: string, wanted: string): Promise<Outside> {
  const { loadJson, saveJson } = await import('./crew.ts');
  const pullsFile = join(dir, '.hobbs', 'stand-in-pulls.json');
  const pulls = () => loadJson<PlugPull[]>(pullsFile) ?? [];
  // Time only moves when the shift sleeps, so waiting for the end of the shift takes no time.
  let slept = 0;
  const answer = (text: string): TirionResult => ({ ok: true, text, sessionId: 'stand-in', costUsd: 0, ms: 1 });
  return {
    runTirion: async (options: TirionOptions) => {
      if (options.model === PLUG_CONFIG.inspectorModel) return answer('{"loses":"an 18 year old cannot vote"}');
      await hang(dir, 'write', wanted);
      writeFileSync(join(options.cwd, 'tests', 'can-vote.hobbs.test.ts'), PLUG_WRITTEN);
      return answer('written');
    },
    runTests,
    github: {
      fetchBase: async () => 'main',
      pushBranch: async () => {},
      ensurePullRequest: async (branch) => {
        const known = pulls();
        const existed = known.some((pull) => pull.branch === branch);
        if (!existed) saveJson(pullsFile, [...known, { branch, state: 'OPEN' }]);
        await hang(dir, 'open_pr', wanted);
        const number = pulls().findIndex((pull) => pull.branch === branch) + 1;
        return { number, url: `https://example.invalid/pull/${number}`, state: 'OPEN', existed };
      },
      updatePullRequest: async () => {},
      mergePullRequest: async (number) => {
        const known = pulls();
        const pull = known[number - 1]!;
        if (pull.state !== 'MERGED') git(dir, 'update-ref', 'refs/heads/main', `refs/heads/${pull.branch}`);
        pull.state = 'MERGED';
        saveJson(pullsFile, known);
        await hang(dir, 'merge', wanted);
      },
      closePullRequest: async () => {},
    },
    sonar: async () => ({ status: 'OK', issues: [], url: 'https://example.invalid/gate' }),
    clock: () => Date.now() + slept,
    sleep: async (ms) => { slept += ms; },
  };
}

// Loads everything, then waits for the word, so that a restart does not spend the test's minute on loading.
async function plugChild(dir: string, wanted: string): Promise<void> {
  const { startShift } = await shiftModule();
  const go = await new Promise<boolean>((done) => {
    process.stdin.once('data', () => done(true));
    process.stdin.once('end', () => done(false));
  });
  process.stdin.destroy();
  if (!go) return;
  const trace = join(dir, '.hobbs', 'steps.log');
  await startShift(PLUG_CONFIG, {
    root: dir,
    outside: await standInOutside(dir, wanted),
    print,
    onStep: (step, phase) => appendFileSync(trace, `${phase} ${step}\n`),
  });
}

function plugRepo(dir: string): void {
  const put = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  put('.gitignore', 'node_modules\n.hobbs/\nruns/\n');
  put('src/vote.ts', PLUG_SOURCE);
  put('tests/vote.test.ts', PLUG_TEST);
  mkdirSync(join(dir, '.hobbs'), { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'plug-test');
  git(dir, 'config', 'user.email', 'plug-test@example.invalid');
  git(dir, 'add', '.');
  git(dir, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'weak test');
  symlinkSync(fileURLToPath(new URL('../node_modules', import.meta.url)), join(dir, 'node_modules'), 'junction');
}

// The links go first, so that deleting the folder can never walk into the real node_modules.
function removePlugRepo(dir: string): void {
  const worktrees = join(dir, '.hobbs', 'worktrees');
  const folders = existsSync(worktrees) ? readdirSync(worktrees).map((name) => join(worktrees, name)) : [];
  for (const folder of [dir, ...folders]) {
    const link = join(folder, 'node_modules');
    if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link);
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function standBy(dir: string, wanted: string): ChildProcess {
  const script = fileURLToPath(import.meta.url);
  const env = { ...process.env, NODE_COMPILE_CACHE: join(tmpdir(), 'hobbs-compile-cache') };
  return spawn(process.execPath, [script, 'plug-child', dir, wanted], { env, stdio: ['pipe', 'inherit', 'inherit'], shell: false });
}

// Runs one child until it reaches the point where the plug is pulled, or to its end.
async function runChild(dir: string, wanted: string, child: ChildProcess): Promise<void> {
  child.stdin!.end('go\n');
  const exited = new Promise<number | null>((done) => child.once('exit', done));
  const marker = join(dir, '.hobbs', `hang-${wanted}`);
  const started = Date.now();
  while (child.exitCode === null && child.signalCode === null && !existsSync(marker)) {
    // Generous, because a busy laptop needs minutes for what usually takes seconds.
    if (Date.now() - started > STAGE_LIMIT_MS) {
      child.kill('SIGKILL');
      throw new Error(`the shift did not get to "${wanted}" in time`);
    }
    await new Promise((done) => setTimeout(done, 50));
  }
  if (existsSync(marker)) {
    child.kill('SIGKILL');
    await exited;
    print(`--- plug pulled during ${wanted} (SIGKILL) ---`);
    return;
  }
  const code = await exited;
  if (wanted !== 'none' || code !== 0) throw new Error(`the shift ended with code ${code} while waiting for "${wanted}"`);
}

export interface StepCount { step: string; started: number; finished: number; repeated: boolean }

// A step may start again when a kill cut it off, but never after it finished.
export function countSteps(trace: string): StepCount[] {
  const found = new Map<string, StepCount>();
  for (const line of trace.split('\n').filter(Boolean)) {
    const at = line.indexOf(' ');
    const step = line.slice(at + 1);
    const count = found.get(step) ?? { step, started: 0, finished: 0, repeated: false };
    found.set(step, count);
    if (count.finished > 0) count.repeated = true;
    if (line.slice(0, at) === 'start') count.started += 1;
    else count.finished += 1;
  }
  return [...found.values()];
}

function repeatedLines(events: Event[]): string[] {
  const seen = new Set<string>();
  const repeated: string[] = [];
  for (const event of events) {
    if (!/^(?:break\.|case\.)/.test(event.kind)) continue;
    const key = [event.kind, event.caseId, event.attempt, event.id, event.round].filter((part) => part !== undefined).join(' ');
    if (seen.has(key)) repeated.push(key);
    seen.add(key);
  }
  return repeated;
}

// Reads the folder itself rather than loading the shift, which would add seconds of loading.
function verdict(dir: string): boolean {
  const runs = join(dir, 'runs');
  const events = readdirSync(runs).flatMap((name) => readEvents(join(runs, name)));
  const steps = countSteps(readFileSync(join(dir, '.hobbs', 'steps.log'), 'utf8'));
  print('\nstep (case, attempt, name)   ran');
  for (const count of steps) {
    let note = 'once';
    if (count.started > 1) note = `${count.started} times: cut off by a kill, finished once`;
    if (count.repeated) note = 'TWICE after it had finished';
    print(`${count.step.padEnd(28)} ${note}`);
  }
  const broke = events.filter((event) => event.kind === 'break.tested').length;
  const repeated = repeatedLines(events);
  const merged = events.some((event) => event.kind === 'case.merged');
  print(`${broke} break runs logged; finished steps that ran twice: ${steps.filter((count) => count.repeated).length}; log lines written twice: ${repeated.length}`);
  const ended = events.some((event) => event.kind === 'shift.ended');
  return ended && readdirSync(runs).length === 1 && merged && repeated.length === 0 && !steps.some((count) => count.repeated);
}

export async function plugTest(): Promise<boolean> {
  print('plug-test: the Writer, the Inspector, GitHub and the SonarQube gate are stand-ins; git, the test runs and the kills are real.');
  const dir = mkdtempSync(join(tmpdir(), 'hobbs-plug-'));
  const started = Date.now();
  const children: ChildProcess[] = [];
  try {
    plugRepo(dir);
    const points = [...KILLS, 'none'];
    for (const [index, point] of points.entries()) {
      // Only the next two load ahead: more at once slow each other down.
      for (const next of points.slice(children.length, index + 2)) children.push(standBy(dir, next));
      await runChild(dir, point, children[index]!);
    }
    const ok = verdict(dir);
    print(`${ok ? 'plug-test passed' : 'plug-test FAILED'} in ${Math.round((Date.now() - started) / 1000)} s`);
    return ok;
  } finally {
    for (const child of children) child.kill('SIGKILL');
    removePlugRepo(dir);
  }
}

function numberAfter(args: string[], option: string): number | undefined {
  const at = args.indexOf(option);
  return at < 0 ? undefined : Number(args[at + 1]);
}

async function shift(root: string, args: string[]): Promise<void> {
  const hours = numberAfter(args, '--hours');
  const extend = numberAfter(args, '--extend');
  if (hours !== undefined && extend !== undefined) throw new Error('use either --hours or --extend, not both');
  // Loading the config with these hours also checks that the number is usable.
  const wanted = extend ?? hours;
  const config = loadConfig(root, wanted === undefined ? {} : { hours: wanted });
  const { startShift } = await shiftModule();
  const release = keepAwake();
  try {
    await startShift(config, { root, outside: await realOutside(root, config), print, extend });
  } finally {
    release();
  }
}

async function sweep(root: string): Promise<void> {
  const config = loadConfig(root);
  const { sweepOnce } = await shiftModule();
  const events = await sweepOnce(config, { root, outside: await realOutside(root, config), print });
  const data = buildReport(events);
  print(`${data.tested} breaks, ${data.noticedBefore} noticed by the tests, ${data.missed.length} missed`);
}

async function report(root: string, name: string | undefined): Promise<void> {
  const { latestRun, writeReport } = await shiftModule();
  const run = name === undefined ? latestRun(root) : [resolve(root, name), join(root, 'runs', name)].find((path) => existsSync(join(path, 'events.jsonl')));
  if (!run) throw new Error(name === undefined ? 'there is no shift yet' : `no such run: ${name}`);
  print(writeReport(run));
}

async function status(root: string): Promise<void> {
  const { hasEnded, latestRun, position } = await shiftModule();
  const run = latestRun(root);
  if (!run) {
    print('there is no shift yet');
    return;
  }
  const events = readEvents(run);
  const data = buildReport(events);
  const { caseId, step } = position(run, events);
  const where = caseId ? `case ${caseId} at ${step}` : step;
  print(hasEnded(events) ? 'the last shift has ended' : `a shift is unfinished: ${where}`);
  // A case whose breaks turned out to be caught was not given up.
  const gaveUp = data.dropped.filter((value) => value.reason !== 'already caught').length;
  print(`${data.tested} breaks tested, ${data.merged.length} cases merged, gave up on ${gaveUp}, ${data.open.length} open`);
  if (events.length > 0) print(`last event: ${events.at(-1)!.kind} at ${events.at(-1)!.t}`);
}

export async function main(argv: string[], root: string = process.cwd()): Promise<number> {
  const [command, ...args] = argv;
  // Nobody is there at night to answer a password prompt.
  process.env.GIT_TERMINAL_PROMPT = '0';
  switch (command) {
    case 'shift': await shift(root, args); return 0;
    case 'sweep': await sweep(root); return 0;
    case 'report': await report(root, args[0]); return 0;
    case 'status': await status(root); return 0;
    case 'plug-test': return (await plugTest()) ? 0 : 1;
    case 'plug-child': await plugChild(args[0]!, args[1]!); return 0;
    default: print(USAGE); return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (error: unknown) => {
      console.error(redact(error instanceof Error ? error.message : String(error)));
      process.exitCode = 1;
    },
  );
}
