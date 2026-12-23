import { closeSync, existsSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Event, EventKind } from './types.ts';

export interface Log {
  append(kind: EventKind, data?: Record<string, unknown>): Event;
  events: Event[];
}

// Each is tested against the whole text between one pair of brackets.
const ZONE_NAMES = [
  /^(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+\-/]+$/,
  /^(?:[A-Z][A-Za-z.'-]* )+(?:Standard Time|Daylight Time|Summer Time|Universal Time)$/,
];

// Also takes the spaces and tabs before the bracket. They are walked by hand: a regex that
// starts with them rescans a long run of blanks from each of its positions.
function removeZone(text: string, zone: RegExp): string {
  let kept = '';
  let from = 0;
  for (const match of text.matchAll(/\([^()]*\)/g)) {
    if (!zone.test(match[0].slice(1, -1))) continue;
    let end = match.index;
    while (end > from && (text[end - 1] === ' ' || text[end - 1] === '\t')) end -= 1;
    kept += text.slice(from, end);
    from = match.index + match[0].length;
  }
  return kept + text.slice(from);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactHome(text: string, home: string): string {
  const parts = home.split(/[\\/]+/).filter((part) => part !== '');
  // A home such as "/" would turn every path into "~".
  if (parts.length === 0) return text;
  // Only a network share starts with two separators; taking more would eat the slashes of a file:// address.
  let root = '';
  if (/^[\\/]{2}/.test(home)) root = '[\\\\/]{2,4}';
  else if (/^[\\/]/.test(home)) root = '[\\\\/]';
  // Any run of separators, so that JSON-escaped and forward-slash spellings match too.
  const pattern = root + parts.map(escapeRegExp).join('[\\\\/]+') + '(?![\\w-]|\\.\\w)';
  // Windows paths ignore case.
  const flags = /^[A-Za-z]:/.test(home) ? 'gi' : 'g';
  return text.replace(new RegExp(pattern, flags), '~');
}

// Anything shorter is no API key, and replacing it would damage ordinary text.
const KEY_MINIMUM = 8;
let keys: string[] = [];

// Says which environment variables hold API keys. Their values are read now and never written anywhere.
export function hideKeys(variables: readonly string[], env: NodeJS.ProcessEnv = process.env): void {
  const values = variables.map((name) => env[name] ?? '').filter((value) => value.length >= KEY_MINIMUM);
  // The longest first, so that a key that contains another leaves no rest behind.
  keys = values.sort((a, b) => b.length - a.length);
}

export function redactKeys(text: string): string {
  return keys.reduce((kept, key) => kept.replaceAll(key, '[key]'), text);
}

export function redact(text: string, home: string = homedir()): string {
  return ZONE_NAMES.reduce((kept, zone) => removeZone(kept, zone), redactHome(redactKeys(text), home));
}

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return redact(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(redactValue);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [redact(key), redactValue(item)]));
  }
  return value;
}

function parseLine(line: string): Event | undefined {
  try {
    return JSON.parse(line) as Event;
  } catch {
    return undefined;
  }
}

export function readEvents(runDir: string): Event[] {
  const path = join(runDir, 'events.jsonl');
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, 'utf8').split('\n').filter((line) => line.trim() !== '');
  const events: Event[] = [];
  for (const [index, line] of lines.entries()) {
    const event = parseLine(line);
    if (event) events.push(event);
    else if (index < lines.length - 1) throw new Error(`events.jsonl line ${index + 1} is not valid JSON`);
  }
  return events;
}

// A crash can leave half a line. Appending after it would corrupt the next event as well.
function repairTail(path: string): void {
  if (!existsSync(path)) return;
  const bytes = readFileSync(path);
  if (bytes.length === 0 || bytes.at(-1) === 0x0a) return;
  const start = bytes.lastIndexOf(0x0a) + 1;
  if (parseLine(bytes.subarray(start).toString('utf8'))) {
    writeDurably(path, '\n');
    return;
  }
  const fd = openSync(path, 'r+');
  try {
    ftruncateSync(fd, start);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function writeDurably(path: string, text: string): void {
  const fd = openSync(path, 'a');
  try {
    writeFileSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function readable(event: Event): string {
  const { t, kind, ...data } = event;
  const fields = Object.entries(data).map(([key, value]) => `${key}=${JSON.stringify(value)}`);
  return [t, kind, ...fields].join(' ');
}

export function openLog(runDir: string, now: () => Date = () => new Date()): Log {
  mkdirSync(runDir, { recursive: true });
  const eventsPath = join(runDir, 'events.jsonl');
  repairTail(eventsPath);
  const events = readEvents(runDir);
  return {
    events,
    append(kind, data = {}) {
      const clean = redactValue(data) as Record<string, unknown>;
      const t = now().toISOString();
      // The envelope wins over data that happens to use the same names.
      const line = JSON.stringify(Object.assign({ t, kind }, clean, { t, kind }));
      // Parsed back so that memory holds exactly what a restart would read.
      const event = JSON.parse(line) as Event;
      writeDurably(eventsPath, `${line}\n`);
      writeFileSync(join(runDir, 'night-shift.log'), `${readable(event)}\n`, { flag: 'a' });
      events.push(event);
      return event;
    },
  };
}
