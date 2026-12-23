import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { git } from '../src/bench.ts';
import type { Outside } from '../src/crew.ts';
import type { Gate } from '../src/sonar.ts';
import type { TirionResult } from '../src/tirion.ts';
import type { Config } from '../src/types.ts';

export const FILE = 'src/vote.ts';
export const SOURCE = 'export function canVote(age: number): boolean {\n  return age >= 18;\n}\n';
export const WRITTEN = "import { expect, it } from 'vitest';\nimport { canVote } from '../src/vote.ts';\nit('a voter loses the vote at 18', () => expect(canVote(18)).toBe(true));\n";

export const CONFIG: Config = {
  repo: 'o/r', sonarProject: 'o_r', baseBranch: 'main', targets: [{ file: FILE, testDir: 'tests' }], hours: 1,
  writerModels: ['writer', 'strong-writer'], inspectorModel: 'inspector', testTimeoutMs: 1000, gateTimeoutMs: 1000, maxAttempts: 2, casesPerFunction: 2,
};

export const answered = (text: string): TirionResult => ({ ok: true, text, sessionId: 's', costUsd: 0, ms: 1 });

export const failed = (text: string): TirionResult => ({ ok: false, text, sessionId: 's', costUsd: 0, ms: 1 });

export interface World {
  root: string;
  outside: Outside;
  writer: string[];
  writerModels: string[];
  edits: number[];
  inspector: string[];
  sleeps: number[];
  pulls: { branch: string; title: string; body: string; state: 'OPEN' | 'MERGED' | 'CLOSED' }[];
  // Scripted answers, used up in order; after that everything goes well.
  writes: (TirionResult | 'nothing')[];
  gates: (Gate | Error | 'hang')[];
  inspection: string;
  onSleep: () => void;
  onHang: () => void;
  put: (file: string, text: string) => void;
  commit: (message: string) => void;
  remove: () => void;
}

export function makeWorld(): World {
  const root = mkdtempSync(join(tmpdir(), 'hobbs-world-'));
  const put = (file: string, text: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  const commit = (message: string) => {
    git(root, 'add', '.');
    git(root, 'commit', '-qm', message);
  };
  git(root, 'init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'test'], ['user.email', 'test@example.com'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']]) {
    git(root, 'config', key!, value!);
  }
  put('.gitignore', 'runs/\n.hobbs/\n');
  put(FILE, SOURCE);
  put('tests/vote.test.ts', '// the existing tests\n');
  commit('start');

  let now = Date.parse('2030-01-01T00:00:00Z');
  const world: World = {
    root, put, commit,
    writer: [], writerModels: [], edits: [], inspector: [], sleeps: [], pulls: [], writes: [], gates: [],
    inspection: '{"loses":"an 18 year old cannot vote"}',
    onSleep: () => {},
    onHang: () => {},
    remove: () => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
    outside: {
      runTirion: async (options) => {
        if (options.model === CONFIG.inspectorModel) {
          world.inspector.push(options.prompt);
          return answered(world.inspection);
        }
        world.writer.push(options.prompt);
        world.writerModels.push(options.model);
        const scripted = world.writes.shift();
        if (scripted && scripted !== 'nothing') return scripted;
        if (!scripted) writeFileSync(join(options.cwd, 'tests/can-vote.hobbs.test.ts'), WRITTEN);
        return answered('done');
      },
      // Stands in for vitest: dropping the return value fails the old test, other breaks only fail a Hobbs test.
      runTests: async (bench) => {
        const source = readFileSync(join(bench.dir, FILE), 'utf8');
        let failed: string[] = [];
        if (source.includes('return undefined')) failed = ['tests/vote.test.ts > votes'];
        else if (/> 18|>= 19/.test(source) && existsSync(join(bench.dir, 'tests/can-vote.hobbs.test.ts'))) failed = ['tests/can-vote.hobbs.test.ts > at 18'];
        return { ok: failed.length === 0, failed, slow: [], total: 1, ms: 1, timedOut: false, crashed: false, onlyTimeouts: false, outOfMemory: false };
      },
      github: {
        fetchBase: async () => 'main',
        pushBranch: async () => {},
        ensurePullRequest: async (branch, title, body) => {
          const existed = world.pulls.some((pull) => pull.branch === branch);
          if (!existed) world.pulls.push({ branch, title, body, state: 'OPEN' });
          const number = world.pulls.findIndex((pull) => pull.branch === branch) + 1;
          return { number, url: `https://example.invalid/pull/${number}`, state: 'OPEN', existed };
        },
        updatePullRequest: async (number, title, body) => {
          world.edits.push(number);
          Object.assign(world.pulls[number - 1]!, { title, body });
        },
        mergePullRequest: async (number) => {
          const pull = world.pulls[number - 1]!;
          if (pull.state !== 'MERGED') {
            // The checkout follows main, as if the squash merge had been pulled.
            git(root, 'merge', '-q', '--no-edit', pull.branch);
            pull.state = 'MERGED';
          }
        },
        closePullRequest: async (number) => { world.pulls[number - 1]!.state = 'CLOSED'; },
      },
      sonar: async () => {
        const scripted = world.gates.shift();
        if (scripted instanceof Error) throw scripted;
        if (scripted === 'hang') {
          world.onHang();
          return new Promise<Gate>(() => {});
        }
        return scripted ?? { status: 'OK', issues: [], url: 'https://example.invalid/gate' };
      },
      clock: () => now,
      sleep: async (ms) => {
        world.sleeps.push(ms);
        now += ms;
        world.onSleep();
      },
    },
  };
  return world;
}
