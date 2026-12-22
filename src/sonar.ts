const API = 'https://sonarcloud.io/api';

export interface Issue { rule: string; message: string; file: string; line: number }
export interface Gate { status: 'OK' | 'ERROR' | 'TIMEOUT'; issues: Issue[]; url: string }
export interface GateOptions {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  token?: string;
  intervalMs?: number;
}

interface PullRequestList {
  pullRequests: { key: string; commit?: { sha?: string }; status?: { qualityGateStatus?: string } }[];
}
interface ProjectStatus {
  projectStatus: {
    status: string;
    conditions?: { status: string; metricKey: string; comparator?: string; errorThreshold?: string; actualValue?: string }[];
  };
}
interface IssueSearch {
  issues: { rule: string; message: string; component: string; line?: number }[];
}

type Get = <T>(path: string, query: Record<string, string>) => Promise<T>;

class Refused extends Error {}

function client(options: GateOptions): Get {
  const fetcher = options.fetch ?? fetch;
  const token = options.token ?? process.env.SONAR_TOKEN;
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  return async <T>(path: string, query: Record<string, string>) => {
    const url = `${API}${path}?${new URLSearchParams(query)}`;
    const response = await fetcher(url, { headers, signal: AbortSignal.timeout(30_000) });
    const message = `SonarQube ${path} answered ${response.status}`;
    // Waiting cannot fix a bad token or a private project.
    if (response.status === 401 || response.status === 403) throw new Refused(message);
    if (!response.ok) throw new Error(message);
    return (await response.json()) as T;
  };
}

async function findings(get: Get, project: string, pullRequest: string): Promise<Issue[]> {
  const found = await get<IssueSearch>('/issues/search', { componentKeys: project, pullRequest, resolved: 'false', ps: '500' });
  return found.issues.map((issue) => ({
    rule: issue.rule,
    message: issue.message,
    file: issue.component.startsWith(`${project}:`) ? issue.component.slice(project.length + 1) : issue.component,
    line: issue.line ?? 0,
  }));
}

// A gate can fail on a measure alone, with no issue to show the Writer.
function failedConditions(status: ProjectStatus): Issue[] {
  const failed = (status.projectStatus.conditions ?? []).filter((condition) => condition.status === 'ERROR');
  return failed.map((condition) => ({
    rule: `gate:${condition.metricKey}`,
    message: `${condition.metricKey} is ${condition.actualValue}, fails when ${condition.comparator} ${condition.errorThreshold}`,
    file: '',
    line: 0,
  }));
}

// Undefined means the analysis of this commit is not there yet.
async function readGate(get: Get, project: string, pullRequest: string, headSha: string): Promise<Omit<Gate, 'url'> | undefined> {
  const list = await get<PullRequestList>('/project_pull_requests/list', { project });
  const found = list.pullRequests.find((item) => item.key === pullRequest);
  if (found?.commit?.sha !== headSha || !found.status?.qualityGateStatus) return undefined;
  const status = await get<ProjectStatus>('/qualitygates/project_status', { projectKey: project, pullRequest });
  if (status.projectStatus.status === 'NONE') return undefined;
  const issues = await findings(get, project, pullRequest);
  if (status.projectStatus.status === 'OK') return { status: 'OK', issues };
  return { status: 'ERROR', issues: [...issues, ...failedConditions(status)] };
}

export async function waitForGate(project: string, pullRequest: number, headSha: string, timeoutMs: number, options: GateOptions = {}): Promise<Gate> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const get = client(options);
  const url = `https://sonarcloud.io/summary/new_code?${new URLSearchParams({ id: project, pullRequest: String(pullRequest) })}`;
  const deadline = now() + timeoutMs;
  for (;;) {
    try {
      const gate = await readGate(get, project, String(pullRequest), headSha);
      if (gate) return { ...gate, url };
    } catch (error) {
      // Outages, rate limits and a first analysis still in progress all pass with time.
      if (error instanceof Refused) throw error;
    }
    const left = deadline - now();
    if (left <= 0) return { status: 'TIMEOUT', issues: [], url };
    await sleep(Math.min(options.intervalMs ?? 15_000, left));
  }
}
