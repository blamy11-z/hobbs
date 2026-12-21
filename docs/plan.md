# Hobbs: build plan

One sentence: every night Hobbs breaks one line of your code at a time, sees which breaks your tests miss,
and has Tirion write a test for each miss. A test is kept only if code proves it: it passes on the real
code, fails on the broken code, and SonarQube passes the pull request.

Hobbs never edits production code. It can only add tests.

## Words

- **break**: one small change to one line of a target file (what mutation testing calls a mutant).
- **caught / missed**: the test suite failed on the break / stayed green.
- **case**: up to 3 missed breaks in the same function, handled together. One case is one pull request.
- **shift**: one unattended run. It has a start time, an end time and one folder in `runs/`.

## The crew (Omega agents and workers)

| Role | What it does | Who decides |
|---|---|---|
| Breaker | lists every break, applies one at a time in a scratch git worktree, runs the tests | code |
| Inspector | an Omega agent. For each missed break: is it a real gap, or does the change not alter behavior? Describes the missing behavior in plain words | model, answers in JSON |
| Writer | Tirion, run by Omega's `SubagentSupervisor` in its own worktree. Writes the test | model |
| Gatekeeper | proves the test, opens the pull request, waits for the SonarQube quality gate, merges or sends the findings back to the Writer | code |
| Clerk | writes the morning report. Numbers come from the event log only | code |

Models propose. Code decides.

## Hard rules

1. TypeScript that Node 22.18+ runs directly: erasable syntax only (no enums, no parameter properties, no namespaces). Imports carry the `.ts` extension. `npx tsc --noEmit` must pass.
2. Works on Windows, macOS and Linux. Never build shell strings: `spawn(command, args[])` with `shell: false`. On Windows run npm tools through `process.execPath` and the package's JS entry (for example `node_modules/vitest/vitest.mjs`), not `.cmd` files.
3. Every external effect is idempotent, so running the same step twice is safe.
4. Nothing personal in anything written under `runs/`, in commits or in pull requests. All times are UTC ISO strings. `redact()` replaces the home directory with `~` and removes time zone names such as `(Continent/City)`.
5. Comments explain why, not what. No banner comments, no emoji. Functions stay short enough for SonarQube (cognitive complexity 15 or less), no nested ternaries, no unused code.
6. No new dependencies beyond package.json.

## Files and contracts

### `src/types.ts`
```ts
export type Verdict = 'caught' | 'missed' | 'timeout' | 'invalid';
export interface Break { id: string; file: string; line: number; column: number; start: number; end: number; fn: string; op: string; before: string; after: string }
export interface Target { file: string; testDir: string }           // paths relative to the repo root, forward slashes
export interface Config { repo: string; sonarProject: string; baseBranch: string; targets: Target[]; hours: number; writerModel: string; inspectorModel: string; testTimeoutMs: number; gateTimeoutMs: number; maxAttempts: number; casesPerFunction: number }
export interface Case { id: string; file: string; fn: string; testDir: string; breaks: Break[] }
export type Event = { t: string; kind: EventKind } & Record<string, unknown>;
export type EventKind = 'shift.started' | 'shift.resumed' | 'shift.ended' | 'break.tested' | 'case.opened' | 'case.judged' | 'case.written' | 'case.proved' | 'case.pr' | 'case.gate' | 'case.merged' | 'case.dropped' | 'wait';
```

### `src/breaks.ts`
`listBreaks(file: string, source: string): Break[]` uses the TypeScript compiler API. `applyBreak(source, b): string`.
- `id` is the first 10 hex characters of sha256 over `file|fn|op|before|after|n`, where n counts identical tuples in order. It must not depend on line numbers.
- `fn` is the enclosing function, method (`Hub.create`) or exported const arrow; `(module)` at top level.
- `line` and `column` are 1-based. `before` and `after` are the smallest changed text, trimmed to 80 characters.
- Operators: `boundary` (`<`/`<=`, `>`/`>=`), `equality` (`===`/`!==`, `==`/`!=`), `logic` (`&&`/`||`, `??` to `&&`), `math` (`+`/`-`, `*`/`/`, only when neither side is a string literal or template), `not` (drop a leading `!`), `number` (literal n to n+1), `condition` (the test of an if or a ternary to `false`), `call` (delete an expression statement that is a call), `return` (a `return expr` to `return undefined`), `array` (drop the last element of an array literal in a function).
- Skip type positions, imports, ambient declarations and string contents.

### `src/bench.ts`
Scratch git worktrees under `.hobbs/worktrees/<name>`. `openBench(root, name, ref)` creates or resets one (idempotent, survives a crash that left it dirty) and links `node_modules` (junction on Windows). `runTests(bench, testDir, timeoutMs, only?)` runs vitest with the JSON reporter and returns `{ ok, failed: string[], total, ms, timedOut, crashed }`. On timeout kill the whole process tree.

### `src/log.ts`
`openLog(runDir)` returns `{ append(kind, data), events }`. Appends one JSON line to `events.jsonl` with fsync, and one readable line to `night-shift.log`. `readEvents(runDir)` ignores a torn last line. `redact(text)`.

### `src/github.ts`
Through the `gh` CLI and git. `pushBranch`, `ensurePullRequest(branch, title, body)` (returns the existing one if open or merged), `mergePullRequest(number)` (squash, delete branch, no error if already merged), `closePullRequest(number, comment)`.

### `src/sonar.ts`
SonarQube Cloud web API on `https://sonarcloud.io/api`, no token needed for a public project; send `SONAR_TOKEN` as a bearer token if it is set.
`waitForGate(project, pullRequest, headSha, timeoutMs)` polls `/project_pull_requests/list` until that pull request's `commit.sha` is `headSha` and it has a status, then reads `/qualitygates/project_status` and `/issues/search?...&pullRequest=N&resolved=false`. Returns `{ status: 'OK' | 'ERROR' | 'TIMEOUT', issues: { rule, message, file, line }[], url }`.

### `src/tirion.ts`
`runTirion({ cwd, prompt, model, timeoutMs, schema?, access? })`, launched through Omega's `SubagentSupervisor` with a `FileSubagentSessionStore`, so every Tirion run is a saved Omega session. Command line: `tirion --build-base-model <model> --format result-json --timeout <s> --no-memory-auto-save --prompt -` with the prompt on stdin, `TIRION_BUILD_PROVIDER_PROFILE` passed through (default `claude_code`). The sandbox gets only the variables Tirion needs to find its own sign-in. Returns `{ ok, text, json?, sessionId, costUsd, ms, limit?: { resetsAt?: string } }`. Detect a provider usage limit and return it as `limit` instead of failing.
`tirionModel(id)` wraps `runTirion` as an Omega `ModelProvider`, so Omega's own agents think through Tirion too.

### `src/proof.ts`
`prove(bench, case, runTests)` returns `{ ok, reasons: string[], catches: string[] }`. All must hold:
1. The diff against base touches only `<testDir>/*.hobbs.test.ts`, and no existing test title disappeared.
2. The new code has no `.only`, `.skip`, `.todo`, no reading of source files (`node:fs`, `?raw`, `.toString()` on functions) and at least one `expect`.
3. The full test folder passes on the real code, three times in a row.
4. For every break of the case: with the break applied, at least one test in a `.hobbs.test.ts` file fails with an assertion or a thrown error. Breaks that are still missed are listed.
A case passes if it catches at least one break and rules 1 to 3 hold. Never leave a break applied, even after a crash: apply it only inside the scratch worktree.

### `src/crew.ts`
The case workflow, built with Omega's `defineWorkflow` and run by `AgentWorkflowRunner` with a file checkpoint after every step:
`inspect` (agent) → `write` → `prove` → `open_pr` → `gate` → `merge`. A failed proof or a red gate goes back to `write` with the reasons, up to `maxAttempts`, then the case is dropped with the reason. If the loop does not fit Omega's workflow steps, run one workflow per attempt. A case whose breaks are all harmless ends after `inspect`.

### `src/shift.ts`
`startShift(config)` and automatic resume: if the newest run folder has no `shift.ended`, continue it, log `shift.resumed` with how long it was down and which step was in flight.
Order: test every break of every target (`sweep: "before"`), then the cases, then test every break again (`sweep: "after"`), then keep watching the base branch for new commits until the end time. A break already in the log is never tested twice in the same sweep. A finished case is never redone.
On a usage limit: log `wait` and sleep until the reset, then carry on. Keep the computer awake while the shift runs (Windows: a child PowerShell calling `SetThreadExecutionState`; macOS: `caffeinate`; Linux: `systemd-inhibit` if present), and never fail because of it.

### `src/report.ts`
`buildReport(events)` returns plain data; `renderMarkdown(data)` and `renderHtml(data)`. Only numbers from events. Must say what went wrong: dropped cases with reasons, waits, crashes and how long each lasted, breaks still missed.

### `src/cli.ts`
`hobbs shift [--hours N]`, `hobbs sweep`, `hobbs report [run]`, `hobbs status`, `hobbs plug-test`.
`plug-test` needs no account and no key: it runs a tiny shift in a temp folder with a stand-in Writer and a stand-in gate, kills the real child process in the middle of a case, starts it again, and prints which steps ran once and which ran twice. It says clearly that the Writer and the gate are stand-ins.

## Tests
Unit tests in `tests/` with vitest. No network and no model calls in tests: inject the runner, the clock and the fetch function.
