import { spawn } from 'node:child_process';
import { authorEnv } from './author.ts';
import { gitEnv, NETWORK_VARIABLES, SAFE_GIT } from './bench.ts';
import { redact } from './log.ts';
import { findProgram, pickEnv } from './programs.ts';

export interface RunResult { code: number; stdout: string; stderr: string }
export interface RunOptions { cwd: string; input?: string; env?: Record<string, string> }
export type Runner = (command: string, args: string[], options: RunOptions) => Promise<RunResult>;
export interface GitHubOptions { cwd?: string; base?: string; run?: Runner; sleep?: (ms: number) => Promise<void> }
export interface PullRequest { number: number; url: string; state: 'OPEN' | 'MERGED' | 'CLOSED'; existed?: boolean }

interface Details extends PullRequest { title: string; baseRefName: string; headRefName: string; isCrossRepository: boolean }
interface Tips { base: string; head: string }

const FIELDS = 'number,url,state,title,baseRefName,headRefName,isCrossRepository';
const PUSH_RETRIES = 3;
const POLL_MS = 2000;
const POLL_LIMIT_MS = 60_000;

export const spawnRunner: Runner = (command, args, { cwd, input, env: extra }) =>
  new Promise((resolve, reject) => {
    const isGit = command === 'git';
    // gh needs its own sign-in variables, so it keeps our environment. Nobody is there at night to answer a prompt.
    const env = isGit ? gitEnv({ ...pickEnv(NETWORK_VARIABLES), ...extra }) : { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' };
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

function call(command: string, args: string[], options: GitHubOptions, input?: string, env?: Record<string, string>): Promise<RunResult> {
  const run = options.run ?? spawnRunner;
  return run(command, args, { cwd: options.cwd ?? process.cwd(), input, env });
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

async function fetchTips(pr: Details, options: GitHubOptions): Promise<Tips> {
  const tracked = [pr.baseRefName, pr.headRefName].map((branch) => `refs/remotes/origin/${branch}`);
  const specs = [`+refs/heads/${pr.baseRefName}:${tracked[0]}`, `+refs/heads/${pr.headRefName}:${tracked[1]}`];
  await must('git', ['fetch', '--quiet', '--no-tags', 'origin', ...specs], options);
  const [base, head] = (await must('git', ['rev-parse', ...tracked], options)).trim().split('\n');
  return { base: base!, head: head! };
}

async function isAncestor(commit: string, of: string, options: GitHubOptions): Promise<boolean> {
  const args = ['merge-base', '--is-ancestor', commit, of];
  const result = await call('git', args, options);
  if (result.code > 1) throw failure('git', args, result);
  return result.code === 0;
}

// Built without a working tree, so whatever is checked out here stays as it is.
async function mergeCommit(pr: Details, { base, head }: Tips, options: GitHubOptions): Promise<string> {
  const args = ['merge-tree', '--write-tree', base, head];
  const merged = await call('git', args, options);
  if (merged.code === 1) throw new Error(`Pull request #${pr.number} conflicts with ${pr.baseRefName}`);
  if (merged.code !== 0) throw failure('git', args, merged);
  const tree = merged.stdout.split('\n')[0]!;
  const title = redact(`Merge #${pr.number}: ${pr.title}`);
  // A signature would name whoever owns the key.
  const commit = ['commit-tree', '--no-gpg-sign', tree, '-p', base, '-p', head, '-m', title];
  const env = authorEnv(`@${Math.floor(Date.now() / 1000)} +0000`);
  const result = await call('git', commit, options, undefined, env);
  if (result.code !== 0) throw failure('git', commit, result);
  return result.stdout.trim();
}

// Puts the pull request's head on the base branch, unless it is there already.
async function mergeIntoBase(pr: Details, options: GitHubOptions): Promise<void> {
  checkBranch(pr.baseRefName);
  checkBranch(pr.headRefName);
  let rejected: { base: string; error: Error } | undefined;
  for (let attempt = 0; attempt <= PUSH_RETRIES; attempt += 1) {
    const tips = await fetchTips(pr, options);
    if (await isAncestor(tips.head, tips.base, options)) return;
    // Rejected although the base stayed where it was: trying again cannot help.
    if (rejected?.base === tips.base) break;
    const commit = (await isAncestor(tips.base, tips.head, options)) ? tips.head : await mergeCommit(pr, tips, options);
    const args = ['push', 'origin', `${commit}:refs/heads/${pr.baseRefName}`];
    const result = await call('git', args, options);
    if (result.code === 0) return;
    rejected = { base: tips.base, error: failure('git', args, result) };
  }
  throw rejected!.error;
}

// GitHub notices by itself, some time after the head commit reaches the base branch.
async function seenAsMerged(number: number, options: GitHubOptions): Promise<boolean> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  for (let waited = 0; ; waited += POLL_MS) {
    // The commit is on the base branch by now, so a failed look is only one more look to take.
    const pr = await view(number, options).catch(() => undefined);
    if (pr?.state === 'MERGED') return true;
    if (waited >= POLL_LIMIT_MS) return false;
    await sleep(POLL_MS);
  }
}

// Merged with git: a merge made by GitHub is signed with the account owner's name and email address.
export async function mergePullRequest(number: number, options: GitHubOptions = {}): Promise<void> {
  const pr = await view(number, options);
  if (pr.state !== 'MERGED') {
    if (pr.state === 'CLOSED') throw new Error(`Pull request #${number} is closed`);
    // A fork's branch is not on origin, where the same name may mean something else.
    if (pr.isCrossRepository) throw new Error(`Pull request #${number} comes from a fork`);
    await mergeIntoBase(pr, options);
    // Deleting the branch any earlier would close the pull request as unmerged.
    if (!(await seenAsMerged(number, options))) return;
  }
  await deleteRemoteBranch(pr, options);
}

export async function closePullRequest(number: number, comment: string, options: GitHubOptions = {}): Promise<void> {
  if ((await view(number, options)).state !== 'OPEN') return;
  const args = ['pr', 'close', String(number), '--comment', redact(comment)];
  const result = await call('gh', args, options);
  if (result.code !== 0 && (await view(number, options)).state === 'OPEN') throw failure('gh', args, result);
}
