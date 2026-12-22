import { spawn } from 'node:child_process';
import { gitEnv, NETWORK_VARIABLES, SAFE_GIT } from './bench.ts';
import { redact } from './log.ts';
import { findProgram, pickEnv } from './programs.ts';

export interface RunResult { code: number; stdout: string; stderr: string }
export type Runner = (command: string, args: string[], options: { cwd: string; input?: string }) => Promise<RunResult>;
export interface GitHubOptions { cwd?: string; base?: string; run?: Runner }
export interface PullRequest { number: number; url: string; state: 'OPEN' | 'MERGED' | 'CLOSED'; existed?: boolean }

interface Details extends PullRequest { headRefName: string; isCrossRepository: boolean }

const FIELDS = 'number,url,state,headRefName,isCrossRepository';

const spawnRunner: Runner = (command, args, { cwd, input }) =>
  new Promise((resolve, reject) => {
    const isGit = command === 'git';
    // gh needs its own sign-in variables, so it keeps our environment. Nobody is there at night to answer a prompt.
    const env = isGit ? gitEnv(pickEnv(NETWORK_VARIABLES)) : { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' };
    const child = spawn(findProgram(command), isGit ? [...SAFE_GIT, ...args] : args, {
      cwd, env, shell: false, timeout: 120_000, windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
    // A child that exits early closes stdin; its exit code already reports the failure.
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.end(input ?? '');
  });

function call(command: string, args: string[], options: GitHubOptions, input?: string): Promise<RunResult> {
  const run = options.run ?? spawnRunner;
  return run(command, args, { cwd: options.cwd ?? process.cwd(), input });
}

async function must(command: string, args: string[], options: GitHubOptions, input?: string): Promise<string> {
  const result = await call(command, args, options, input);
  if (result.code !== 0) throw failure(command, args, result);
  return result.stdout;
}

function failure(command: string, args: string[], result: RunResult): Error {
  const what = `${command} ${args.slice(0, 2).join(' ')}`;
  return new Error(redact(`${what} failed with code ${result.code}: ${result.stderr.trim()}`));
}

// Keeps a branch name from being read as an option or as a refspec.
function checkBranch(branch: string): void {
  if (branch === '' || /(?:^[-+])|[:\s]/.test(branch)) throw new Error(`Not a branch name: ${branch}`);
}

export async function pushBranch(branch: string, options: GitHubOptions = {}): Promise<void> {
  checkBranch(branch);
  // A new attempt may rewrite Hobbs' own branch; the lease still refuses to overwrite commits we have not seen.
  const ref = `refs/heads/${branch}`;
  await must('git', ['push', '--force-with-lease', 'origin', `${ref}:${ref}`], options);
}

async function findPullRequest(branch: string, options: GitHubOptions): Promise<PullRequest | undefined> {
  const out = await must('gh', ['pr', 'list', '--head', branch, '--state', 'all', '--json', FIELDS], options);
  const own = (JSON.parse(out) as Details[]).filter((pr) => !pr.isCrossRepository);
  const found = own.find((pr) => pr.state === 'OPEN') ?? own.find((pr) => pr.state === 'MERGED');
  return found && { number: found.number, url: found.url, state: found.state };
}

export async function ensurePullRequest(branch: string, title: string, body: string, options: GitHubOptions = {}): Promise<PullRequest> {
  checkBranch(branch);
  const existing = await findPullRequest(branch, options);
  if (existing) return { ...existing, existed: true };
  const base = options.base ? ['--base', options.base] : [];
  const args = ['pr', 'create', '--head', branch, ...base, '--title', redact(title), '--body-file', '-'];
  const result = await call('gh', args, options, redact(body));
  const url = /https:\/\/\S+\/pull\/(\d+)/.exec(result.stdout);
  if (result.code === 0 && url) return { number: Number(url[1]), url: url[0], state: 'OPEN' };
  // The request can succeed on GitHub while the answer is lost.
  const created = await findPullRequest(branch, options);
  if (created) return created;
  throw failure('gh', args, result);
}

export async function updatePullRequest(number: number, title: string, body: string, options: GitHubOptions = {}): Promise<void> {
  const args = ['pr', 'edit', String(number), '--title', redact(title), '--body-file', '-'];
  await must('gh', args, options, redact(body));
}

async function view(number: number, options: GitHubOptions): Promise<Details> {
  return JSON.parse(await must('gh', ['pr', 'view', String(number), '--json', FIELDS], options)) as Details;
}

// Done by hand because `gh pr merge --delete-branch` also touches local branches, which fails beside worktrees.
async function deleteRemoteBranch(pr: Details, options: GitHubOptions): Promise<void> {
  if (pr.isCrossRepository) return;
  checkBranch(pr.headRefName);
  const args = ['push', 'origin', '--delete', `refs/heads/${pr.headRefName}`];
  const result = await call('git', args, options);
  if (result.code !== 0 && !result.stderr.includes('remote ref does not exist')) throw failure('git', args, result);
}

export async function mergePullRequest(number: number, options: GitHubOptions = {}): Promise<void> {
  const pr = await view(number, options);
  if (pr.state !== 'MERGED') {
    const args = ['pr', 'merge', String(number), '--squash'];
    const result = await call('gh', args, options);
    if (result.code !== 0 && (await view(number, options)).state !== 'MERGED') throw failure('gh', args, result);
  }
  await deleteRemoteBranch(pr, options);
}

export async function closePullRequest(number: number, comment: string, options: GitHubOptions = {}): Promise<void> {
  if ((await view(number, options)).state !== 'OPEN') return;
  const args = ['pr', 'close', String(number), '--comment', redact(comment)];
  const result = await call('gh', args, options);
  if (result.code !== 0 && (await view(number, options)).state === 'OPEN') throw failure('gh', args, result);
}
