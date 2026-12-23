import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { hideKeys } from './log.ts';
import type { Config, Relief, Target } from './types.ts';

const TEXTS = ['repo', 'sonarProject', 'baseBranch', 'inspectorModel'] as const;
const COUNTS = ['testTimeoutMs', 'gateTimeoutMs', 'maxAttempts', 'casesPerFunction'] as const;

const VARIABLE_NAME = /^[A-Za-z_]\w*$/;

type Fields = Record<string, unknown>;

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const isPositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

// The scratch worktrees are the only place Hobbs may touch, so no path may lead out of them.
function isInside(path: unknown): path is string {
  return typeof path === 'string' && path !== '' && !isAbsolute(path) && !path.includes('\\') && !path.split('/').includes('..');
}

function isTarget(value: unknown): value is Target {
  const target = (value ?? {}) as Fields;
  return isInside(target.file) && isInside(target.testDir);
}

function isRelief(value: unknown): value is Relief {
  const spare = (value ?? {}) as Fields;
  const { keyVariable } = spare;
  const named = keyVariable === undefined || (isText(keyVariable) && VARIABLE_NAME.test(keyVariable));
  return isText(spare.provider) && isText(spare.model) && named;
}

// The message never repeats what was written there: someone may have pasted the key itself.
function reliefProblems(relief: unknown): string[] {
  if (relief === undefined || (Array.isArray(relief) && relief.every(isRelief))) return [];
  return ['relief must list { provider, model, keyVariable? } as texts, with keyVariable the name of an environment variable'];
}

function problems(data: Fields): string[] {
  const found: string[] = [];
  for (const key of TEXTS) if (!isText(data[key])) found.push(`${key} must be a text`);
  const { writerModels } = data;
  if (!Array.isArray(writerModels) || writerModels.length === 0 || !writerModels.every(isText)) {
    found.push('writerModels must list at least one model name');
  }
  for (const key of COUNTS) if (!isPositive(data[key]) || !Number.isInteger(data[key])) found.push(`${key} must be a whole number above 0`);
  if (!isPositive(data.hours)) found.push('hours must be a number above 0');
  const { targets } = data;
  if (!Array.isArray(targets) || targets.length === 0 || !targets.every(isTarget)) {
    found.push('targets must list { file, testDir } with forward-slash paths inside the repository');
  }
  return [...found, ...reliefProblems(data.relief)];
}

export function parseConfig(value: unknown): Config {
  const data = (value !== null && typeof value === 'object' ? value : {}) as Fields;
  const found = problems(data);
  if (found.length > 0) throw new Error(`hobbs.config.json: ${found.join('; ')}`);
  return data as unknown as Config;
}

export function loadConfig(root: string, overrides: Partial<Config> = {}): Config {
  const data = JSON.parse(readFileSync(join(root, 'hobbs.config.json'), 'utf8')) as Fields;
  const config = parseConfig({ ...data, ...overrides });
  // Here, once at the start, so that nothing is written before redact() knows the keys.
  hideKeys((config.relief ?? []).flatMap((spare) => spare.keyVariable ?? []));
  return config;
}
