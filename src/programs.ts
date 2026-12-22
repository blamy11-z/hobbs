import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, extname, isAbsolute, join, relative } from 'node:path';

// What a child process needs to start and find its own files. No keys or tokens.
export const SYSTEM_VARIABLES: readonly string[] = [
  'PATH', 'PATHEXT', 'SystemRoot', 'WINDIR', 'ComSpec', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA',
  'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'USERNAME', 'USER', 'LOGNAME', 'TEMP', 'TMP', 'TMPDIR', 'LANG',
];

export function pickEnv(keys: readonly string[], env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const key of keys) {
    const value = env[key];
    if (value !== undefined) picked[key] = value;
  }
  return picked;
}

const windows = process.platform === 'win32';
const found = new Map<string, string>();

// Windows spells it `Path`, and only process.env itself ignores case.
function variable(env: NodeJS.ProcessEnv, name: string): string | undefined {
  if (!windows) return env[name];
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

function searched(entry: string): boolean {
  // `\tools` counts as absolute, but on Windows it depends on the current drive.
  const absolute = windows ? /^(?:[A-Za-z]:[\\/]|[\\/]{2})/.test(entry) : isAbsolute(entry);
  return absolute && relative(entry, process.cwd()) !== '';
}

function fileNames(name: string, pathExt: string): string[] {
  if (!windows) return [name];
  const extensions = pathExt.toLowerCase().split(';').filter(Boolean);
  if (extensions.includes(extname(name).toLowerCase())) return [name];
  const ordered = [...new Set(['.exe', ...extensions])];
  return ordered.map((extension) => `${name}${extension}`);
}

function runnable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// A spawn by bare name looks in the current folder first on Windows, and that folder may be anyone's repository.
export function findProgram(name: string, env: NodeJS.ProcessEnv = process.env): string {
  if (name === '' || /[\\/:]/.test(name)) throw new Error(`Not a program name: ${name}`);
  const path = variable(env, 'PATH') ?? '';
  const pathExt = variable(env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD';
  const key = [name, path, pathExt, process.cwd()].join('\0');
  const cached = found.get(key);
  if (cached !== undefined) return cached;
  const names = fileNames(name, pathExt);
  for (const entry of path.split(delimiter)) {
    const dir = windows ? entry.replaceAll('"', '') : entry;
    if (!searched(dir)) continue;
    const program = names.map((file) => join(dir, file)).find(runnable);
    if (program !== undefined) {
      found.set(key, program);
      return program;
    }
  }
  throw new Error(`Cannot find the program "${name}" in any absolute folder of PATH`);
}
