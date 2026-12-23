import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hideKeys, openLog, readEvents, redact } from '../src/log.ts';

const clock = () => new Date('2026-01-02T03:04:05.000Z');
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hobbs-log-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('openLog', () => {
  it('writes one JSON line and one readable line per event', () => {
    const log = openLog(dir, clock);
    log.append('wait', { ms: 5 });
    log.append('shift.ended');
    expect(readEvents(dir)).toEqual(log.events);
    expect(log.events[0]).toEqual({ t: '2026-01-02T03:04:05.000Z', kind: 'wait', ms: 5 });
    expect(readFileSync(join(dir, 'night-shift.log'), 'utf8').split('\n')[0]).toBe('2026-01-02T03:04:05.000Z wait ms=5');
  });

  it('keeps its own time and kind over data with the same names', () => {
    const event = openLog(dir, clock).append('wait', { t: 'x', kind: 'y' });
    expect(event).toEqual({ t: '2026-01-02T03:04:05.000Z', kind: 'wait' });
  });

  it('redacts nested values before they reach disk', () => {
    openLog(dir, clock).append('case.dropped', { reasons: [{ at: join(homedir(), 'repo') }] });
    const text = readFileSync(join(dir, 'events.jsonl'), 'utf8');
    expect(text).toContain('~');
    expect(text).not.toContain(JSON.stringify(homedir()).slice(1, -1));
  });

  it('drops a torn last line and appends cleanly after it', () => {
    openLog(dir, clock).append('wait');
    appendFileSync(join(dir, 'events.jsonl'), '{"t":"2026');
    expect(readEvents(dir)).toHaveLength(1);
    const log = openLog(dir, clock);
    log.append('shift.ended');
    expect(readEvents(dir).map((event) => event.kind)).toEqual(['wait', 'shift.ended']);
  });

  it('keeps a whole last line that only lost its newline', () => {
    writeFileSync(join(dir, 'events.jsonl'), '{"t":"a","kind":"wait"}');
    openLog(dir, clock).append('shift.ended');
    expect(readEvents(dir)).toHaveLength(2);
  });

  it('refuses a damaged line in the middle', () => {
    writeFileSync(join(dir, 'events.jsonl'), 'nope\n{"t":"a","kind":"wait"}\n');
    expect(() => readEvents(dir)).toThrow('line 1');
  });

  it('reads no events from a missing run', () => {
    expect(readEvents(join(dir, 'none'))).toEqual([]);
  });
});

describe('API keys', () => {
  const env = { SPARE_KEY: 'sk-spare-0123456789', SHORT_KEY: 'short' };

  beforeEach(() => hideKeys(['SPARE_KEY', 'SHORT_KEY', 'UNSET_KEY'], env));
  afterEach(() => hideKeys([]));

  it('never writes a key with an event, also not from a nested value or a name', () => {
    openLog(dir, clock).append('case.dropped', { reason: env.SPARE_KEY, deep: [{ [env.SPARE_KEY]: `key=${env.SPARE_KEY}` }] });
    for (const file of ['events.jsonl', 'night-shift.log']) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text).toContain('key=[key]');
      expect(text).not.toContain(env.SPARE_KEY);
    }
  });

  it('replaces a key in printed text and leaves short values alone', () => {
    expect(redact(`${env.SPARE_KEY} and ${env.SPARE_KEY}, a short one`)).toBe('[key] and [key], a short one');
  });
});

describe('redact', () => {
  const home = 'C:\\Users\\Sample';

  it('replaces every spelling of the home directory', () => {
    expect(redact('C:\\Users\\Sample\\a c:/users/sample/b C:\\\\Users\\\\Sample', home)).toBe('~\\a ~/b ~');
    expect(redact('file:///home/sam/x in /home/sam.', '/home/sam')).toBe('file://~/x in ~.');
  });

  it('leaves a longer name alone', () => {
    expect(redact('/home/sammy /home/sam-2', '/home/sam')).toBe('/home/sammy /home/sam-2');
  });

  it('removes both kinds of zone name from one text', () => {
    expect(redact('a (Europe/Paris) b (Pacific Daylight Time)', home)).toBe('a b');
  });

  it('removes time zone names and keeps other brackets', () => {
    expect(redact('09:00 GMT+0100 (Europe/Paris) (America/Argentina/Salta)', home)).toBe('09:00 GMT+0100');
    expect(redact('09:00 (Central European Standard Time) (twice)', home)).toBe('09:00 (twice)');
    expect(redact('a \t(Europe/Paris)(Etc/GMT+1) b\n (Pacific Daylight Time)', home)).toBe('a b\n');
    expect(redact('((Europe/Paris)) (Central (Etc/UTC) Standard Time)', home)).toBe('()');
  });

  it.each([
    ['a city zone', '(Europe/Paris'],
    ['a long zone name', '(Central European Standard Time'],
  ])('stays fast on a long run of blanks before %s that never closes', (_, tail) => {
    const text = `${' '.repeat(200_000)}${tail}`;
    const started = performance.now();
    expect(redact(text, home)).toBe(text);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('stays fast on many words in a bracket that is not a zone name', () => {
    const text = `(${'A '.repeat(100_000)})`;
    const started = performance.now();
    expect(redact(text, home)).toBe(text);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
