import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { loadConfig, parseConfig } from '../src/config.ts';
import { hideKeys, redact } from '../src/log.ts';
import { nextCase, startShift, sweepCost, sweepOnce } from '../src/shift.ts';
import type { Event, EventKind } from '../src/types.ts';
import { CONFIG, FILE, SOURCE, makeWorld, type World } from './world.ts';

let world: World;

beforeEach(() => { world = makeWorld(); }, 180_000);
afterEach(() => world.remove());

const run = (hours = 1) => startShift({ ...CONFIG, hours }, { root: world.root, outside: world.outside });
const of = (events: Event[], kind: EventKind) => events.filter((event) => event.kind === kind);

describe('startShift', () => {
  it('sweeps, runs the case, sweeps again and writes the report', async () => {
    const { runDir, events } = await run();

    expect(of(events, 'break.tested').map((event) => [event.sweep, event.verdict])).toEqual([
      ['before', 'caught'], ['before', 'missed'], ['before', 'missed'],
      // The case tests its two breaks again before any model is asked.
      ['after', 'missed'], ['after', 'missed'],
      ['after', 'caught'], ['after', 'caught'], ['after', 'caught'],
    ]);
    expect(of(events, 'case.merged')).toHaveLength(1);
    expect(events.at(-1)?.kind).toBe('shift.ended');
    expect(readFileSync(join(runDir, 'report.md'), 'utf8')).toContain('Your tests noticed 1. Now they notice 3.');
    expect(existsSync(join(runDir, 'report.html'))).toBe(true);
  }, 60_000);

  it('carries on at the step it was killed in, without redoing finished ones', async () => {
    world.gates.push('hang');
    const reached = new Promise<void>((done) => { world.onHang = done; });
    // Never settles, which is what a killed process looks like from the log.
    void run();
    await reached;

    const { runDir, events } = await run();

    expect(of(events, 'shift.resumed')[0]?.inFlight).toMatch(/^case \w+ at gate$/);
    expect(world.writer).toHaveLength(1);
    expect(world.inspector).toHaveLength(1);
    for (const kind of ['shift.started', 'case.written', 'case.proved', 'case.pr', 'case.merged'] as const) {
      expect(of(events, kind)).toHaveLength(1);
    }
    expect(of(events, 'break.tested')).toHaveLength(8);
    expect(existsSync(join(runDir, 'checkpoints', `${String(of(events, 'case.opened')[0]?.caseId)}.json`))).toBe(true);
  }, 60_000);

  it('starts no case with less than 10 minutes left, but still sweeps again', async () => {
    const { events } = await run(0.1);

    expect(of(events, 'case.opened')).toEqual([]);
    expect(of(events, 'break.tested').filter((event) => event.sweep === 'after')).toHaveLength(3);
  }, 60_000);

  it('does not open a break again that the first merged test caught on the side', async () => {
    world.put(FILE, `${SOURCE}export function isChild(age: number): boolean {\n  return age < 13;\n}\n`);
    world.commit('a second function');
    const { runTests } = world.outside;
    // The test written for canVote notices the breaks of isChild too.
    world.outside.runTests = async (bench, testDir, timeoutMs) => {
      const side = /<= 13|< 14/.test(readFileSync(join(bench.dir, FILE), 'utf8')) && existsSync(join(bench.dir, 'tests/can-vote.hobbs.test.ts'));
      return side ? { ok: false, failed: ['side'], slow: [], total: 1, ms: 1, timedOut: false, crashed: false, onlyTimeouts: false, outOfMemory: false } : runTests(bench, testDir, timeoutMs);
    };

    const { runDir, events } = await run();

    const opened = of(events, 'case.opened');
    expect(opened.map((event) => (event.case as { fn: string }).fn)).toEqual(['canVote', 'isChild']);
    expect(of(events, 'case.dropped').map((event) => event.reason)).toEqual(['already caught']);
    const again = of(events, 'break.tested').filter((event) => event.round === `recheck:${String(opened[1]?.caseId)}`);
    expect(again.map((event) => [event.sweep, event.verdict])).toEqual([['after', 'caught'], ['after', 'caught']]);
    expect(of(events, 'break.tested').filter((event) => event.round === 'after')).toHaveLength(6);
    const report = readFileSync(join(runDir, 'report.md'), 'utf8');
    expect(report).toContain('also caught 2 breaks on the side');
    expect(report).toContain('Nothing went wrong.');
  }, 120_000);

  it('moves the end of an unfinished run with --extend, and later restarts keep it', async () => {
    const hang = async (extend?: number) => {
      world.gates.push('hang');
      const reached = new Promise<void>((done) => { world.onHang = done; });
      void startShift(CONFIG, { root: world.root, outside: world.outside, extend });
      await reached;
    };
    await hang();
    await world.outside.sleep(30 * 60_000);
    await hang(3);

    const { events } = await run();

    const [extended, later] = of(events, 'shift.resumed');
    expect(extended?.endsAt).toBe('2030-01-01T03:30:00.000Z');
    expect(later?.endsAt).toBeUndefined();
    expect(events.at(-1)).toMatchObject({ kind: 'shift.ended', t: '2030-01-01T03:30:00.000Z' });
  }, 120_000);

  it('takes --extend as the length of a new shift', async () => {
    const { events } = await startShift(CONFIG, { root: world.root, outside: world.outside, extend: 0.1 });

    expect(of(events, 'shift.started')[0]).toMatchObject({ hours: 0.1, endsAt: '2030-01-01T00:06:00.000Z' });
  }, 60_000);

  it('refuses --hours together with --extend', async () => {
    await expect(main(['shift', '--hours', '1', '--extend', '1'], world.root)).rejects.toThrow('not both');
  });

  it('drops a case that fails and ends the shift all the same', async () => {
    // Tirion gets three tries before the case is given up.
    for (let i = 0; i < 3; i++) world.writes.push({ ok: false, text: 'crashed', sessionId: 's', costUsd: 0, ms: 1 });

    const { events } = await run();

    expect(of(events, 'case.dropped')[0]?.reason).toContain('the Writer failed');
    expect(events.at(-1)?.kind).toBe('shift.ended');
  }, 60_000);

  it('sweeps a target again when a new commit changes it', async () => {
    let added = false;
    world.onSleep = () => {
      if (added) return;
      added = true;
      world.put(FILE, `${SOURCE}export function isChild(age: number): boolean {\n  return age < 13;\n}\n`);
      world.commit('a new function');
    };

    const { events } = await run();

    expect(of(events, 'case.opened').map((event) => (event.case as { fn: string }).fn)).toEqual(['canVote', 'isChild']);
  }, 180_000);
});

describe('a break that takes Hobbs down', () => {
  // Never settles on the chosen run of broken code, which is what a dead process looks like from the log.
  const dieOn = (dies: (source: string) => boolean) => {
    const { runTests } = world.outside;
    const state = { deaths: 0, onDeath: () => {} };
    world.outside.runTests = async (bench, testDir, timeoutMs) => {
      // Twice only: a later round tries the break anew, and would die on it again.
      if (state.deaths >= 2 || !dies(readFileSync(join(bench.dir, FILE), 'utf8'))) return runTests(bench, testDir, timeoutMs);
      state.deaths += 1;
      state.onDeath();
      return new Promise<never>(() => {});
    };
    const untilDeath = async () => {
      const died = new Promise<void>((done) => { state.onDeath = done; });
      void run();
      await died;
    };
    return { state, untilDeath };
  };

  const skippedIn = (events: Event[]) => of(events, 'break.tested').filter((event) => event.reason !== undefined);

  it('is skipped by a sweep after the second time, and the rest is still tried', async () => {
    const { state, untilDeath } = dieOn((source) => source.includes('return undefined'));
    await untilDeath();
    await untilDeath();
    const lines: string[] = [];

    const { events } = await startShift(CONFIG, { root: world.root, outside: world.outside, print: (line) => lines.push(line) });

    const skipped = skippedIn(events).filter((event) => event.round === 'before');
    expect(skipped).toMatchObject([{ verdict: 'invalid', reason: 'took the shift down twice' }]);
    expect(lines.filter((line) => line.startsWith('skipped '))).toHaveLength(1);
    expect(of(events, 'break.tested').filter((event) => event.round === 'before')).toHaveLength(3);
    expect(events.at(-1)?.kind).toBe('shift.ended');
    expect(state.deaths).toBe(2);
  }, 120_000);

  it('is skipped by the recheck of a case after the second time', async () => {
    let armed = false;
    const { state, untilDeath } = dieOn((source) => armed && source.includes('> 18'));
    const { runTests } = world.outside;
    // Only from the case on, so that the first sweep gets through.
    world.outside.runTests = async (bench, testDir, timeoutMs) => {
      armed ||= bench.name === 'prover';
      return runTests(bench, testDir, timeoutMs);
    };
    await untilDeath();
    await untilDeath();

    const { events } = await run();

    expect(skippedIn(events)).toMatchObject([{ verdict: 'invalid', reason: 'took the shift down twice' }]);
    expect(String(skippedIn(events)[0]?.round)).toMatch(/^recheck:/);
    expect(events.at(-1)?.kind).toBe('shift.ended');
    expect(state.deaths).toBe(2);
  }, 120_000);
});

describe('sweepOnce', () => {
  // The first `red` runs fail, as they would on a busy machine.
  const sweepWithRedRuns = async (red: number) => {
    const { runTests } = world.outside;
    let runs = 0;
    world.outside.runTests = async (...args) => {
      const run = await runTests(...args);
      return ++runs <= red ? { ...run, ok: false } : run;
    };
    return sweepOnce(CONFIG, { root: world.root, outside: world.outside });
  };

  it('breaks a target whose tests are green on the third try', async () => {
    const events = await sweepWithRedRuns(2);
    expect(of(events, 'break.tested')).toHaveLength(3);
    expect(of(events, 'case.dropped')).toEqual([]);
  }, 60_000);

  it('gives up on a target only after three red runs', async () => {
    const events = await sweepWithRedRuns(3);
    expect(of(events, 'break.tested')).toEqual([]);
    expect(of(events, 'case.dropped').map((event) => event.reason)).toEqual(['the tests already fail on the base branch']);
  }, 60_000);
});

describe('sweepCost', () => {
  const tested = (round: string, ms: number): Event => ({ t: '2026-01-01T00:00:00.000Z', kind: 'break.tested', round, ms });
  const many = (count: number, round: string, ms: number) => Array.from({ length: count }, () => tested(round, ms));

  it('prices every break of the first sweep at the average of the newest 20 runs', () => {
    expect(sweepCost([...many(30, 'before', 100), ...many(20, 'recheck:x', 500)])).toBe(30 * 500);
  });

  it('never reserves less than the first sweep took', () => {
    expect(sweepCost([...many(2, 'before', 900), ...many(20, 'recheck:x', 1)])).toBe(1800);
    expect(sweepCost([])).toBe(0);
  });
});

describe('nextCase', () => {
  const t = '2026-01-01T00:00:00.000Z';
  const change = (id: string, fn: string) => ({ id, file: FILE, fn });
  const missed = (id: string, fn: string): Event => ({ t, kind: 'break.tested', sweep: 'before', round: 'before', ...change(id, fn), verdict: 'missed' });
  // What a log written before the fix holds: the drop, but no new verdict.
  const caught = (caseId: string): Event[] => [
    { t, kind: 'case.opened', caseId, case: { id: caseId, file: FILE, fn: 'a', breaks: [change('1', 'a')] } },
    { t, kind: 'case.dropped', caseId, reason: 'already caught' },
  ];
  const sweep = [missed('1', 'a'), missed('2', 'b')];
  const next = (events: Event[]) => nextCase(events, CONFIG)?.breaks.map((b) => b.id);

  it('never opens a break a third time after two cases found it caught', () => {
    expect(next([...sweep, ...caught('x')])).toEqual(['1']);
    expect(next([...sweep, ...caught('x'), ...caught('y')])).toEqual(['2']);
    expect(next([...sweep, ...['u', 'v', 'w', 'x', 'y'].flatMap(caught)])).toEqual(['2']);
  });
});

describe('parseConfig', () => {
  it('accepts the shape in use and names what is wrong otherwise', () => {
    expect(parseConfig(CONFIG)).toEqual(CONFIG);
    for (const writerModels of [undefined, 'writer', [], [''], [1]]) {
      expect(() => parseConfig({ ...CONFIG, writerModels })).toThrow('writerModels must list');
    }
    expect(() => parseConfig({ ...CONFIG, hours: 0, targets: [{ file: '../x.ts', testDir: 'tests' }] }))
      .toThrow(/hours.*targets/);
  });

  const spare = { provider: 'google', model: 'gemini-3.5-flash', keyVariable: 'HOBBS_TEST_KEY' };

  it('takes spare models and refuses ones it cannot use, without repeating what was written', () => {
    const relief = [spare, { provider: 'openrouter', model: 'm' }];
    expect(parseConfig({ ...CONFIG, relief }).relief).toEqual(relief);
    const wrong = [
      'google', [null], [{ model: 'm' }], [{ provider: 'google', model: '' }], [{ ...spare, provider: 1 }],
      [{ ...spare, keyVariable: 'sk-pasted-the-key' }], [{ ...spare, keyVariable: '' }],
    ];
    for (const bad of wrong) expect(() => parseConfig({ ...CONFIG, relief: bad })).toThrow('relief must list');
    expect(() => parseConfig({ ...CONFIG, relief: [{ ...spare, keyVariable: 'sk-pasted-the-key' }] })).not.toThrow('pasted');
  });

  it('tells redact() the keys as soon as the config is loaded', () => {
    world.put('hobbs.config.json', JSON.stringify({ ...CONFIG, relief: [spare] }));
    process.env.HOBBS_TEST_KEY = 'spare-key-123456';
    try {
      loadConfig(world.root);
      expect(redact('it is spare-key-123456')).toBe('it is [key]');
    } finally {
      delete process.env.HOBBS_TEST_KEY;
      hideKeys([]);
    }
  });
});
