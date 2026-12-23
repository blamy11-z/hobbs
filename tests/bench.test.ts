import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gitWith, openBench, runTests, SLOW_TEST_MS } from '../src/bench.ts';

let root = '';

const put = (dir: string, file: string, text: string) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
};
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8').replaceAll('\r\n', '\n');

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'hobbs-bench-'));
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  put(root, '.gitignore', 'node_modules/\n.hobbs/\n');
  put(root, 'src/add.ts', 'export const add = (a: number, b: number) => a + b;\n');
  put(root, 'tests/add.test.ts', "import { expect, it } from 'vitest';\nimport { add } from '../src/add.ts';\nit('adds', () => expect(add(1, 2)).toBe(3));\n");
  git('add', '.');
  git('commit', '-qm', 'init');
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction');
});

afterAll(() => {
  rmSync(join(root, '.hobbs', 'worktrees', 'a', 'node_modules'), { force: true });
  rmSync(join(root, 'node_modules'), { force: true });
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('gitWith', () => {
  it('hands git the extra variables and none of our secrets', () => {
    process.env.HOBBS_MADE_UP_SECRET = 'do-not-pass';
    try {
      const out = gitWith({ HOBBS_EXTRA: 'given' }, root, '-c', 'alias.leak=!echo "$HOBBS_EXTRA/$HOBBS_MADE_UP_SECRET"', 'leak');
      expect(out.trim()).toBe('given/');
    } finally {
      delete process.env.HOBBS_MADE_UP_SECRET;
    }
  });
});

describe('openBench', () => {
  it('resets a bench a crash left dirty, without touching the real node_modules', async () => {
    const first = await openBench(root, 'a', 'HEAD');
    put(first.dir, 'src/add.ts', 'broken');
    put(first.dir, 'tests/stray.test.ts', 'stray');
    const lock = execFileSync('git', ['rev-parse', '--git-path', 'index.lock'], { cwd: first.dir, encoding: 'utf8' }).trim();
    writeFileSync(resolve(first.dir, lock), '');

    const again = await openBench(root, 'a', 'HEAD');

    expect(again.dir).toBe(first.dir);
    expect(read(again.dir, 'src/add.ts')).toContain('a + b');
    expect(existsSync(join(again.dir, 'tests/stray.test.ts'))).toBe(false);
    expect(existsSync(join(again.dir, 'node_modules/vitest/vitest.mjs'))).toBe(true);
    expect(existsSync(resolve('node_modules/vitest/vitest.mjs'))).toBe(true);
  }, 60_000);

  it('recreates a bench whose git link is gone and leaves the main checkout alone', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    rmSync(join(bench.dir, '.git'));
    put(root, 'local.txt', 'keep me');

    await openBench(root, 'a', 'HEAD');

    expect(existsSync(join(bench.dir, '.git'))).toBe(true);
    expect(read(root, 'local.txt')).toBe('keep me');
  }, 60_000);

  it('recreates a bench whose git link was pointed elsewhere', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    const link = read(bench.dir, '.git');
    // Git marks the file hidden, and Windows refuses to overwrite a hidden file in place.
    rmSync(join(bench.dir, '.git'));
    put(bench.dir, '.git', 'gitdir: fake\n');

    await openBench(root, 'a', 'HEAD');

    expect(read(bench.dir, '.git')).toBe(link);
  }, 60_000);

  it('refuses a name that would leave the worktrees folder', async () => {
    await expect(openBench(root, '..', 'HEAD')).rejects.toThrow('Bad bench name');
  });
});

describe('runTests', () => {
  it('reports a passing run, then the failing test by file and name', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    expect(await runTests(bench, 'tests', 60_000)).toMatchObject({ ok: true, total: 1, failed: [], timedOut: false, crashed: false });

    put(bench.dir, 'src/add.ts', 'export const add = (a: number, b: number) => a - b;\n');
    expect(await runTests(bench, 'tests', 60_000)).toMatchObject({ ok: false, failed: ['tests/add.test.ts > adds'], crashed: false });
  }, 120_000);

  it('names the tests that took longer than the limit, with their seconds', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    put(bench.dir, 'tests/slow.test.ts', [
      "import { it } from 'vitest';",
      "it('is quick', () => {});",
      `it('waits', () => new Promise((done) => setTimeout(done, ${SLOW_TEST_MS + 200})));`,
    ].join('\n'));
    const run = await runTests(bench, 'tests', 60_000, ['tests/slow.test.ts']);
    expect(run.slow).toEqual([expect.stringMatching(/^tests\/slow\.test\.ts > waits \(\d+\.\d s\)$/)]);
  }, 120_000);

  it('keeps our secrets away from the tests', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    put(bench.dir, 'tests/env.test.ts', [
      "import { expect, it } from 'vitest';",
      "it('sees only what it needs', () => {",
      '  expect(process.env.HOBBS_MADE_UP_SECRET).toBeUndefined();',
      "  expect(process.env.CI).toBe('true');",
      '});',
    ].join('\n'));
    process.env.HOBBS_MADE_UP_SECRET = 'do-not-pass';
    try {
      expect(await runTests(bench, 'tests', 60_000, ['tests/env.test.ts'])).toMatchObject({ ok: true, total: 1 });
    } finally {
      delete process.env.HOBBS_MADE_UP_SECRET;
    }
  }, 120_000);

  it('calls a file that does not load a crash', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    put(bench.dir, 'src/add.ts', 'export const add = (;\n');
    expect(await runTests(bench, 'tests', 60_000)).toMatchObject({ ok: false, failed: [], crashed: true, outOfMemory: false });
  }, 120_000);

  it('tells failures that are all timeouts from other failures', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    put(bench.dir, 'tests/late.test.ts', [
      "import { beforeEach, describe, it } from 'vitest';",
      'const never = () => new Promise<void>(() => {});',
      "it('waits forever', never, 50);",
      "describe('hooked', () => { beforeEach(never, 50); it('never starts', () => {}); });",
    ].join('\n'));
    // Quoting vitest's words in a failed expect is not a timeout.
    put(bench.dir, 'tests/quote.test.ts', [
      "import { expect, it } from 'vitest';",
      "it('quotes', () => expect('x').toBe('Test timed out in 5000ms'));",
    ].join('\n'));
    put(bench.dir, 'tests/broken.test.ts', 'export const x = (;\n');
    const only = (...files: string[]) => runTests(bench, 'tests', 60_000, files);

    const late = await only('tests/late.test.ts');
    expect(late).toMatchObject({ ok: false, onlyTimeouts: true });
    expect(late.failed).toHaveLength(2);
    expect(await only('tests/late.test.ts', 'tests/quote.test.ts')).toMatchObject({ onlyTimeouts: false });
    expect(await only('tests/late.test.ts', 'tests/broken.test.ts')).toMatchObject({ onlyTimeouts: false, crashed: true });
    expect(await only('tests/add.test.ts')).toMatchObject({ ok: true, onlyTimeouts: false });
  }, 120_000);

  it('stops a run that takes all its memory, in the workers too, and says so', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    put(bench.dir, 'tests/greedy.test.ts', [
      "import { it } from 'vitest';",
      "it('never stops pushing', () => { const all: number[][] = []; for (;;) all.push(new Array(1000).fill(1)); });",
    ].join('\n'));

    // A far smaller limit than in a shift, so that the loop is quick and harmless.
    const run = await runTests(bench, 'tests', 60_000, ['tests/greedy.test.ts'], 128);

    expect(run).toMatchObject({ ok: false, outOfMemory: true, timedOut: false, crashed: false, onlyTimeouts: false });
  }, 120_000);

  it('kills the whole process tree on timeout', async () => {
    const bench = await openBench(root, 'a', 'HEAD');
    const beat = join(root, 'beat.txt');
    put(bench.dir, 'tests/hang.test.ts', [
      "import { appendFileSync } from 'node:fs';",
      "import { it } from 'vitest';",
      `it('hangs', () => { for (;;) { appendFileSync(${JSON.stringify(beat)}, '.'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); } });`,
    ].join('\n'));

    const run = await runTests(bench, 'tests', 8_000, ['tests/hang.test.ts']);

    expect(run).toMatchObject({ ok: false, timedOut: true, crashed: false });
    await new Promise((done) => setTimeout(done, 500));
    const size = readFileSync(beat).length;
    await new Promise((done) => setTimeout(done, 500));
    expect(size).toBeGreaterThan(0);
    expect(readFileSync(beat).length).toBe(size);
  }, 60_000);
});
