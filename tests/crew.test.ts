import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { git, type TestRun } from '../src/bench.ts';
import { listBreaks } from '../src/breaks.ts';
import { functionSource, pullRequestTitle, runCase, testFileFor, tryBreak, type Crew } from '../src/crew.ts';
import { hideKeys, openLog } from '../src/log.ts';
import type { TirionOptions, TirionResult } from '../src/tirion.ts';
import type { Case } from '../src/types.ts';
import { CONFIG, FILE, SOURCE, WRITTEN, failed, makeWorld, type World } from './world.ts';

let world: World;
let crew: Crew;
let c: Case;

beforeEach(() => {
  world = makeWorld();
  const runDir = join(world.root, 'runs', 'one');
  const { outside } = world;
  crew = {
    root: world.root, runDir, config: CONFIG, outside, print: () => {},
    log: openLog(runDir, () => new Date(outside.clock())),
    deadline: () => Date.parse('2030-01-01T05:00:00Z'),
  };
  const breaks = listBreaks(FILE, SOURCE).filter((b) => b.op !== 'return');
  c = { id: '3f2a', file: FILE, fn: 'canVote', testDir: 'tests', breaks };
}, 180_000);

afterEach(() => world.remove(), 180_000);

const kinds = () => crew.log.events.map((event) => event.kind);

describe('runCase', () => {
  it('writes, proves, opens a pull request and merges it, committing as the crew in UTC', async () => {
    expect(await runCase(crew, c)).toBe('merged');

    expect(kinds()).toEqual(['break.tested', 'break.tested', 'case.judged', 'case.written', 'case.proved', 'case.pr', 'case.gate', 'case.merged']);
    const [prompt] = world.writer;
    expect(prompt).toContain('line 2: ">=" becomes ">"');
    expect(prompt).toContain('2|   return age >= 18;');
    expect(prompt).toContain('tests/vote.test.ts');
    expect(prompt).toContain('The only file you may create or edit is tests/can-vote.hobbs.test.ts');
    expect(prompt).toContain('node node_modules/vitest/vitest.mjs run --dir tests tests/can-vote.hobbs.test.ts');
    expect(world.pulls[0]).toMatchObject({ branch: 'hobbs/3f2a', title: 'Notice when an 18 year old cannot vote' });
    expect(world.pulls[0]?.body).toContain('| 2 | `>=` | `>` | yes |');
    expect(world.pulls[0]?.body).toContain('SonarQube decides');
    const author = git(world.root, 'log', '-1', '--format=%an <%ae> %ad %cd', '--date=iso', 'hobbs/3f2a');
    expect(author).toContain('hobbs-crew <hobbs-crew@users.noreply.github.com>');
    expect(author.match(/\+0000/g)).toHaveLength(2);
  }, 60_000);

  it('sends a red gate back to the Writer with the finding, without asking the Inspector again', async () => {
    world.gates.push({ status: 'ERROR', url: 'u', issues: [{ rule: 'ts:S1', message: 'do not repeat', file: 't', line: 1 }] });

    expect(await runCase(crew, c)).toBe('merged');

    expect(world.inspector).toHaveLength(1);
    expect(world.writer).toHaveLength(2);
    expect(world.writer[1]).toContain('ts:S1: do not repeat');
    expect(world.writer[1]).toContain('Your last attempt was rejected');
    // The second attempt found the pull request of the first and rewrote its description.
    expect(world.edits).toEqual([1]);
  }, 60_000);

  it('starts with the first writer model, then stays on the last, and logs which wrote', async () => {
    crew.config = { ...CONFIG, maxAttempts: 3 };
    world.gates.push(...[1, 2, 3].map(() => ({ status: 'ERROR' as const, url: 'u', issues: [] })));

    expect(await runCase(crew, c)).toBe('dropped');

    expect(world.writerModels).toEqual(['writer', 'strong-writer', 'strong-writer']);
    const written = crew.log.events.filter((event) => event.kind === 'case.written');
    expect(written.map((event) => event.model)).toEqual(world.writerModels);
  }, 180_000);

  it('refuses to commit in a worktree whose .git file was rewritten', async () => {
    const { runTirion } = world.outside;
    world.outside.runTirion = async (options) => {
      const result = await runTirion(options);
      if (options.model !== CONFIG.inspectorModel) {
        // Git marks the file hidden, and Windows refuses to overwrite a hidden file in place.
        rmSync(join(options.cwd, '.git'));
        writeFileSync(join(options.cwd, '.git'), 'gitdir: fake\n');
      }
      return result;
    };
    const head = git(world.root, 'rev-parse', 'HEAD');

    expect(await runCase(crew, c)).toBe('dropped');

    expect(crew.log.events.at(-1)).toMatchObject({ kind: 'case.dropped', reason: 'the Writer changed .git' });
    expect(git(world.root, 'for-each-ref', 'refs/heads/hobbs')).toBe('');
    expect(git(world.root, 'rev-parse', 'HEAD')).toBe(head);
    expect(world.pulls).toEqual([]);
  }, 60_000);

  it('gives up after the last attempt and says why', async () => {
    world.writes.push('nothing', 'nothing');

    expect(await runCase(crew, c)).toBe('dropped');

    expect(crew.log.events.at(-1)).toMatchObject({ kind: 'case.dropped', reason: 'no test was added' });
    expect(world.pulls).toEqual([]);
  }, 60_000);

  it('waits for the reset of a usage limit and repeats the step', async () => {
    world.writes.push({ ok: false, text: '', sessionId: 's', costUsd: 0, ms: 1, limit: { resetsAt: '2030-01-01T00:40:00.000Z' } });

    expect(await runCase(crew, c)).toBe('merged');

    expect(world.sleeps).toEqual([40 * 60_000]);
    expect(crew.log.events.find((event) => event.kind === 'wait')).toMatchObject({ reason: 'model limit' });
    expect(world.inspector).toHaveLength(1);
  }, 60_000);

  it('waits 15 minutes when the reset time is unknown', async () => {
    world.writes.push({ ok: false, text: '', sessionId: 's', costUsd: 0, ms: 1, limit: {} });

    expect(await runCase(crew, c)).toBe('merged');

    expect(world.sleeps).toEqual([15 * 60_000]);
  }, 60_000);

  // The stand-in does its usual work and then says that it did not finish.
  const reportFailure = () => {
    const { runTirion } = world.outside;
    world.outside.runTirion = async (options) => {
      const result = await runTirion(options);
      return options.model === CONFIG.inspectorModel ? result : { ...result, ok: false, text: 'npx is blocked' };
    };
  };

  it('merges a good test file although the Writer reports failure', async () => {
    reportFailure();

    expect(await runCase(crew, c)).toBe('merged');

    const title = 'Notice when an 18 year old cannot vote';
    expect(crew.log.events.filter((event) => event.kind !== 'break.tested')).toMatchObject([
      { kind: 'case.judged', loses: 'an 18 year old cannot vote' },
      { kind: 'case.written', complete: false },
      { kind: 'case.proved', ok: true },
      { kind: 'case.pr', title },
      { kind: 'case.gate' },
      { kind: 'case.merged', title },
    ]);
    expect(world.sleeps).toEqual([]);
  }, 60_000);

  it('drops a case after three failures that wrote nothing, and runs the next case', async () => {
    world.writes.push(failed('network is down'), failed('network is down'), failed('network is down'));

    expect(await runCase(crew, c)).toBe('dropped');

    expect(world.writer).toHaveLength(3);
    expect(world.inspector).toHaveLength(1);
    expect(world.sleeps).toEqual([5 * 60_000, 5 * 60_000]);
    expect(crew.log.events.find((event) => event.kind === 'wait')).toMatchObject({ reason: 'Tirion failed', caseId: c.id });
    expect(crew.log.events.at(-1)).toMatchObject({ kind: 'case.dropped', reason: 'the Writer failed: network is down' });
    expect(await runCase(crew, { ...c, id: '9b1c' })).toBe('merged');
  }, 60_000);

  it('does not take the test of the last attempt for work of a Writer that failed', async () => {
    world.gates.push({ status: 'ERROR', url: 'u', issues: [] });
    const { runTirion } = world.outside;
    world.outside.runTirion = async (options) => {
      // Every Writer after the first fails without touching the folder.
      if (options.model === 'strong-writer') return failed('provider outage');
      return runTirion(options);
    };

    expect(await runCase(crew, c)).toBe('dropped');

    expect(world.sleeps).toEqual([5 * 60_000, 5 * 60_000]);
    expect(crew.log.events.at(-1)).toMatchObject({ reason: 'the Writer failed: provider outage' });
  }, 60_000);

  it('uses the JSON answer of an Inspector that reports failure', async () => {
    world.inspection = JSON.stringify({ breaks: c.breaks.map((b) => ({ id: b.id, real: false })) });
    const { runTirion } = world.outside;
    world.outside.runTirion = async (options) => ({ ...await runTirion(options), ok: false });

    expect(await runCase(crew, c)).toBe('dropped');

    expect(crew.log.events.at(-1)?.reason).toContain('harmless');
    expect(world.sleeps).toEqual([]);
  }, 60_000);

  it('waits and asks again when the Inspector fails with an error report', async () => {
    const { runTirion } = world.outside;
    let calls = 0;
    world.outside.runTirion = async (options) => (++calls === 1 ? failed('{"message":"overloaded"}') : runTirion(options));

    expect(await runCase(crew, c)).toBe('merged');

    expect(world.sleeps).toEqual([5 * 60_000]);
    expect(world.inspector).toHaveLength(1);
  }, 60_000);

  it('waits 5 minutes after two outside errors in a row and does not write again', async () => {
    world.gates.push(new Error('fetch failed'), new Error('fetch failed'));

    expect(await runCase(crew, c)).toBe('merged');

    expect(world.sleeps).toEqual([5 * 60_000]);
    expect(world.writer).toHaveLength(1);
  }, 60_000);

  it('ends after the inspection when every break is harmless', async () => {
    world.inspection = JSON.stringify({ breaks: c.breaks.map((b) => ({ id: b.id, real: false })) });

    expect(await runCase(crew, c)).toBe('dropped');

    expect(world.writer).toEqual([]);
    expect(crew.log.events.at(-1)?.reason).toContain('harmless');
  }, 60_000);

  it('asks no model when an earlier test already catches the breaks', async () => {
    world.put('tests/can-vote.hobbs.test.ts', WRITTEN);
    world.commit('earlier test');

    expect(await runCase(crew, c)).toBe('dropped');

    const tried = c.breaks.map((b) => ({ kind: 'break.tested', sweep: 'after', round: 'recheck:3f2a', ...b, verdict: 'caught', ms: 0 }));
    expect(crew.log.events).toMatchObject([...tried, { kind: 'case.dropped', reason: 'already caught' }]);
    expect([...world.inspector, ...world.writer]).toEqual([]);
  }, 60_000);

  it('does not write a recheck verdict a second time after a crash', async () => {
    const [first] = c.breaks;
    crew.log.append('break.tested', { sweep: 'after', round: 'recheck:3f2a', ...first, verdict: 'missed', ms: 1 });

    expect(await runCase(crew, c)).toBe('merged');

    const tried = crew.log.events.filter((event) => event.kind === 'break.tested');
    expect(tried.map((event) => event.id)).toEqual(c.breaks.map((b) => b.id));
  }, 60_000);
});

describe('tryBreak', () => {
  const green: TestRun = { ok: true, failed: [], slow: [], total: 1, ms: 1, timedOut: false, crashed: false, onlyTimeouts: false, outOfMemory: false };
  const red: TestRun = { ...green, ok: false, failed: ['tests/vote.test.ts > votes'] };
  const late: TestRun = { ...red, onlyTimeouts: true };

  // Hands out the runs in turn and notes the code each one saw.
  const tryWith = async (...runs: (TestRun | Error)[]) => {
    const seen: string[] = [];
    world.outside.runTests = async () => {
      seen.push(readFileSync(join(world.root, FILE), 'utf8'));
      const next = runs.shift();
      if (!next || next instanceof Error) throw next ?? new Error('one run too many');
      return next;
    };
    const bench = { root: world.root, name: 'b', dir: world.root, base: '' };
    const verdict = await tryBreak(crew, bench, 'tests', c.breaks[0]!).catch((error: Error) => error.message);
    expect(readFileSync(join(world.root, FILE), 'utf8')).toBe(SOURCE);
    return { verdict, seen };
  };

  it.each([
    ['missed', 'the second run is green', [late, green]],
    ['caught', 'it times out twice', [late, late]],
    ['caught', 'the second run fails otherwise', [late, red]],
  ])('says %s when %s, with the break in both runs', async (expected, _, runs) => {
    const { verdict, seen } = await tryWith(...runs);

    expect(verdict).toBe(expected);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);
    expect(seen[0]).not.toBe(SOURCE);
  });

  it('counts a run that ran out of memory as one that never ends', async () => {
    const greedy: TestRun = { ...green, ok: false, outOfMemory: true };

    expect(await tryWith(greedy)).toMatchObject({ verdict: 'timeout', seen: { length: 1 } });
  });

  it('runs a normal failure only once', async () => {
    expect(await tryWith(red)).toMatchObject({ verdict: 'caught', seen: { length: 1 } });
  });

  it('puts the code back when the second run throws', async () => {
    expect((await tryWith(late, new Error('boom'))).verdict).toBe('boom');
  });
});

describe('a timeout in the proof', () => {
  // Every failure on a break is a timeout; `again` says whether it also fails the second time.
  const timeOut = (again: boolean, how: Partial<TestRun> = { onlyTimeouts: true }) => {
    const { runTests } = world.outside;
    const proofRuns: boolean[] = [];
    world.outside.runTests = async (...args) => {
      const run = await runTests(...args);
      // Only the proof's runs on broken code name the files to run.
      if (!args[3] || run.ok) return run;
      proofRuns.push(true);
      const second = proofRuns.length % 2 === 0;
      return second && !again ? { ...run, ok: true, failed: [] } : { ...run, ...how };
    };
    return proofRuns;
  };

  it('is no proof when the second run is green', async () => {
    const proofRuns = timeOut(false);

    expect(await runCase(crew, c)).toBe('dropped');

    expect(crew.log.events.find((event) => event.kind === 'case.proved')).toMatchObject({ ok: false, catches: [] });
    expect(proofRuns.length % 2).toBe(0);
  }, 180_000);

  it('gives a run that ran out of memory the same second look', async () => {
    const proofRuns = timeOut(false, { outOfMemory: true, failed: [] });

    expect(await runCase(crew, c)).toBe('dropped');

    expect(crew.log.events.find((event) => event.kind === 'case.proved')).toMatchObject({ ok: false, catches: [] });
    expect(proofRuns.length % 2).toBe(0);
  }, 180_000);

  it('is proof when the memory runs out twice, although no failing test is named', async () => {
    const proofRuns = timeOut(true, { outOfMemory: true, failed: [] });

    expect(await runCase(crew, c)).toBe('merged');

    expect(proofRuns.length).toBeGreaterThan(0);
    expect(proofRuns.length % 2).toBe(0);
  }, 180_000);

  it('is proof when it happens twice', async () => {
    const proofRuns = timeOut(true);

    expect(await runCase(crew, c)).toBe('merged');

    expect(proofRuns.length).toBeGreaterThan(0);
    expect(proofRuns.length % 2).toBe(0);
  }, 60_000);
});

describe('spare models', () => {
  // The first spare shares the main model's provider, so the main model's limit rules it out as well.
  const relief = [
    { provider: 'claude_code', model: 'same-provider' },
    { provider: 'google', model: 'spare-a', keyVariable: 'HOBBS_TEST_KEY' },
    { provider: 'openrouter', model: 'spare-b' },
  ];
  type Scripted = (options: TirionOptions) => Promise<TirionResult> | TirionResult;
  let script: Record<string, Scripted[]>;
  let asked: TirionOptions[];
  let printed: string[];

  beforeEach(() => {
    script = {};
    asked = [];
    printed = [];
    crew.config = { ...CONFIG, relief };
    crew.print = (line) => printed.push(line);
    const { runTirion } = world.outside;
    world.outside.runTirion = async (options) => {
      asked.push(options);
      const next = script[options.model]?.shift();
      // Only a Writer is given access, whichever model does the job.
      return next ? next(options) : runTirion({ ...options, model: options.access ? 'writer' : 'inspector' });
    };
  });

  const at = (time: string) => `2030-01-01T${time}:00.000Z`;
  const limited = (time: string) => () => ({ ...failed('quota'), limit: { resetsAt: at(time) } });
  const broken = () => failed('boom');
  const models = () => asked.map((options) => options.model);
  const changes = () => crew.log.events.filter((event) => event.kind === 'model.changed')
    .map(({ from, to, reason, until }) => ({ from, to, reason, until }));
  const written = () => crew.log.events.find((event) => event.kind === 'case.written');

  it('hands the same request to a spare at once when the main model is at its limit', async () => {
    script.inspector = [limited('02:40')];

    expect(await runCase(crew, c)).toBe('merged');

    expect(models()).toEqual(['inspector', 'spare-a', 'spare-a']);
    expect(asked[1]).toMatchObject({ prompt: asked[0]!.prompt, provider: 'google', keyVariable: 'HOBBS_TEST_KEY' });
    expect(asked[0]).not.toHaveProperty('provider');
    expect(asked[0]).not.toHaveProperty('keyVariable');
    expect(changes()).toEqual([{ from: 'inspector', to: 'spare-a', reason: 'limit', until: at('02:40') }]);
    expect(printed).toContain('inspector is at its limit until 02:40 UTC, spare-a takes over');
    expect(written()).toMatchObject({ model: 'spare-a', provider: 'google' });
    expect(world.sleeps).toEqual([]);
  }, 60_000);

  it('goes on to the next spare when a spare is at its limit', async () => {
    script.inspector = [limited('02:00')];
    script['spare-a'] = [limited('03:00')];

    expect(await runCase(crew, c)).toBe('merged');

    expect(models()).toEqual(['inspector', 'spare-a', 'spare-b', 'spare-b']);
    expect(written()).toMatchObject({ model: 'spare-b', provider: 'openrouter' });
  }, 60_000);

  it('sleeps only when all are at their limit, until the first is back', async () => {
    script.inspector = [limited('02:00')];
    script['spare-a'] = [limited('00:40')];
    script['spare-b'] = [limited('01:00')];

    expect(await runCase(crew, c)).toBe('merged');

    expect(world.sleeps).toEqual([40 * 60_000]);
    expect(models()).toEqual(['inspector', 'spare-a', 'spare-b', 'spare-a', 'spare-a']);
    expect(changes().at(-1)).toEqual({ from: 'spare-b', to: 'spare-a', reason: 'limit', until: at('01:00') });
  }, 60_000);

  it('leaves a model of unknown reset time alone for 60 minutes', async () => {
    script.inspector = [() => ({ ...failed('quota'), limit: {} })];

    expect(await runCase(crew, c)).toBe('merged');

    expect(changes()[0]).toMatchObject({ until: at('01:00') });
  }, 60_000);

  it('gives the job back to the main model as soon as its time is over', async () => {
    script.inspector = [limited('00:30')];
    script['spare-a'] = [async () => {
      await world.outside.sleep(40 * 60_000);
      return { ...failed(world.inspection), ok: true };
    }];

    expect(await runCase(crew, c)).toBe('merged');

    expect(models()).toEqual(['inspector', 'spare-a', 'writer']);
    expect(changes().at(-1)).toMatchObject({ from: 'spare-a', to: 'writer', reason: 'back' });
    expect(printed).toContain('writer is back and takes over from spare-a');
    expect(written()).toMatchObject({ model: 'writer' });
    expect(written()).not.toHaveProperty('provider');
  }, 60_000);

  it('puts a failing spare aside for 30 minutes and takes the next', async () => {
    script.inspector = [limited('02:00')];
    script['spare-a'] = [broken];

    expect(await runCase(crew, c)).toBe('merged');

    expect(models()).toEqual(['inspector', 'spare-a', 'spare-b', 'spare-b']);
    expect(changes()[1]).toEqual({ from: 'spare-a', to: 'spare-b', reason: 'failed', until: at('00:30') });
    expect(world.sleeps).toEqual([]);
  }, 60_000);

  it('removes what a limited Writer left, so that the test is the work of the model named', async () => {
    crew.config = { ...crew.config, maxAttempts: 1 };
    script.writer = [(options) => {
      writeFileSync(join(options.cwd, 'tests/can-vote.hobbs.test.ts'), WRITTEN);
      return limited('02:00')();
    }];
    script['spare-a'] = [() => ({ ...failed('wrote nothing'), ok: true })];

    expect(await runCase(crew, c)).toBe('dropped');

    expect(written()).toMatchObject({ model: 'spare-a' });
    expect(crew.log.events.at(-1)).toMatchObject({ reason: 'no test was added' });
  }, 60_000);

  it('remembers after a restart which models are still off', async () => {
    script.inspector = [limited('02:00')];
    script['spare-a'] = [limited('00:40')];
    script['spare-b'] = [limited('01:00')];
    const { deadline } = crew;
    crew.deadline = () => world.outside.clock();
    expect(await runCase(crew, c)).toBe('open');
    asked = [];

    crew.log = openLog(crew.runDir, () => new Date(world.outside.clock()));
    crew.deadline = deadline;
    expect(await runCase(crew, c)).toBe('merged');

    expect(world.sleeps).toEqual([40 * 60_000]);
    expect(models()).toEqual(['spare-a', 'spare-a']);
  }, 60_000);

  it('refuses to commit a file that holds an API key', async () => {
    hideKeys(['HOBBS_TEST_KEY'], { HOBBS_TEST_KEY: 'spare-key-123456' });
    script.writer = [(options) => {
      writeFileSync(join(options.cwd, 'tests/can-vote.hobbs.test.ts'), `${WRITTEN}// spare-key-123456\n`);
      return { ...failed('done'), ok: true };
    }];

    try {
      expect(await runCase(crew, c)).toBe('dropped');
    } finally {
      hideKeys([]);
    }

    expect(crew.log.events.at(-1)).toMatchObject({ reason: 'the Writer put an API key into its files' });
    expect(git(world.root, 'for-each-ref', 'refs/heads/hobbs')).toBe('');
  }, 60_000);
});

describe('names and texts', () => {
  it('names the test file after the function', () => {
    expect(testFileFor('tests', 'Hub.create')).toBe('tests/hub-create.hobbs.test.ts');
    expect(testFileFor('tests', 'cleanPaper')).toBe('tests/clean-paper.hobbs.test.ts');
    expect(testFileFor('tests', '(module)')).toBe('tests/module.hobbs.test.ts');
  });

  it('keeps a title within 70 characters and whole words', () => {
    const title = pullRequestTitle('Notice when a person who wrapped a layer can no longer change the note they wrote on it.', 'f');
    expect(title).toBe('Notice when a person who wrapped a layer can no longer change the note');
  });

  it('cuts a long title at the last comma, "or" or "and" before the limit', () => {
    const title = pullRequestTitle('a saved paper containing a null sticker, or a null placement, no longer opens', 'f');
    expect(title).toBe('Notice when a saved paper containing a null sticker');
  });

  it('never ends a title right after an article or a conjunction', () => {
    const title = pullRequestTitle('a person who wrapped a layer can no longer change the background', 'f');
    expect(title).toBe('Notice when a person who wrapped a layer can no longer change');
  });

  it('shows the method that holds a break, not the whole class', () => {
    const source = 'class A {\n  one() { return 1; }\n  two() { return 2; }\n}\n';
    expect(functionSource(source, source.indexOf('2;'))).toBe('3|   two() { return 2; }');
  });
});
