import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

// `base` is the commit the bench was reset to, so later diffs cannot drift when the branch moves.
export interface Bench { root: string; name: string; dir: string; base: string }
export interface TestRun { ok: boolean; failed: string[]; total: number; ms: number; timedOut: boolean; crashed: boolean }
export type RunTests = (bench: Bench, testDir: string, timeoutMs: number, only?: string[]) => Promise<TestRun>;

interface Report {
  numTotalTests: number;
  testResults: { name: string; status: string; assertionResults: { fullName: string; status: string }[] }[];
}

export function git(cwd: string, ...args: string[]): string {
  const done = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  if (done.status !== 0) throw new Error(`git ${args[0]} failed: ${done.stderr || done.error?.message}`);
  return done.stdout;
}

export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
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
  if (!reset(dir, base)) recreate(top, dir, base);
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

function reset(dir: string, base: string): boolean {
  if (!existsSync(join(dir, '.git'))) return false;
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

function testEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, CI: 'true' };
  // Inherited when Hobbs's own tests run this inside vitest.
  for (const key of Object.keys(env)) {
    if (/^(VITEST|NODE_ENV$|TEST$)/.test(key)) delete env[key];
  }
  return env;
}

function runProcess(args: string[], cwd: string, timeoutMs: number): Promise<{ code: number; timedOut: boolean }> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, args, {
      cwd, env: testEnv(), stdio: 'ignore', shell: false, windowsHide: true, detached: process.platform !== 'win32',
    });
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
      done({ code: code ?? 1, timedOut });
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

function summarize(report: Report | undefined, dir: string): { failed: string[]; total: number; brokenFile: boolean } {
  const failed: string[] = [];
  let brokenFile = report === undefined;
  for (const suite of report?.testResults ?? []) {
    const file = relative(realpathSync.native(dir), suite.name).replaceAll('\\', '/');
    const bad = suite.assertionResults.filter((a) => a.status === 'failed');
    failed.push(...bad.map((a) => `${file} > ${a.fullName}`));
    // A file that fails without a failing test did not load or blew up outside the tests.
    if (suite.status === 'failed' && bad.length === 0) brokenFile = true;
  }
  return { failed, total: report?.numTotalTests ?? 0, brokenFile };
}

export async function runTests(bench: Bench, testDir: string, timeoutMs: number, only: string[] = []): Promise<TestRun> {
  const out = mkdtempSync(join(tmpdir(), 'hobbs-run-'));
  const file = join(out, 'report.json');
  const vitest = join(bench.dir, 'node_modules', 'vitest', 'vitest.mjs');
  const args = [vitest, 'run', ...only, '--root', bench.dir, '--dir', testDir, '--reporter=json', `--outputFile=${file}`];
  const started = Date.now();
  try {
    const { code, timedOut } = await runProcess(args, bench.dir, timeoutMs);
    const ms = Date.now() - started;
    const { failed, total, brokenFile } = summarize(readReport(file), bench.dir);
    const crashed = !timedOut && (brokenFile || (code !== 0 && failed.length === 0));
    return { ok: code === 0 && !timedOut && !crashed && total > 0, failed, total, ms, timedOut, crashed };
  } finally {
    rmSync(out, { recursive: true, force: true, maxRetries: 5 });
  }
}
