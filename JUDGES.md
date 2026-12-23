# Check Hobbs in five minutes

Hobbs breaks one line of code at a time, finds the breaks no test notices, and merges a new test only if it passes on the real code, fails on a break, and SonarQube passes the pull request.

All times are UTC, December 22 and 23, 2026. Three nights, [side by side](runs/README.md).

**Three things to look at first**

1. [The morning report of the third night](https://blamy11-z.github.io/hobbs/runs/2026-12-23T02-29-32-337Z/report.html): 18 files, what the night found, what still needs a person, and a long list of what went wrong.
2. [The merged pull requests](https://github.com/blamy11-z/hobbs/pulls?q=is%3Apr+is%3Amerged): 136, every test the crew added, with the breaks it catches.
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
- **A red gate goes back to the Writer.** `src/crew.ts`, `rejection` and `sonarRules`. All 136 gates of the three nights were green, so for the crew only a test shows this: `tests/crew.test.ts`, "sends a red gate back to the Writer with the finding".
- **Tirion wrote Hobbs itself.** [Every task, session and commit](docs/tirion/README.md), word for word.
- **SonarQube checks Hobbs' own code too.** The gate of `main` was red from 00:03 to 05:40, until Tirion had fixed the first seven findings. It found 11 issues so far, and Tirion fixed all 11 ([which session fixed which](docs/tirion/README.md#what-sonarqube-found-in-our-own-code)): [project](https://sonarcloud.io/summary/overall?id=blamy11-z_hobbs), [issue list](https://sonarcloud.io/api/issues/search?componentKeys=blamy11-z_hobbs).

## 2. Omega (25)

- **Each attempt at a case is one Omega workflow.** `src/crew.ts`, `workflowFor`: `inspect`, `write`, `prove`, `open_pr`, `gate`, `merge`, with conditions on the edges.
- **The Inspector is an Omega agent.** `src/crew.ts`, `agentStep` in `workflowFor`.
- **Tirion runs as an Omega subagent with a saved session.** `src/tirion.ts`, `runTirion`: `SubagentSupervisor` and `FileSubagentSessionStore`.
- **A checkpoint is saved after every step.** `src/crew.ts`, `runAttempt`: `onCheckpoint` saves, `runner.resume` continues.
- **It worked in the real run.** On the first night we killed the process at 11:24:18Z, while Tirion was writing. That time is our own note, because a killed process cannot log its end. We started it again, and [its log](runs/2026-12-22T07-10-11-319Z/night-shift.log) says (first line shortened):

```
2026-12-22T11:24:03.590Z case.judged caseId="225e9a64" attempt=1 judgments=[...] harmless=[] loses="Notice when null input stops falling back to defaults."
2026-12-22T11:24:31.905Z shift.resumed downMs=14822 caseId="225e9a64" step="write" inFlight="case 225e9a64 at write"
2026-12-22T11:25:13.878Z case.written caseId="225e9a64" attempt=1 model="claude-haiku-5-5" complete=true sessionId="sess_a0718add89e60f61" costUsd=0.00561 ms=39780
```

There is one `case.judged` line for this case: the Inspector was not asked again. The case became [pull request 9](https://github.com/blamy11-z/hobbs/pull/9). `downMs` counts from the last heartbeat, which is written every 5 seconds.

## 3. How they work together (20)

- **Follow one case.** Search the same log for `225e9a64`. The Inspector says what is missing, Tirion writes the test (11:25:13Z), code proves it (11:25:50Z), the pull request opens (11:25:57Z), SonarQube passes it (11:26:27Z), Hobbs merges it (11:26:38Z).
- **Models propose, code decides.** `src/proof.ts`, `prove`: only `*.hobbs.test.ts` files changed, no test title lost, no skipped tests, three green runs on the real code, then a red run with a break applied.
- **The proof reports what it did not get.** [Pull request 4](https://github.com/blamy11-z/hobbs/pull/4) has a table with one "no": that break is still missed. One caught break is enough to merge.

## 4. Would a real team leave this running (20)

- **It has only added tests.** `git log --author=hobbs-crew --name-only --format=` lists only `*.hobbs.test.ts` files.
- **It does not sleep through a usage limit.** On the first night it did, for 9 hours and 21 minutes. Now a spare model takes over: search the third log for `model.changed`. `src/crew.ts`, `askTirion`. The spare's 11 tests all failed the proof, so none was merged. Only when every model is at its limit does it wait, `waitForReset`.
- **One bad break cannot take it down.** A test run gets 1 GB of memory, `src/bench.ts`, and a break that Hobbs died on twice is skipped, `src/crew.ts`, `testBreak`. We learned that the hard way, see below.
- **It gives up on a case, not on the night.** Three attempts, then the case is dropped with a reason. `src/crew.ts`, `advance` and `drop`.
- **The morning report** starts with what needs a person, then says what went wrong. It got better between the nights, and we rendered all three again with today's code from the same, unchanged `events.jsonl`.
- **It also works on code it was not made for.** Seven open-source libraries, [their versions and licenses](sample/README.md).
- **What would stop a team today.** Hobbs merges by pushing to the base branch (`src/github.ts`, `mergeIntoBase`). We have not tried it on a protected branch that requires a human review. Model-written tests get no tokens in their environment, but they are not in a sandbox.

## What went wrong

[All of it, night by night](runs/README.md). The four that changed the code:

- **A loop, first night, 11:06Z.** The same break, already caught by a new test, was opened 19 times. We stopped it, had Tirion fix the code (commit `9191546`) and started it again at 11:23Z.
- **A slow test was merged, first night.** It sometimes timed out on correct code. The proof then refused 12 attempts at other cases, and three cases were given up for it. Now Hobbs refuses tests that are too slow, `src/proof.ts`.
- **A busy laptop looked like a catch, second night.** It starts at 371 and not at 368, because three tests timed out while the laptop did other work. Now Hobbs runs the tests again before it believes a timeout, `src/crew.ts`, `tryBreak`.
- **One break ate all the memory, third night, 03:07Z.** The shift was stopped and started 20 times on the same break. Tirion fixed it (commit `14cd511`), and at 04:04Z the same shift went on.

**What counts as unattended.** First night: 11:24:31Z to 19:56:07Z, 28 pull requests, 5 hours and 59 minutes of it asleep. Four commits by `hobbs-dev` carry times inside that window (12:25Z to 12:45Z): they were made in a separate copy and pushed after the shift, at 20:37Z. Third night: 04:04:25Z to 12:34:25Z, all 73 pull requests. The last break was tested at 10:18:50Z, and after that it only watched for new commits, so the work in that window took 6 hours and 14 minutes, 25 of them down. In that time the laptop ran out of memory twice, and a [script](scripts/keep-running.ps1), not a person, started the same command again. During the second and third night we pushed new code and documents to `main` from another copy; the running shift does not load them.
