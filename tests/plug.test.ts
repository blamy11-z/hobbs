import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { countSteps } from '../src/cli.ts';

describe('countSteps', () => {
  it('tells a step cut off by a kill from one that ran again after finishing', () => {
    const counts = countSteps('start c 1 write\nstart c 1 write\ndone c 1 write\nstart c 1 gate\ndone c 1 gate\nstart c 1 gate\n');

    expect(counts.map((count) => [count.step, count.started, count.repeated])).toEqual([['c 1 write', 2, false], ['c 1 gate', 2, true]]);
  });
});

describe('hobbs plug-test', () => {
  it('survives being killed twice in one case and repeats no finished step', () => {
    const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
    const done = spawnSync(process.execPath, [cli, 'plug-test'], { encoding: 'utf8', timeout: 590_000, windowsHide: true });

    expect(done.stdout).toContain('stand-ins');
    expect(done.stdout.match(/plug pulled during/g)).toHaveLength(2);
    expect(done.stdout).toContain('finished steps that ran twice: 0');
    expect(done.status, done.stderr).toBe(0);
  }, 600_000);
});
