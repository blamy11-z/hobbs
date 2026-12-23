import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileSubagentSessionStore } from '@future-agi/omega-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { git } from '../src/bench.ts';
import { hideKeys } from '../src/log.ts';
import { TirionLimitError, runTirion, tirionModel, type TirionOptions } from '../src/tirion.ts';

let dir = '';
let standIn = '';

// The prompt chooses how the stand-in behaves, so one script covers every case.
const STAND_IN = `
import { spawn } from 'node:child_process';
let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
const print = (report) => console.log(JSON.stringify(report));
const done = { session_id: 's-1', outcome: { status: 'completed' }, exit_classification: 'success' };
if (prompt.startsWith('SAYS ')) {
  print({ session_id: 's-1', outcome: { status: 'cancelled' }, exit_classification: 'cancelled' });
  process.stderr.write(prompt.slice(5));
  process.exitCode = 1;
} else if (prompt.includes('LIMIT')) {
  process.stderr.write('error: quota exhausted; resets in 2h 48m (2026-12-22 04:00)\\n');
  process.exitCode = 4;
} else if (prompt.includes('HANG')) {
  const beat = prompt.split('HANG ')[1].trim();
  spawn(process.execPath, ['-e', 'setInterval(() => require("fs").appendFileSync(' + JSON.stringify(beat) + ', "."), 50)'], { stdio: 'inherit' });
  setInterval(() => {}, 1000);
} else {
  print({ ...done, final_text: 'hello', structured_output: { real: true }, usage: { session: { estimated_usd_micros: 250000 }, turn: { estimated_usd_micros: 100000 } },
    seen: null });
  process.stderr.write(JSON.stringify({ args: process.argv.slice(2), env: process.env, prompt }));
}
`;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'hobbs-tirion-'));
  standIn = join(dir, 'stand-in.mjs');
  writeFileSync(standIn, STAND_IN);
});

afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const options = (prompt: string): TirionOptions => ({
  cwd: dir, prompt, model: 'm-1', timeoutMs: 20_000, command: [standIn], sessionsFile: join(dir, 'sessions.json'),
});

// Omega encrypts the file, so it is read back through the store.
const sessions = async () => JSON.stringify(await new FileSubagentSessionStore(join(dir, 'sessions.json')).list());

describe('runTirion', () => {
  it('sends the prompt on stdin, reads the result and saves an Omega session', async () => {
    process.env.HOBBS_TEST_SECRET = 'do-not-pass';
    const result = await runTirion({ ...options('write a test'), schema: { type: 'object' }, access: 'auto' });
    delete process.env.HOBBS_TEST_SECRET;

    expect(result).toMatchObject({ ok: true, text: 'hello', json: { real: true }, sessionId: 's-1', costUsd: 0.25 });
    expect(result.limit).toBeUndefined();
    const saved = await sessions();
    expect(saved).toContain('write a test');
    for (const flag of ['--build-base-model', '--no-memory-auto-save', '--output-schema', '--access', '--prompt']) {
      expect(saved).toContain(flag);
    }
    expect(saved).toContain('TIRION_BUILD_PROVIDER_PROFILE');
    expect(saved).not.toContain('do-not-pass');
  }, 30_000);

  it('returns a usage limit with its reset time instead of failing', async () => {
    const result = await runTirion({ ...options('LIMIT'), now: () => Date.parse('2030-01-01T00:00:00Z') });

    // 2h 48m from now, plus a minute of slack.
    expect(result).toMatchObject({ ok: false, limit: { resetsAt: '2030-01-01T02:49:00.000Z' } });
  }, 30_000);

  it.each([
    'You exceeded your current quota, please check your plan',
    'the model is rate limited, retrying',
    '{"status":"RESOURCE_EXHAUSTED"}',
    '429 Too Many Requests',
  ])('takes a cancelled run that says "%s" for a limit', async (words) => {
    expect(await runTirion(options(`SAYS ${words}`))).toMatchObject({ ok: false, limit: {} });
  }, 30_000);

  it('does not take any other cancelled run for a limit', async () => {
    expect((await runTirion(options('SAYS the network is down'))).limit).toBeUndefined();
  }, 30_000);

  // Runs once with its own session file and returns what the stand-in printed about itself.
  const seenBy = async (name: string, extra: Partial<TirionOptions>) => {
    const sessionsFile = join(dir, `${name}.json`);
    await runTirion({ ...options('env'), sessionsFile, ...extra });
    return JSON.stringify(await new FileSubagentSessionStore(sessionsFile).list());
  };

  it('gives the key and the provider to the run of a spare only', async () => {
    process.env.HOBBS_TEST_KEY = 'spare-key-123456';
    try {
      const spare = await seenBy('spare', { provider: 'google', keyVariable: 'HOBBS_TEST_KEY' });
      expect(spare).toContain('spare-key-123456');
      expect(spare).toContain('TIRION_BUILD_PROVIDER_PROFILE\\":\\"google');
      expect(await seenBy('main', {})).not.toContain('spare-key-123456');
      // git and the test runs get the system variables only.
      git(dir, 'init', '-q');
      expect(git(dir, '-c', 'alias.variables=!env', 'variables')).not.toContain('spare-key-123456');

      // Once the key is known, not even the session file keeps what the child printed of it.
      hideKeys(['HOBBS_TEST_KEY']);
      const hidden = await seenBy('hidden', { provider: 'google', keyVariable: 'HOBBS_TEST_KEY' });
      expect(hidden).toContain('[key]');
      expect(hidden).not.toContain('spare-key-123456');
    } finally {
      delete process.env.HOBBS_TEST_KEY;
      hideKeys([]);
    }
  }, 60_000);

  it('takes the cost of the turn when there is no session cost', async () => {
    const script = join(dir, 'turn-only.mjs');
    writeFileSync(script, "console.log(JSON.stringify({ final_text: 'x', usage: { turn: { estimated_usd_micros: 1500000 } } }));");
    expect(await runTirion({ ...options('cost'), command: [script] })).toMatchObject({ ok: true, costUsd: 1.5 });
  }, 30_000);

  it('kills Tirion and everything it started when it overruns', async () => {
    const beat = join(dir, 'beat.txt');
    const result = await runTirion({ ...options(`HANG ${beat}`), timeoutMs: 2000, graceMs: 500 });

    expect(result.ok).toBe(false);
    expect(existsSync(beat)).toBe(true);
    await new Promise((done) => setTimeout(done, 300));
    const size = readFileSync(beat).length;
    await new Promise((done) => setTimeout(done, 500));
    expect(readFileSync(beat).length).toBe(size);
  }, 30_000);
});

describe('tirionModel', () => {
  const request = { messages: [{ role: 'user', content: 'judge this' }] } as never;

  it('answers as an Omega model', async () => {
    const prompts: string[] = [];
    const model = tirionModel('m-1', {
      run: async (o) => {
        prompts.push(o.prompt);
        return { ok: true, text: '{"real":true}', sessionId: 's', costUsd: 0.1, ms: 1 };
      },
    });

    await expect(model.generate(request)).resolves.toEqual({ content: '{"real":true}', usage: { costUsd: 0.1 } });
    expect(prompts).toEqual(['[user]\njudge this']);
  });

  it('raises a limit so the caller can wait for the reset', async () => {
    const model = tirionModel('m-1', {
      run: async () => ({ ok: false, text: '', sessionId: 's', costUsd: 0, ms: 1, limit: { resetsAt: '2030-01-01T00:00:00.000Z' } }),
    });

    await expect(model.generate(request)).rejects.toBeInstanceOf(TirionLimitError);
  });
});
