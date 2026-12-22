import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUTHOR, authorEnv } from '../src/author.ts';
import { git } from '../src/bench.ts';
import { closePullRequest, ensurePullRequest, mergePullRequest, pushBranch, spawnRunner, updatePullRequest } from '../src/github.ts';
import type { RunResult, Runner } from '../src/github.ts';

const ok = (stdout = ''): RunResult => ({ code: 0, stdout, stderr: '' });
const fail = (stderr: string): RunResult => ({ code: 1, stdout: '', stderr });
const pr = (state: string, extra = {}) => ({ number: 7, url: 'https://github.com/o/r/pull/7', state, title: 'Catch it', baseRefName: 'main', headRefName: 'hobbs/a', isCrossRepository: false, ...extra });
const json = (value: unknown) => ok(JSON.stringify(value));

function script(...results: RunResult[]) {
  const calls: string[] = [];
  const inputs: (string | undefined)[] = [];
  const envs: (Record<string, string> | undefined)[] = [];
  const run: Runner = async (command, args, options) => {
    calls.push([command, ...args].join(' '));
    inputs.push(options.input);
    envs.push(options.env);
    const next = results.shift();
    if (!next) throw new Error(`unexpected call: ${command} ${args.join(' ')}`);
    return next;
  };
  return { run, calls, inputs, envs };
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

describe('authorEnv', () => {
  it('names the crew as author and committer', () => {
    expect(authorEnv('@1 +0000')).toEqual({
      GIT_AUTHOR_NAME: AUTHOR.name, GIT_AUTHOR_EMAIL: AUTHOR.email, GIT_AUTHOR_DATE: '@1 +0000',
      GIT_COMMITTER_NAME: AUTHOR.name, GIT_COMMITTER_EMAIL: AUTHOR.email, GIT_COMMITTER_DATE: '@1 +0000',
    });
  });
});

describe('mergePullRequest', () => {
  const fetched = [ok(), ok('base1\nhead1\n')];
  const no = fail('');
  const view = 'gh pr view 7 --json number,url,state,title,baseRefName,headRefName,isCrossRepository';
  const remove = 'git push origin --delete refs/heads/hobbs/a';

  function sleeper() {
    const slept: number[] = [];
    return { slept, sleep: async (ms: number) => { slept.push(ms); } };
  }

  it('fast-forwards the base, waits for GitHub and only then deletes the branch', async () => {
    const { run, calls } = script(json(pr('OPEN')), ...fetched, no, ok(), ok(), json(pr('OPEN')), fail('HTTP 502'), json(pr('MERGED')), ok());
    const { slept, sleep } = sleeper();
    await mergePullRequest(7, { run, sleep });
    expect(calls).toEqual([
      view,
      'git fetch --quiet --no-tags origin +refs/heads/main:refs/remotes/origin/main +refs/heads/hobbs/a:refs/remotes/origin/hobbs/a',
      'git rev-parse refs/remotes/origin/main refs/remotes/origin/hobbs/a',
      'git merge-base --is-ancestor head1 base1',
      'git merge-base --is-ancestor base1 head1',
      'git push origin head1:refs/heads/main',
      view, view, view,
      remove,
    ]);
    expect(slept).toHaveLength(2);
  });

  it('makes a merge commit as the crew when the base has its own commits', async () => {
    const { run, calls, envs } = script(json(pr('OPEN')), ...fetched, no, no, ok('tree1\n'), ok('merge1\n'), ok(), json(pr('MERGED')), ok());
    await mergePullRequest(7, { run });
    expect(calls[5]).toBe('git merge-tree --write-tree base1 head1');
    expect(calls[6]).toBe('git commit-tree --no-gpg-sign tree1 -p base1 -p head1 -m Merge #7: Catch it');
    expect(envs[6]).toEqual(authorEnv(envs[6]!.GIT_AUTHOR_DATE!));
    expect(envs[6]!.GIT_AUTHOR_DATE).toMatch(/^@\d+ \+0000$/);
    expect(calls[7]).toBe('git push origin merge1:refs/heads/main');
  });

  it('leaves the branch after 60 seconds without MERGED', async () => {
    const looks = Array.from({ length: 31 }, () => json(pr('OPEN')));
    const { run, calls } = script(json(pr('OPEN')), ...fetched, ok(), ...looks);
    const { slept, sleep } = sleeper();
    await mergePullRequest(7, { run, sleep });
    expect(slept.reduce((sum, ms) => sum + ms, 0)).toBe(60_000);
    expect(calls).not.toContain(remove);
  });

  it('tries a push again 3 times while the base keeps moving', async () => {
    const round = (base: string) => [ok(), ok(`${base}\nhead1\n`), no, ok(), fail('rejected')];
    const { run, calls } = script(json(pr('OPEN')), ...['b1', 'b2', 'b3', 'b4'].flatMap(round));
    await expect(mergePullRequest(7, { run })).rejects.toThrow('rejected');
    expect(calls.filter((line) => line.startsWith('git push'))).toHaveLength(4);
  });

  it('does not repeat a push that was rejected although the base stayed', async () => {
    const { run, calls } = script(json(pr('OPEN')), ...fetched, no, ok(), fail('protected branch'), ...fetched, no);
    await expect(mergePullRequest(7, { run })).rejects.toThrow('protected branch');
    expect(calls.filter((line) => line.startsWith('git push'))).toHaveLength(1);
  });

  it.each([
    ['a closed request', pr('CLOSED'), 'is closed'],
    ['a fork', pr('OPEN', { isCrossRepository: true }), 'comes from a fork'],
  ])('refuses %s', async (_name, found, reason) => {
    const { run, calls } = script(json(found));
    await expect(mergePullRequest(7, { run })).rejects.toThrow(reason);
    expect(calls).toHaveLength(1);
  });

  it('is quiet when already merged and the branch is already gone', async () => {
    const { run, calls } = script(json(pr('MERGED')), fail('error: remote ref does not exist'));
    await mergePullRequest(7, { run });
    expect(calls).toHaveLength(2);
  });

  it('throws and keeps the branch on a conflict', async () => {
    const { run, calls } = script(json(pr('OPEN')), ...fetched, no, no, fail(''));
    await expect(mergePullRequest(7, { run })).rejects.toThrow('conflicts with main');
    expect(calls).toHaveLength(6);
  });
});

// A bare origin and a clone set up as a person's, with gh standing in for GitHub.
function world() {
  const root = mkdtempSync(join(tmpdir(), 'hobbs-merge-'));
  const origin = join(root, 'origin.git');
  const clone = join(root, 'clone');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, clone);
  for (const [key, value] of [['user.name', 'A Person'], ['user.email', 'person@example.invalid'], ['commit.gpgsign', 'false']]) {
    git(clone, 'config', key!, value!);
  }

  const commit = (file: string, text: string): string => {
    writeFileSync(join(clone, file), text);
    git(clone, 'add', file);
    git(clone, 'commit', '-qm', `${file}: ${text}`);
    return git(clone, 'rev-parse', 'HEAD').trim();
  };
  const start = commit('start.txt', 'start');
  git(clone, 'push', '-q', 'origin', 'HEAD:refs/heads/main');

  const pulls = new Map<number, { branch: string; head: string }>();
  const open = (number: number, file: string, text: string): string => {
    const branch = `hobbs/${number}`;
    git(clone, 'checkout', '-q', '-B', branch, start);
    const head = commit(file, text);
    git(clone, 'push', '-q', 'origin', branch);
    pulls.set(number, { branch, head });
    return head;
  };

  const github = { lagging: false, beforePush: undefined as (() => void) | undefined };
  const run: Runner = async (command, args, options) => {
    if (command === 'gh') {
      const number = Number(args[2]);
      const { branch, head } = pulls.get(number)!;
      const merged = !github.lagging && git(origin, 'for-each-ref', '--contains', head, 'refs/heads/main') !== '';
      return json(pr(merged ? 'MERGED' : 'OPEN', { number, headRefName: branch }));
    }
    if (args[0] === 'push' && args.at(-1)!.endsWith(':refs/heads/main')) {
      const hook = github.beforePush;
      github.beforePush = undefined;
      hook?.();
    }
    return spawnRunner(command, args, options);
  };

  // Someone else's commit lands on main.
  const moveMain = (): void => {
    git(clone, 'fetch', '-q', 'origin');
    git(clone, 'checkout', '-q', '--detach', 'origin/main');
    commit('other.txt', 'other');
    git(clone, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  };

  const rev = (ref: string) => git(origin, 'rev-parse', ref).trim();
  const refs = () => git(origin, 'for-each-ref', '--format=%(refname) %(objectname)');
  const options = { cwd: clone, run, sleep: async () => {} };
  const remove = () => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  return { origin, open, moveMain, github, rev, refs, options, remove };
}

describe('mergePullRequest with real repositories', () => {
  it('fast-forwards, survives a moved base, reports a conflict and never merges twice', async () => {
    const { origin, open, moveMain, github, rev, refs, options, remove } = world();
    try {
      const first = open(1, 'a.txt', 'first');
      const second = open(2, 'b.txt', 'second');
      open(3, 'a.txt', 'clash');

      await mergePullRequest(1, options);
      expect(rev('main')).toBe(first);
      expect(refs()).not.toContain('refs/heads/hobbs/1');

      // The base has moved since #2 was opened, and moves once more just before the push.
      let raced = '';
      github.beforePush = () => {
        moveMain();
        raced = rev('main');
      };
      // GitHub does not notice the merge yet, as after a crash right behind the push.
      github.lagging = true;
      await mergePullRequest(2, options);
      const merge = rev('main');
      const shown = git(origin, 'log', '-1', '--date=raw', '--format=%P%n%an <%ae>%n%cn <%ce>%n%ad%n%cd%n%B', merge).trim().split('\n');
      const crew = `${AUTHOR.name} <${AUTHOR.email}>`;
      expect(shown.slice(0, 3)).toEqual([`${raced} ${second}`, crew, crew]);
      expect(shown[3]).toMatch(/ \+0000$/);
      expect(shown[4]).toMatch(/ \+0000$/);
      expect(shown[5]).toBe('Merge #2: Catch it');
      expect(git(origin, 'cat-file', 'commit', merge)).not.toContain('person');
      expect(refs()).toContain('refs/heads/hobbs/2');

      await mergePullRequest(2, options);
      expect(rev('main')).toBe(merge);

      github.lagging = false;
      await mergePullRequest(2, options);
      expect(refs()).not.toContain('refs/heads/hobbs/2');
      const after = refs();
      await mergePullRequest(2, options);
      expect(refs()).toBe(after);

      await expect(mergePullRequest(3, options)).rejects.toThrow('conflicts with main');
      expect(refs()).toBe(after);
    } finally {
      remove();
    }
  }, 120_000);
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
