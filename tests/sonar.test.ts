import { describe, expect, it } from 'vitest';
import { waitForGate } from '../src/sonar.ts';

const list = (sha: string, status: string | undefined = 'OK') => ({
  pullRequests: [{ key: '7', commit: { sha }, status: { qualityGateStatus: status } }],
});
const gate = (status: string, conditions: object[] = []) => ({ projectStatus: { status, conditions } });
const noIssues = { issues: [] };

// Each entry answers one request: a body, or a number for an HTTP error.
function server(...answers: (object | number)[]) {
  const urls: string[] = [];
  const headers: unknown[] = [];
  let time = 0;
  const fetcher = (async (url: string, init?: RequestInit) => {
    urls.push(url);
    headers.push(init?.headers);
    const answer = answers.shift() ?? 500;
    return typeof answer === 'number' ? new Response('', { status: answer }) : Response.json(answer);
  }) as typeof fetch;
  const options = { fetch: fetcher, now: () => time, sleep: async (ms: number) => { time += ms; }, intervalMs: 10, token: '' };
  return { urls, headers, options };
}

describe('waitForGate', () => {
  it('waits for the pushed commit, then reports a green gate', async () => {
    const { urls, options } = server(list('old'), list('abc', ''), list('abc'), gate('OK'), noIssues);
    expect(await waitForGate('o_r', 7, 'abc', 1000, options)).toEqual({
      status: 'OK', issues: [], url: 'https://sonarcloud.io/summary/new_code?id=o_r&pullRequest=7',
    });
    expect(urls[0]).toBe('https://sonarcloud.io/api/project_pull_requests/list?project=o_r');
    expect(urls[3]).toBe('https://sonarcloud.io/api/qualitygates/project_status?projectKey=o_r&pullRequest=7');
    expect(urls[4]).toContain('/issues/search?componentKeys=o_r&pullRequest=7&resolved=false');
  });

  it('returns issues and failed conditions for a red gate', async () => {
    const conditions = [
      { status: 'ERROR', metricKey: 'new_coverage', comparator: 'LT', errorThreshold: '80', actualValue: '10' },
      { status: 'OK', metricKey: 'new_bugs' },
    ];
    const issue = { rule: 'typescript:S1', message: 'm', component: 'o_r:tests/a.ts', line: 3 };
    const { options } = server(list('abc', 'ERROR'), gate('ERROR', conditions), { issues: [issue] });
    const result = await waitForGate('o_r', 7, 'abc', 1000, options);
    expect(result.status).toBe('ERROR');
    expect(result.issues).toEqual([
      { rule: 'typescript:S1', message: 'm', file: 'tests/a.ts', line: 3 },
      { rule: 'gate:new_coverage', message: 'new_coverage is 10, fails when LT 80', file: '', line: 0 },
    ]);
  });

  it('times out when the commit is never analyzed', async () => {
    const { urls, options } = server(list('old'), 404, 503);
    expect(await waitForGate('o_r', 7, 'abc', 20, options)).toMatchObject({ status: 'TIMEOUT', issues: [] });
    expect(urls).toHaveLength(3);
  });

  it('gives up at once when access is refused', async () => {
    const { options } = server(401);
    await expect(waitForGate('o_r', 7, 'abc', 1000, options)).rejects.toThrow('401');
  });

  it('sends the token as a bearer token', async () => {
    const { headers, options } = server(list('abc'), gate('OK'), noIssues);
    await waitForGate('o_r', 7, 'abc', 1000, { ...options, token: 'secret' });
    expect(headers[0]).toEqual({ Authorization: 'Bearer secret' });
  });
});
