import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.ts';
import { startShift } from '../src/shift.ts';
import type { Event, EventKind } from '../src/types.ts';
import { CONFIG, FILE, SOURCE, makeWorld, type World } from './world.ts';

let world: World;

beforeEach(() => { world = makeWorld(); });
afterEach(() => world.remove());

const run = (hours = 1) => startShift({ ...CONFIG, hours }, { root: world.root, outside: world.outside });
const of = (events: Event[], kind: EventKind) => events.filter((event) => event.kind === kind);

describe('startShift', () => {
  it('sweeps, runs the case, sweeps again and writes the report', async () => {
    const { runDir, events } = await run();

    expect(of(events, 'break.tested').map((event) => [event.sweep, event.verdict])).toEqual([
      ['before', 'caught'], ['before', 'missed'], ['before', 'missed'],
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
    expect(of(events, 'break.tested')).toHaveLength(6);
    expect(existsSync(join(runDir, 'checkpoints', `${String(of(events, 'case.opened')[0]?.caseId)}.json`))).toBe(true);
  }, 60_000);

  it('starts no case with less than 10 minutes left, but still sweeps again', async () => {
    const { events } = await run(0.1);

    expect(of(events, 'case.opened')).toEqual([]);
    expect(of(events, 'break.tested').filter((event) => event.sweep === 'after')).toHaveLength(3);
  }, 60_000);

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

describe('parseConfig', () => {
  it('accepts the shape in use and names what is wrong otherwise', () => {
    expect(parseConfig(CONFIG)).toEqual(CONFIG);
    for (const writerModels of [undefined, 'writer', [], [''], [1]]) {
      expect(() => parseConfig({ ...CONFIG, writerModels })).toThrow('writerModels must list');
    }
    expect(() => parseConfig({ ...CONFIG, hours: 0, targets: [{ file: '../x.ts', testDir: 'tests' }] }))
      .toThrow(/hours.*targets/);
  });
});
