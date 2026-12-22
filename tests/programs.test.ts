import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findProgram } from '../src/programs.ts';

const windows = process.platform === 'win32';
const file = (name: string) => (windows ? `${name}.exe` : name);
let dir = '';

const put = (folder: string, name: string) => {
  mkdirSync(join(dir, folder), { recursive: true });
  const path = join(dir, folder, name);
  writeFileSync(path, '');
  chmodSync(path, 0o755);
  return path;
};
const env = (...entries: string[]) => ({ PATH: entries.join(delimiter), PATHEXT: '.COM;.EXE;.BAT;.CMD' });
// Windows ignores case in file names, and the extension comes from PATHEXT.
const same = (a: string, b: string) => expect(relative(a, b)).toBe('');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hobbs-programs-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('findProgram', () => {
  it('returns the absolute path of the first match', () => {
    const first = put('one', file('tool'));
    put('two', file('tool'));
    const program = findProgram('tool', env(join(dir, 'none'), join(dir, 'one'), join(dir, 'two')));
    expect(isAbsolute(program)).toBe(true);
    same(program, first);
  });

  it('never looks in the current folder or a relative entry', () => {
    put('one', file('tool'));
    const relativeEntry = relative(process.cwd(), join(dir, 'one'));
    // On another drive there is no relative spelling to try.
    const entries = isAbsolute(relativeEntry) ? ['.', ''] : ['.', '', relativeEntry];
    expect(() => findProgram('tool', env(...entries))).toThrow('Cannot find the program "tool"');
    // package.json sits in the current folder, so naming that folder must not reach it.
    expect(() => findProgram('package.json', env(process.cwd()))).toThrow('Cannot find');
  });

  it('keeps the answer it found', () => {
    const tool = put('one', file('tool'));
    const path = env(join(dir, 'one'));
    const program = findProgram('tool', path);
    rmSync(tool);
    expect(findProgram('tool', path)).toBe(program);
  });

  it('refuses a path in place of a name', () => {
    expect(() => findProgram('../tool')).toThrow('Not a program name');
  });

  it.runIf(windows)('prefers .exe over .cmd and reads Path in any case', () => {
    put('one', 'tool.cmd');
    const exe = put('one', 'tool.exe');
    same(findProgram('tool', { Path: join(dir, 'one'), PATHEXT: '.CMD;.EXE' }), exe);
  });
});
