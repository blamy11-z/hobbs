import { describe, expect, it } from 'vitest';
import { closePullRequest, ensurePullRequest, mergePullRequest, pushBranch, updatePullRequest } from '../src/github.ts';
import type { RunResult, Runner } from '../src/github.ts';

const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '' });
const fail = (stderr: string): RunResult => ({ code: 1, stdout: '', stderr });
const pr = (state: string, extra = {}) => ({ number: 7, url: 'https://github.com/o/r/pull/7', state, headRefName: 'hobbs/a', isCrossRepository: false, ...extra });
const json = (value: unknown) => ok(JSON.stringify(value));

function script(...results: RunResult[]) {
  const calls: string[] = [];
  const inputs: (string | undefined)[] = [];
  const run: Runner = async (command, args, options) => {
    calls.push([command, ...args].join(' '));
    inputs.push(options.input);
    const next = results.shift();
    if (!next) throw new Error(`unexpected call: ${command} ${args.join(' ')}`);
    return next;
  };
  return { run, calls, inputs };
}

describe('pushBranch', () => {
  it('pushes the branch to the same name with a lease', async () => {
    const { run, calls } = script(ok());
    await pushBranch('hobbs/a', { run });
    expect(calls).toEqual(['git push --force-with-lease origin refs/heads/hobbs/a:refs/heads/hobbs/a']);
  });

  it('rejects names that would be read as options or refspecs', async () => {
    const { run, calls } = script();
    for (const name of ['', '--mirror', '+main', 'a:main']) {
      await expect(pushBranch(name, { run })).rejects.toThrow('Not a branch name');
    }
    expect(calls).toEqual([]);
  });

  it('rejects a leading sign only at the start, a colon or blank anywhere', async () => {
    const { run, calls } = script(ok());
    await pushBranch('hobbs/fix-a+b', { run });
    for (const name of ['-a', '+a', 'a b', 'a\tb', 'a\n', 'hobbs/a:b']) {
      await expect(pushBranch(name, { run })).rejects.toThrow('Not a branch name');
    }
    expect(calls).toHaveLength(1);
  });
});

describe('ensurePullRequest', () => {
  it.each(['OPEN', 'MERGED'])('returns the existing %s pull request', async (state) => {
    const { run, calls } = script(json([pr(state)]));
    expect(await ensurePullRequest('hobbs/a', 't', 'b', { run })).toMatchObject({ number: 7, state, existed: true });
    expect(calls).toHaveLength(1);
  });

  it('creates one when only a closed or a fork request exists', async () => {
    const list = json([pr('CLOSED'), pr('OPEN', { isCrossRepository: true })]);
    const { run, calls, inputs } = script(list, ok('https://github.com/o/r/pull/9\n'));
    expect(await ensurePullRequest('hobbs/a', 't', 'seen at (Europe/Paris)', { run, base: 'main' })).toEqual({
      number: 9, url: 'https://github.com/o/r/pull/9', state: 'OPEN',
    });
    expect(calls[1]).toBe('gh pr create --head hobbs/a --base main --title t --body-file -');
    expect(inputs[1]).toBe('seen at');
  });

  it('finds the request when creating reports a failure after succeeding', async () => {
    const { run } = script(json([]), fail('timeout'), json([pr('OPEN')]));
    expect(await ensurePullRequest('hobbs/a', 't', 'b', { run })).toMatchObject({ number: 7 });
  });

  it('throws when nothing was created', async () => {
    const { run } = script(json([]), fail('no commits'), json([]));
    await expect(ensurePullRequest('hobbs/a', 't', 'b', { run })).rejects.toThrow('no commits');
  });
});

describe('updatePullRequest', () => {
  it('replaces title and description, redacted', async () => {
    const { run, calls, inputs } = script(ok());
    await updatePullRequest(7, 't', 'seen at (Europe/Paris)', { run });
    expect(calls).toEqual(['gh pr edit 7 --title t --body-file -']);
    expect(inputs).toEqual(['seen at']);
  });

  it('throws when the edit fails', async () => {
    const { run } = script(fail('no rights'));
    await expect(updatePullRequest(7, 't', 'b', { run })).rejects.toThrow('no rights');
  });
});

describe('mergePullRequest', () => {
  it('squashes and deletes the remote branch', async () => {
    const { run, calls } = script(json(pr('OPEN')), ok(), ok());
    await mergePullRequest(7, { run });
    expect(calls.slice(1)).toEqual(['gh pr merge 7 --squash', 'git push origin --delete refs/heads/hobbs/a']);
  });

  it('is quiet when already merged and the branch is already gone', async () => {
    const { run, calls } = script(json(pr('MERGED')), fail('error: remote ref does not exist'));
    await mergePullRequest(7, { run });
    expect(calls).toHaveLength(2);
  });

  it('throws and keeps the branch when the merge fails', async () => {
    const { run, calls } = script(json(pr('OPEN')), fail('conflict'), json(pr('OPEN')));
    await expect(mergePullRequest(7, { run })).rejects.toThrow('conflict');
    expect(calls).toHaveLength(3);
  });
});

describe('closePullRequest', () => {
  it('closes an open request with the comment', async () => {
    const { run, calls } = script(json(pr('OPEN')), ok());
    await closePullRequest(7, 'gave up', { run });
    expect(calls[1]).toBe('gh pr close 7 --comment gave up');
  });

  it.each(['CLOSED', 'MERGED'])('does nothing when %s', async (state) => {
    const { run, calls } = script(json(pr(state)));
    await closePullRequest(7, 'gave up', { run });
    expect(calls).toHaveLength(1);
  });
});
