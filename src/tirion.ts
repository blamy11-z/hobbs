import { mkdirSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { FileSubagentSessionStore, LocalSandbox, SubagentSupervisor, createShellSubagentProfile } from '@future-agi/omega-core';
import type { ModelProvider, ModelRequest, SubagentRunResult } from '@future-agi/omega-core';
import { killTree } from './bench.ts';

export interface TirionOptions {
  cwd: string;
  prompt: string;
  model: string;
  timeoutMs: number;
  schema?: object;
  access?: 'manual' | 'workspace' | 'auto' | 'full';
  // The program and its leading arguments; tests put a stand-in script here.
  command?: string[];
  sessionsFile?: string;
  // How long past its own --timeout Tirion may take to report before it is killed.
  graceMs?: number;
  now?: () => number;
}

export interface TirionResult {
  ok: boolean;
  text: string;
  json?: unknown;
  sessionId: string;
  costUsd: number;
  ms: number;
  limit?: { resetsAt?: string };
}

export class TirionLimitError extends Error {
  resetsAt: string | undefined;
  constructor(resetsAt?: string) {
    super('Tirion reached a provider usage limit');
    this.name = 'TirionLimitError';
    this.resetsAt = resetsAt;
  }
}

// No API keys: Tirion signs in from its own stores, which these variables locate.
const PASSED = [
  'PATH', 'PATHEXT', 'SystemRoot', 'WINDIR', 'ComSpec', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA',
  'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'USERNAME', 'USER', 'LOGNAME', 'TEMP', 'TMP', 'TMPDIR', 'LANG',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME', 'XDG_RUNTIME_DIR', 'TIRION_HOME',
  'TIRION_SETTINGS_PATH', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY',
];

const SPAWN_OBSERVER = Symbol.for('omega.sandbox.spawn-observer');

function childEnv(): Record<string, string> {
  const env: Record<string, string> = { TIRION_BUILD_PROVIDER_PROFILE: process.env.TIRION_BUILD_PROVIDER_PROFILE ?? 'claude_code' };
  for (const key of PASSED) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

// Omega's sandbox signals only the direct child on Windows, which would leave Tirion's own children running.
function sandboxFor(cwd: string, timeoutMs: number): LocalSandbox {
  const sandbox = new LocalSandbox({
    mode: 'local', root: cwd, env: childEnv(), tempDirectory: 'shared', maxOutputBytes: 16 * 1024 * 1024,
  });
  const run = sandbox.run.bind(sandbox);
  sandbox.run = async (command) => {
    let pid: number | undefined;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (pid !== undefined) killTree(pid);
    }, timeoutMs);
    const observed = { ...command, [SPAWN_OBSERVER]: (spawned: { pid: number }) => { pid = spawned.pid; } };
    try {
      const result = await run(observed);
      return timedOut ? { ...result, timedOut: true } : result;
    } finally {
      clearTimeout(timer);
    }
  };
  return sandbox;
}

function commandLine(options: TirionOptions): string[] {
  const [program = 'tirion', ...leading] = options.command ?? [process.env.HOBBS_TIRION ?? 'tirion'];
  const script = ['.js', '.mjs', '.ts'].includes(extname(program));
  const args = [
    ...leading,
    '--build-base-model', options.model,
    '--format', 'result-json',
    '--timeout', String(Math.ceil(options.timeoutMs / 1000)),
    '--no-memory-auto-save',
    ...(options.access ? ['--access', options.access] : []),
    ...(options.schema ? ['--output-schema', JSON.stringify(options.schema)] : []),
    '--prompt', '-',
  ];
  return script ? [process.execPath, program, ...args] : [program, ...args];
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function parseReport(stdout: string): Json | undefined {
  const lines = stdout.trim().split('\n').reverse();
  return asObject(parseJson(stdout.trim())) ?? lines.map((line) => asObject(parseJson(line))).find(Boolean);
}

function costOf(report: Json | undefined): number {
  const usage = asObject(report?.usage);
  const scope = asObject(usage?.session) ?? asObject(usage?.turn) ?? usage;
  const cost = asObject(scope?.cost);
  const candidates = [scope?.cost_usd, scope?.estimated_cost_usd, scope?.total_cost_usd, cost?.total_usd, cost?.usd, scope?.cost];
  return candidates.find((value): value is number => typeof value === 'number') ?? 0;
}

const UNIT_MS: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };

function resetTime(text: string, now: number): string | undefined {
  const stamp = /resets_?at\W+(\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:?\d\d)|\d{10})/i.exec(text)?.[1]
    ?? /limit reached\|(\d{10})/i.exec(text)?.[1];
  if (stamp) return new Date(/^\d+$/.test(stamp) ? Number(stamp) * 1000 : stamp).toISOString();
  const wait = /resets in ((?:\d+\s*[a-z]+[\s,]*(?:and )?)+)/i.exec(text)?.[1];
  if (!wait) return undefined;
  let total = 0;
  for (const [, amount, unit] of wait.matchAll(/(\d+)\s*([dhms])[a-z]*/gi)) {
    total += Number(amount) * (UNIT_MS[(unit ?? '').toLowerCase()] ?? 0);
  }
  return total > 0 ? new Date(now + total).toISOString() : undefined;
}

function limitIn(text: string, now: number): { resetsAt?: string } | undefined {
  if (!/quota exhausted|usage limit|limit is reached|limit reached\|/i.test(text)) return undefined;
  const resetsAt = resetTime(text, now);
  return resetsAt ? { resetsAt } : {};
}

function succeeded(report: Json, run: SubagentRunResult): boolean {
  const status = asObject(report.outcome)?.status ?? 'completed';
  const kind = report.exit_classification ?? 'success';
  return run.status === 'succeeded' && status === 'completed' && kind === 'success';
}

function failureText(report: Json | undefined, run: SubagentRunResult): string {
  const error = report?.error ? JSON.stringify(report.error) : '';
  // Unparsed stdout can carry the only explanation; a parsed answer is the model's words, not the provider's.
  return [error, run.stderr, report ? '' : run.stdout, run.timedOut ? run.summary : ''].filter(Boolean).join('\n');
}

function interpret(options: TirionOptions, run: SubagentRunResult, sessionId: string): TirionResult {
  const report = parseReport(run.stdout);
  const answer = typeof report?.final_text === 'string' ? report.final_text : '';
  const json = options.schema ? report?.structured_output ?? parseJson(answer) : undefined;
  const ok = report !== undefined && succeeded(report, run) && (!options.schema || json !== undefined);
  const failure = ok ? '' : failureText(report, run);
  const limit = ok ? undefined : limitIn(failure, (options.now ?? Date.now)());
  return {
    ok,
    text: answer || failure,
    ...(json === undefined ? {} : { json }),
    sessionId: typeof report?.session_id === 'string' ? report.session_id : sessionId,
    costUsd: costOf(report),
    ms: run.durationMs,
    ...(limit ? { limit } : {}),
  };
}

export async function runTirion(options: TirionOptions): Promise<TirionResult> {
  const file = options.sessionsFile ?? join(process.cwd(), '.hobbs', 'tirion-sessions.json');
  mkdirSync(dirname(file), { recursive: true });
  const supervisor = new SubagentSupervisor({ store: new FileSubagentSessionStore(file) });
  const [command = 'tirion', ...args] = commandLine(options);
  const limitMs = options.timeoutMs + (options.graceMs ?? 30_000);
  const sandbox = sandboxFor(options.cwd, limitMs);
  try {
    const session = await supervisor.start({
      task: options.prompt,
      profile: createShellSubagentProfile({ id: 'tirion', name: 'Tirion', command, args }),
      sandbox,
      cwd: options.cwd,
      // The sandbox's own limit must come after ours, or it would stop only the top process first.
      timeoutMs: limitMs + 10_000,
    });
    const finished = await supervisor.wait(session.id);
    if (!finished.result) {
      const text = finished.message ?? finished.error ?? 'Tirion did not run';
      return { ok: false, text, sessionId: session.id, costUsd: 0, ms: 0 };
    }
    return interpret(options, finished.result, session.id);
  } finally {
    supervisor.dispose();
    await sandbox.dispose();
  }
}

function textOf(content: ModelRequest['messages'][number]['content']): string {
  if (typeof content === 'string') return content;
  return (content as { type: string; text?: string }[]).map((part) => part.text ?? '').join('');
}

export interface TirionModelOptions {
  cwd?: string;
  timeoutMs?: number;
  run?: (options: TirionOptions) => Promise<TirionResult>;
}

export function tirionModel(id: string, options: TirionModelOptions = {}): ModelProvider {
  const run = options.run ?? runTirion;
  return {
    id,
    supports: ['text'],
    async generate(request) {
      const prompt = request.messages.map((message) => `[${message.role}]\n${textOf(message.content)}`).join('\n\n');
      const result = await run({
        cwd: options.cwd ?? process.cwd(), prompt, model: id, timeoutMs: options.timeoutMs ?? 600_000,
      });
      if (result.limit) throw new TirionLimitError(result.limit.resetsAt);
      if (!result.ok) throw new Error(`Tirion failed: ${result.text.slice(0, 500)}`);
      return { content: result.text, usage: { costUsd: result.costUsd } };
    },
  };
}
