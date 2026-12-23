import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { findProgram, pickEnv, SYSTEM_VARIABLES } from './programs.ts';

// `base` is the commit the bench was reset to, so later diffs cannot drift when the branch moves.
export interface Bench { root: string; name: string; dir: string; base: string }
export interface TestRun { ok: boolean; failed: string[]; slow: string[]; total: number; ms: number; timedOut: boolean; crashed: boolean; onlyTimeouts: boolean; outOfMemory: boolean }
export type RunTests = (bench: Bench, testDir: string, timeoutMs: number, only?: string[]) => Promise<TestRun>;

// Well under vitest's own limit of 5 s per test, which a busy machine turns into a failure on correct code.
export const SLOW_TEST_MS = 1000;
// A break can make a loop allocate for ever, which would take all the memory of the computer and Hobbs with it.
const MEMORY_LIMIT_MB = 1024;

interface Assertion { fullName: string; status: string; duration?: number | null; failureMessages?: string[] | null }

interface Report {
  numTotalTests: number;
  testResults: { name: string; status: string; assertionResults: Assertion[] }[];
}

// Nothing can exist below a regular file, so git finds no hooks there.
const NO_HOOKS = join(fileURLToPath(import.meta.url), 'no-hooks');
export const SAFE_GIT: readonly string[] = ['-c', `core.hooksPath=${NO_HOOKS}`, '-c', 'core.fsmonitor=false'];

// Only the calls that reach the remote add these: what signing in and getting through a proxy need.
export const NETWORK_VARIABLES: readonly string[] = [
  'SSH_AUTH_SOCK', 'SSH_AGENT_PID', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'XDG_CONFIG_HOME', 'GH_CONFIG_DIR', 'GH_TOKEN', 'GITHUB_TOKEN',
];

export function gitEnv(extra: Record<string, string> = {}): Record<string, string> {
  // Nobody is there at night to answer a password prompt.
  return { ...pickEnv(SYSTEM_VARIABLES), GIT_TERMINAL_PROMPT: '0', ...extra };
}

export function gitWith(extra: Record<string, string>, cwd: string, ...args: string[]): string {
  const done = spawnSync(findProgram('git'), [...SAFE_GIT, ...args], {
    cwd, env: gitEnv(extra), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  if (done.status !== 0) throw new Error(`git ${args.find((arg, i) => arg !== '-c' && args[i - 1] !== '-c')} failed: ${done.stderr || done.error?.message}`);
  return done.stdout;
}

export function git(cwd: string, ...args: string[]): string {
  return gitWith({}, cwd, ...args);
}

export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    try {
      spawnSync(findProgram('taskkill'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    } catch {
      // This runs in timers, where a throw would end Hobbs. Stop at least the child itself.
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    }
    return;
  }
  try {
    // The child was started detached, so its pid also names its process group.
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
}

export async function openBench(root: string, name: string, ref: string): Promise<Bench> {
  if (!/^[\w-][\w.-]*$/.test(name)) throw new Error(`Bad bench name: ${name}`);
  const top = resolve(root);
  const dir = join(top, '.hobbs', 'worktrees', name);
  const base = git(top, 'rev-parse', '--verify', `${ref}^{commit}`).trim();
  // git clean and recursive deletes must never walk through the link into the real node_modules.
  unlinkModules(dir);
  if (!reset(top, dir, base)) recreate(top, dir, base);
  linkModules(top, dir);
  return { root: top, name, dir, base };
}

function unlinkModules(dir: string): void {
  const link = join(dir, 'node_modules');
  if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(link);
}

function samePath(a: string, b: string): boolean {
  return relative(realpathSync.native(a), realpathSync.native(b)) === '';
}

// A rewritten `.git` file could name a git directory of the writer's own, whose config runs programs.
export function ownsGitLink(root: string, dir: string): boolean {
  try {
    const link = readFileSync(join(dir, '.git'), 'utf8');
    if (!link.startsWith('gitdir: ')) return false;
    const common = resolve(root, git(root, 'rev-parse', '--git-common-dir').trim());
    return samePath(resolve(dir, link.slice('gitdir: '.length).trim(), '..'), join(common, 'worktrees'));
  } catch {
    return false;
  }
}

function reset(root: string, dir: string, base: string): boolean {
  if (!ownsGitLink(root, dir)) return false;
  try {
    // A broken worktree would make git act on the enclosing repository instead.
    if (!samePath(git(dir, 'rev-parse', '--show-toplevel').trim(), dir)) return false;
    const lock = git(dir, 'rev-parse', '--git-path', 'index.lock').trim();
    rmSync(isAbsolute(lock) ? lock : join(dir, lock), { force: true });
    git(dir, 'checkout', '--force', '--detach', base);
    git(dir, 'reset', '--hard', base);
    git(dir, 'clean', '-fdx');
    return true;
  } catch {
    return false;
  }
}

function recreate(root: string, dir: string, base: string): void {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  try {
    // A crash during `worktree add` leaves the entry locked, which prune then skips.
    git(root, 'worktree', 'unlock', dir);
  } catch {
    // Not locked or not registered.
  }
  git(root, 'worktree', 'prune');
  mkdirSync(join(dir, '..'), { recursive: true });
  git(root, 'worktree', 'add', '--force', '--detach', dir, base);
}

function linkModules(root: string, dir: string): void {
  const target = join(root, 'node_modules');
  const link = join(dir, 'node_modules');
  if (existsSync(target) && !existsSync(link)) symlinkSync(target, link, 'junction');
}

function testEnv(memoryMb: number): NodeJS.ProcessEnv {
  // A model wrote these tests, so they get no secrets from our environment.
  // NODE_OPTIONS and not a flag of the command: the workers vitest starts must get the limit too.
  return { ...pickEnv(SYSTEM_VARIABLES), CI: 'true', NODE_OPTIONS: `--max-old-space-size=${memoryMb}` };
}

// V8 prints this as it ends a process at its limit, and vitest passes on what its workers print.
const ranOut = (line: string) => line.startsWith('FATAL ERROR:') && line.includes('JavaScript heap out of memory');

// Looked at line by line as it arrives, so that tests which print without end cost no memory here.
function watchMemory(stream: Readable): () => boolean {
  let rest = '';
  let found = false;
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    const lines = (rest + chunk).split('\n');
    found ||= lines.some(ranOut);
    rest = lines.at(-1)!.slice(0, 1000);
  });
  return () => found;
}

interface Ended { code: number; timedOut: boolean; outOfMemory: boolean }

function runProcess(args: string[], cwd: string, timeoutMs: number, memoryMb: number): Promise<Ended> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, args, {
      cwd, env: testEnv(memoryMb), stdio: ['ignore', 'ignore', 'pipe'], shell: false, windowsHide: true,
      detached: process.platform !== 'win32',
    });
    const outOfMemory = watchMemory(child.stderr!);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) killTree(child.pid);
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      // The last words may still be in the pipe. A process a test left behind can hold it open, so not for ever.
      const finish = () => {
        clearTimeout(grace);
        child.stderr!.destroy();
        done({ code: code ?? 1, timedOut, outOfMemory: !timedOut && code !== 0 && outOfMemory() });
      };
      const grace = setTimeout(finish, 2000);
      child.once('close', finish);
    });
  });
}

function readReport(file: string): Report | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Report;
  } catch {
    return undefined;
  }
}

function slowTests(file: string, assertions: Assertion[]): string[] {
  return assertions
    .filter((a) => (a.duration ?? 0) > SLOW_TEST_MS)
    .map((a) => `${file} > ${a.fullName} (${(Number(a.duration) / 1000).toFixed(1)} s)`);
}

// Anchored to the start, so that an assertion which only quotes these words does not count.
const TIMEOUT_MESSAGE = /^(?:(?:Error|TestTimeoutError|HookTimeoutError): )?(?:Test|Hook) timed out in \d/;

// Every message, because a test can fail an expect and then also time out in a hook.
function failedByTimeout(a: Assertion): boolean {
  const messages = a.failureMessages ?? [];
  return messages.length > 0 && messages.every((message) => TIMEOUT_MESSAGE.test(message));
}

interface Summary { failed: string[]; slow: string[]; total: number; brokenFile: boolean; onlyTimeouts: boolean }

function summarize(report: Report | undefined, dir: string): Summary {
  const failed: string[] = [];
  let otherFailure = false;
  const slow: string[] = [];
  let brokenFile = report === undefined;
  for (const suite of report?.testResults ?? []) {
    const file = relative(realpathSync.native(dir), suite.name).replaceAll('\\', '/');
    const bad = suite.assertionResults.filter((a) => a.status === 'failed');
    failed.push(...bad.map((a) => `${file} > ${a.fullName}`));
    slow.push(...slowTests(file, suite.assertionResults));
    if (!bad.every(failedByTimeout)) otherFailure = true;
    // A file that fails without a failing test did not load or blew up outside the tests.
    if (suite.status === 'failed' && bad.length === 0) brokenFile = true;
  }
  const onlyTimeouts = failed.length > 0 && !otherFailure && !brokenFile;
  return { failed, slow, total: report?.numTotalTests ?? 0, brokenFile, onlyTimeouts };
}

export async function runTests(
  bench: Bench, testDir: string, timeoutMs: number, only: string[] = [], memoryMb = MEMORY_LIMIT_MB,
): Promise<TestRun> {
  const out = mkdtempSync(join(tmpdir(), 'hobbs-run-'));
  const file = join(out, 'report.json');
  const vitest = join(bench.dir, 'node_modules', 'vitest', 'vitest.mjs');
  const args = [vitest, 'run', ...only, '--root', bench.dir, '--dir', testDir, '--reporter=json', `--outputFile=${file}`];
  const started = Date.now();
  try {
    const { code, timedOut, outOfMemory } = await runProcess(args, bench.dir, timeoutMs, memoryMb);
    const ms = Date.now() - started;
    const { failed, slow, total, brokenFile, onlyTimeouts } = summarize(readReport(file), bench.dir);
    // A worker that ran out leaves its file failed without a failing test, which is not a file that does not load.
    const crashed = !timedOut && !outOfMemory && (brokenFile || (code !== 0 && failed.length === 0));
    const ok = code === 0 && !timedOut && !crashed && total > 0;
    return { ok, failed, slow, total, ms, timedOut, crashed, onlyTimeouts, outOfMemory };
  } finally {
    rmSync(out, { recursive: true, force: true, maxRetries: 5 });
  }
}
