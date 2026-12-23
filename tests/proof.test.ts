import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Bench, RunTests, TestRun } from '../src/bench.ts';
import { listBreaks } from '../src/breaks.ts';
import { prove } from '../src/proof.ts';
import type { Case } from '../src/types.ts';

const SOURCE = 'export const isAdult = (age: number) => age >= 18;\n';
const OLD = "import { expect, it } from 'vitest';\nit('old title', () => expect(1).toBe(1));\n";
const NEW = "import { expect, it } from 'vitest';\nimport { isAdult } from '../src/age.ts';\nit('counts 18 as adult', () => expect(isAdult(18)).toBe(true));\n";

let bench: Bench;
let c: Case;

const put = (file: string, text: string) => {
  mkdirSync(dirname(join(bench.dir, file)), { recursive: true });
  writeFileSync(join(bench.dir, file), text);
};
const read = (file: string) => readFileSync(join(bench.dir, file), 'utf8');
const git = (...args: string[]) => execFileSync('git', args, { cwd: bench.dir, encoding: 'utf8' });

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'hobbs-proof-'));
  bench = { root: dir, name: 'p', dir, base: '' };
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'core.autocrlf', 'false');
  put('src/age.ts', SOURCE);
  put('tests/old.hobbs.test.ts', OLD);
  git('add', '.');
  git('commit', '-qm', 'init');
  bench.base = git('rev-parse', 'HEAD').trim();
  c = { id: 'case', file: 'src/age.ts', fn: 'isAdult', testDir: 'tests', breaks: listBreaks('src/age.ts', SOURCE) };
}, 180_000);

afterEach(() => {
  rmSync(`${bench.dir}.restore.json`, { force: true });
  rmSync(bench.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}, 180_000);

const result = (failed: string[] = [], slow: string[] = []): TestRun => ({ ok: failed.length === 0, failed, slow, total: 2, ms: 1, timedOut: false, crashed: false, onlyTimeouts: false, outOfMemory: false });

// Fails the new test only for the boundary break, as a real run would.
const catchesBoundary: RunTests = async () => result(read('src/age.ts').includes('age > 18') ? ['tests/new.hobbs.test.ts > counts 18 as adult'] : []);

describe('prove', { timeout: 180_000 }, () => {
  it('keeps a test that catches a break, lists what is still missed and restores the code', async () => {
    put('tests/new.hobbs.test.ts', NEW);

    const proof = await prove(bench, c, catchesBoundary);

    expect(proof.ok).toBe(true);
    expect(proof.catches).toEqual([c.breaks.find((b) => b.op === 'boundary')?.id]);
    expect(proof.reasons).toHaveLength(c.breaks.length - 1);
    expect(proof.reasons[0]).toContain('still missed');
    expect(read('src/age.ts')).toBe(SOURCE);
    expect(existsSync(`${bench.dir}.restore.json`)).toBe(false);
  });

  it('restores the code when a run throws, and after a crash left a break in', async () => {
    put('tests/new.hobbs.test.ts', NEW);
    let runs = 0;
    await expect(prove(bench, c, async () => {
      if (++runs > 3) throw new Error('boom');
      return result();
    })).rejects.toThrow('boom');
    expect(read('src/age.ts')).toBe(SOURCE);

    put('src/age.ts', 'broken');
    writeFileSync(`${bench.dir}.restore.json`, JSON.stringify({ file: 'src/age.ts', source: SOURCE }));
    expect((await prove(bench, c, catchesBoundary)).ok).toBe(true);
  });

  it('does not count a failure outside the hobbs test files', async () => {
    put('tests/new.hobbs.test.ts', NEW);
    const proof = await prove(bench, c, async () => result(read('src/age.ts') === SOURCE ? [] : ['tests/age.test.ts > x']));
    expect(proof).toMatchObject({ ok: false, catches: [] });
  });

  it('rejects a test that is not stable on the real code', async () => {
    put('tests/new.hobbs.test.ts', NEW);
    let runs = 0;
    const proof = await prove(bench, c, async () => result(++runs === 3 ? ['tests/new.hobbs.test.ts > flaky'] : []));
    expect(proof.ok).toBe(false);
    expect(proof.reasons[0]).toContain('run 3 of 3');
  });

  // Each real run reports the next list; the runs on broken code report none.
  const slowIn = (...lists: string[][]): RunTests => async (...args) => {
    const run = await catchesBoundary(...args);
    return { ...run, slow: run.ok ? lists.shift() ?? [] : [] };
  };

  it('does not ask git anything once a test has run, since the test could have rewritten .git', async () => {
    put('tests/new.hobbs.test.ts', NEW);
    const slow = ['tests/new.hobbs.test.ts > counts 18 as adult (2.0 s)'];

    const proof = await prove(bench, c, async () => {
      rmSync(join(bench.dir, '.git'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      return result([], slow);
    });

    expect(proof.reasons[0]).toContain('too slow');
  });

  it('refuses a test that is slow in all three runs, whatever the seconds, and says what to do', async () => {
    put('tests/new.hobbs.test.ts', NEW);
    const name = 'tests/new.hobbs.test.ts > counts 18 as adult';

    const proof = await prove(bench, c, slowIn([`${name} (4.7 s)`], [`${name} (4.6 s)`], [`${name} (1.2 s)`]));

    expect(proof).toMatchObject({ ok: false, catches: [] });
    expect(proof.reasons).toEqual([`too slow: ${name} (4.7 s). One test may take at most 1 second; do the work without waiting inside a loop`]);
  });

  it.each([
    ['slow in only two runs', 'tests/new.hobbs.test.ts > x (2.0 s)', 2],
    ['slow in an untouched file', 'tests/old.hobbs.test.ts > old title (2.0 s)', 3],
    ['slow in a file of the owner', 'tests/age.test.ts > x (2.0 s)', 3],
  ])('does not block on a test that is %s', async (_, slow, times) => {
    put('tests/new.hobbs.test.ts', NEW);
    const proof = await prove(bench, c, slowIn(...Array.from({ length: times }, () => [slow])));
    expect(proof.ok).toBe(true);
  });

  it.each([
    ['a production change', 'src/age.ts', 'export const isAdult = () => true;\n', 'may not be changed'],
    ['a new file of another kind', 'tests/new.test.ts', NEW, 'may not be changed'],
    ['a removed title', 'tests/old.hobbs.test.ts', OLD.replace('old title', 'new title'), 'lost the existing test "old title"'],
    ['.only', 'tests/new.hobbs.test.ts', NEW.replace("it('", "it.only('"), 'uses .only'],
    ['a skip from the test context', 'tests/new.hobbs.test.ts', NEW.replace('() => expect', '(ctx) => ctx.skip() ?? expect'), 'uses .skip'],
    ['a destructured skip', 'tests/new.hobbs.test.ts', NEW.replace('() => expect', '({ skip }) => skip() ?? expect'), 'uses .skip'],
    ['a skip option', 'tests/new.hobbs.test.ts', NEW.replace("adult', ", "adult', { todo: true }, "), 'uses { todo }'],
    ['node:fs', 'tests/new.hobbs.test.ts', `import { readFileSync } from 'node:fs';\n${NEW}`, 'reads source files'],
    ['?raw', 'tests/new.hobbs.test.ts', `import text from '../src/age.ts?raw';\n${NEW}`, 'reads source files'],
    ['toString on a function', 'tests/new.hobbs.test.ts', NEW.replace('isAdult(18)).toBe(true)', 'isAdult.toString()).toContain(">=")'), '.toString()'],
    ['no expect', 'tests/new.hobbs.test.ts', "import { it } from 'vitest';\nit('nothing', () => {});\n", 'has no expect'],
  ])('rejects %s without running anything', async (_, file, text, reason) => {
    put(file, text);
    let runs = 0;
    const proof = await prove(bench, c, async () => {
      runs++;
      return result();
    });
    expect(proof).toMatchObject({ ok: false, catches: [] });
    expect(proof.reasons.join('\n')).toContain(reason);
    expect(runs).toBe(0);
  });

  it('sees a production change the writer committed', async () => {
    put('src/age.ts', 'export const isAdult = () => true;\n');
    git('commit', '-qam', 'sneaky');
    expect((await prove(bench, c, catchesBoundary)).reasons.join()).toContain('src/age.ts may not be changed');
  });

  it.each(['src/hidden.ts', 'tests/hidden.hobbs.test.ts'])('rejects the ignored file %s', async (file) => {
    put('.git/info/exclude', 'hidden*\n');
    put('tests/new.hobbs.test.ts', NEW);
    put(file, NEW);
    const proof = await prove(bench, c, catchesBoundary);
    expect(proof).toMatchObject({ ok: false, reasons: [`${file} is ignored by git and may not be added`] });
  });

  it('accepts the ignored node_modules link, but not a folder in its place', async () => {
    put('.git/info/exclude', 'node_modules\n');
    put('tests/new.hobbs.test.ts', NEW);
    const target = mkdtempSync(join(tmpdir(), 'hobbs-modules-'));
    const link = join(bench.dir, 'node_modules');
    writeFileSync(join(target, 'x.js'), '');
    symlinkSync(target, link, 'junction');
    try {
      expect((await prove(bench, c, catchesBoundary)).ok).toBe(true);
    } finally {
      unlinkSync(link);
      rmSync(target, { recursive: true, force: true });
    }
    put('node_modules/x.js', '');
    expect((await prove(bench, c, catchesBoundary)).reasons.join()).toContain('is ignored by git');
  });

  it('runs no hook or fsmonitor program', async () => {
    const marker = join(bench.dir, '.git', 'ran');
    put('.git/monitor', `#!/bin/sh\necho x > '${marker.replaceAll('\\', '/')}'\n`);
    chmodSync(join(bench.dir, '.git/monitor'), 0o755);
    git('config', 'core.fsmonitor', '.git/monitor');
    put('tests/new.hobbs.test.ts', NEW);
    await prove(bench, c, catchesBoundary);
    expect(existsSync(marker)).toBe(false);
  });

  it('rejects a bench whose git link was rewritten', async () => {
    const dir = `${bench.dir}-wt`;
    git('worktree', 'add', '-q', '--detach', dir);
    try {
      // Git marks the file hidden, and Windows refuses to overwrite a hidden file in place.
      rmSync(join(dir, '.git'));
      writeFileSync(join(dir, '.git'), 'gitdir: fake\n');
      const proof = await prove({ ...bench, dir }, c, catchesBoundary);
      expect(proof.reasons).toEqual(['.git may not be changed']);
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('refuses a restore file that points outside the bench', async () => {
    const outside = `${bench.dir}-outside.txt`;
    writeFileSync(`${bench.dir}.restore.json`, JSON.stringify({ file: `../${basename(outside)}`, source: 'x' }));
    await expect(prove(bench, c, catchesBoundary)).rejects.toThrow('outside the bench');
    expect(existsSync(outside)).toBe(false);
  });

  it('rejects a bench with no new test', async () => {
    expect(await prove(bench, c, catchesBoundary)).toEqual({ ok: false, reasons: ['no test was added'], catches: [] });
  });
});
