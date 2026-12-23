# Check Hobbs in five minutes

Hobbs breaks one line of code at a time, finds the breaks no test notices, and merges a new test only if it passes on the real code, fails on a break, and SonarQube passes the pull request.

All times are UTC, December 22, 2026. The run folder is [`runs/2026-12-22T07-10-11-319Z/`](runs/2026-12-22T07-10-11-319Z/).

**Three things to look at first**

1. [The morning report as a page](https://blamy11-z.github.io/hobbs/runs/2026-12-22T07-10-11-319Z/report.html): what the night found and what still needs a person.
2. [The merged pull requests](https://github.com/blamy11-z/hobbs/pulls?q=is%3Apr+merged%3A%3C2026-12-22T20%3A00%3A00Z): every test the crew added, with the breaks it catches.
3. The stop and the restart in the log, in section 2 below. Then do it yourself:

**One command, no account.** You need git and Node.js 22.18 or later. It takes about a minute.

```
git clone https://github.com/blamy11-z/hobbs
cd hobbs
npm ci
node src/cli.ts plug-test
```

You should see two lines with `plug pulled during`, a table of steps, and `finished steps that ran twice: 0`.
The Writer, the Inspector, GitHub and the SonarQube gate are stand-ins in this command. Git, the test runs and the kills are real.

## 1. Tirion and SonarQube (25)

- **Tirion writes every test.** `src/crew.ts`, `write` and `writerPrompt`; `src/tirion.ts`, `runTirion`. In the log, each `case.written` line has the model, the Tirion session id and the cost.
- **Tirion is also the model behind the Inspector.** `src/tirion.ts`, `tirionModel`.
- **SonarQube must pass the exact commit.** `src/sonar.ts`, `readGate` compares the analyzed commit with the pushed one. Every [pull request](https://github.com/blamy11-z/hobbs/pull/1) has a "SonarCloud Code Analysis" check. [This list](https://sonarcloud.io/api/project_pull_requests/list?project=blamy11-z_hobbs) shows the commit and the gate for each one.
- **A red gate goes back to the Writer.** `src/crew.ts`, `rejection` and `sonarRules`. All 36 gates of this run were green, so only a test shows this: `tests/crew.test.ts`, "sends a red gate back to the Writer with the finding".
- **Tirion wrote Hobbs itself.** [Every task, session and commit](docs/tirion/README.md), word for word.
- **SonarQube checks Hobbs' own code too.** The gate of `main` was red from 00:03 to 05:40, until Tirion had fixed the first seven findings. It found 10 issues so far, and Tirion fixed all 10 ([which session fixed which](docs/tirion/README.md#what-sonarqube-found-in-our-own-code)): [project](https://sonarcloud.io/summary/overall?id=blamy11-z_hobbs), [issue list](https://sonarcloud.io/api/issues/search?componentKeys=blamy11-z_hobbs).

## 2. Omega (25)

- **Each attempt at a case is one Omega workflow.** `src/crew.ts`, `workflowFor`: `inspect`, `write`, `prove`, `open_pr`, `gate`, `merge`, with conditions on the edges.
- **The Inspector is an Omega agent.** `src/crew.ts`, `agentStep` in `workflowFor`.
- **Tirion runs as an Omega subagent with a saved session.** `src/tirion.ts`, `runTirion`: `SubagentSupervisor` and `FileSubagentSessionStore`.
- **A checkpoint is saved after every step.** `src/crew.ts`, `runAttempt`: `onCheckpoint` saves, `runner.resume` continues.
- **It worked in the real run.** We killed the process at 11:24:18Z, while Tirion was writing. That time is our own note, because a killed process cannot log its end. We started it again, and `night-shift.log` says (first line shortened):

```
2026-12-22T11:24:03.590Z case.judged caseId="225e9a64" attempt=1 judgments=[...] harmless=[] loses="Notice when null input stops falling back to defaults."
2026-12-22T11:24:31.905Z shift.resumed downMs=14822 caseId="225e9a64" step="write" inFlight="case 225e9a64 at write"
2026-12-22T11:25:13.878Z case.written caseId="225e9a64" attempt=1 model="claude-haiku-5-5" complete=true sessionId="sess_a0718add89e60f61" costUsd=0.00561 ms=39780
```

There is one `case.judged` line for this case: the Inspector was not asked again. The case became [pull request 9](https://github.com/blamy11-z/hobbs/pull/9). `downMs` counts from the last heartbeat, which is written every 5 seconds.

## 3. How they work together (20)

- **Follow one case.** Search the log for `225e9a64`. The Inspector says what is missing, Tirion writes the test (11:25:13Z), code proves it (11:25:50Z), the pull request opens (11:25:57Z), SonarQube passes it (11:26:27Z), Hobbs merges it (11:26:38Z).
- **Models propose, code decides.** `src/proof.ts`, `prove`: only `*.hobbs.test.ts` files changed, no test title lost, no skipped tests, three green runs on the real code, then a red run with a break applied.
- **The proof reports what it did not get.** [Pull request 4](https://github.com/blamy11-z/hobbs/pull/4) has a table with one "no": that break is still missed. One caught break is enough to merge.

## 4. Would a real team leave this running (20)

- **It has only added tests.** `git log --author=hobbs-crew --name-only --format=` lists only `*.hobbs.test.ts` files.
- **It waits out a usage limit.** Search the log for `model limit`. `src/crew.ts`, `waitForReset`.
- **It gives up on a case, not on the night.** Three attempts, then the case is dropped with a reason. `src/crew.ts`, `advance` and `drop`.
- **The morning report** is [`report.md`](runs/2026-12-22T07-10-11-319Z/report.md) and [a page](https://blamy11-z.github.io/hobbs/runs/2026-12-22T07-10-11-319Z/report.html). It starts with what needs a person, then says what went wrong. We improved its layout the same evening and rendered it again from the same, unchanged `events.jsonl`.
- **What would stop a team today.** Hobbs merges by pushing to the base branch (`src/github.ts`, `mergeIntoBase`). We have not tried it on a protected branch that requires a human review. Model-written tests get no tokens in their environment, but they are not in a sandbox.

## The second night

[`runs/2026-12-22T20-54-54-805Z/`](runs/2026-12-22T20-54-54-805Z/), same file, 20:54Z to 06:41Z: 27 more pull requests, 434 of 441 breaks noticed. It starts at 371 and not at 368: the laptop was busy with other work, and three tests that timed out counted as a catch. Since then Hobbs runs the tests again before it believes a timeout. The work was done at 02:38Z. At 03:17Z, while it only watched for new commits, an outside guard stopped the process because the laptop was out of memory, and the next start closed the shift.

## What went wrong in the first run

- **07:10Z, first start.** 441 breaks, the shipped tests noticed 263. At 07:17Z the model's usage limit ran out. Hobbs slept until 10:40Z and went on by itself.
- **11:06Z to 11:08Z, a loop.** Hobbs opened the same break, already caught by a new test, 19 times. We stopped it, had Tirion fix the code (commit `9191546`) and started it again at 11:23Z with a new end time.
- **A slow test was merged.** The 30,000 tear numbers test from pull request 4 took almost as long as the test runner allows and sometimes timed out on correct code. The proof then refused 12 attempts at other cases, and three cases were given up for it. Since that night Hobbs refuses tests that are too slow (`src/proof.ts`), and this one was made fast.
- **The unattended window starts at 11:24:31Z**, after the kill, and ends with the shift at 19:56:07Z. Nothing before it counts as unattended. 28 of the 36 pull requests were merged in it. For 5 hours and 59 minutes of it Hobbs slept, waiting for the model's usage limit. Four commits by `hobbs-dev` carry times inside the window (12:25Z to 12:45Z): they were made in a separate copy and pushed after the shift, at 20:37Z.
- **11:33Z and 17:24Z, the usage limit again.** Hobbs slept until 15:40Z and went on by itself. The second time the shift was due to end before the limit did, so it slept until 19:16Z, tried all 441 breaks once more and wrote the report.
