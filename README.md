# Hobbs

Your tests are green. Would they still be green if the code were wrong?

Hobbs finds out while you sleep. It breaks one line of your code at a time, in a scratch copy, and runs your
tests. When a break goes unnoticed, Tirion writes the test that would have noticed. The test is merged only if it
passes on the real code, fails on the broken code, and SonarQube passes the pull request. In the morning there is
a report on your desk.

Hobbs never edits your production code. It can only add tests.

## What it did in three nights

| | December 22 and 23, 2026, times in UTC |
|---|---|
| **Found** | 178 of 441 small breaks in the server of a game that its tests did not notice. And 204 of 1,249 in seven open-source libraries that are installed 559 million times a week, although [their tests are good](sample/README.md) |
| **Added** | [136 pull requests](https://github.com/blamy11-z/hobbs/pulls?q=is%3Apr+is%3Amerged) with nothing but tests, each merged after a green SonarQube gate. Of the 178, 7 are left. Of the 204, 43 are left. Now a test fails when [a 13th layer is accepted](https://github.com/blamy11-z/hobbs/pull/1), [strangers see the gift](https://github.com/blamy11-z/hobbs/pull/15) or [a `__proto__` key gets through](https://github.com/blamy11-z/hobbs/pull/96) |
| **Killed, then carried on** | On the first night the process was killed at 11:24:18, while Tirion was writing a test, and started again 15 seconds later. It repeated that one step and nothing before it. The test was merged at 11:26:38 as [pull request 9](https://github.com/blamy11-z/hobbs/pull/9) |
| **Alone** | 8 hours and 31 minutes on the first night, 8 hours and 30 minutes on the third. On the first it slept most of that time, because the model's usage limit ran out. On the third a spare model took over and it slept 5 minutes, a script started it again twice when the laptop ran out of memory, and from 10:18 on it was done and only watched for new commits |

<a href="https://blamy11-z.github.io/hobbs/runs/2026-12-23T02-29-32-337Z/report.html"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/nights-dark.svg">
<img src="docs/nights-light.svg" alt="441 pins, one for each break in the game: 263 short, 171 tall and brass, 7 dots. Under them three bars: the first night asleep for 9 h 21 min, the second for 3 h 7 min, the third for 5 min." width="760">
</picture></a>

One pin is one break in the game's code. Short: its tests noticed it from the start. Brass: they notice it since Hobbs was
there. Dot: still missed. The bars are the nights: brass is work, grey is sleep, faint is
watching for new commits with nothing left to do, a gap is where the process was dead. The
gaps of the third night are a story of their own: [one break ate all the memory](runs/README.md), 20 times in a row.

**Morning reports: [third night](https://blamy11-z.github.io/hobbs/runs/2026-12-23T02-29-32-337Z/report.html)** ·
[second](https://blamy11-z.github.io/hobbs/runs/2026-12-22T20-54-54-805Z/report.html) · [first](https://blamy11-z.github.io/hobbs/runs/2026-12-22T07-10-11-319Z/report.html) ·
[all three nights side by side](runs/README.md) · [check it in five minutes](JUDGES.md) ·
[SonarQube project](https://sonarcloud.io/summary/overall?id=blamy11-z_hobbs)

Built with [Tirion](https://github.com/tirioncode/tirion), runs on [Omega](https://github.com/future-agi/omega),
checked by [SonarQube Cloud](https://sonarcloud.io/summary/overall?id=blamy11-z_hobbs).
Made for the Night Shift hackathon, December 17 to 23, 2026.

> In 1851 the locksmith Alfred Charles Hobbs opened, in public, the locks everyone trusted. He did it to show
> where they were weak.

## Pull the plug yourself: one minute, no account

```
git clone https://github.com/blamy11-z/hobbs
cd hobbs
npm ci
node src/cli.ts plug-test
```

This is the pull-the-plug test. It runs a tiny shift in a temporary folder, kills the process in the middle of a
case, twice, starts it again, and prints which steps ran once and which ran twice. The Writer, the Inspector,
GitHub and the SonarQube gate are stand-ins here, and it says so. Git, the test runs and the kills are real.

## The crew

| Who | What they do | Decided by |
|---|---|---|
| **Breaker** | Lists every break its ten rules know in a file, applies one at a time in its own git worktree, runs the tests | code |
| **Inspector** | An Omega agent that thinks through Tirion. Is this miss a real gap, or does the change not alter anything a caller could see? What would a person lose? | model |
| **Writer** | Tirion, started by Omega's `SubagentSupervisor` in a fresh worktree. Writes the missing test | model |
| **Gatekeeper** | Proves the test, opens the pull request, waits for SonarQube, merges it or sends the findings back to the Writer | code |
| **Clerk** | Writes the morning report from the event log | code |

Models propose. Code decides. What the Writer says about its own work is logged and otherwise ignored.

## One case, from break to merge

A case is up to three unnoticed breaks in the same function. Each attempt at it is one Omega workflow, saved to
disk after every step:

`inspect` → `write` → `prove` → `open_pr` → `gate` → `merge`

- **prove** wants all of this: only `*.hobbs.test.ts` files changed, no existing test disappeared, no `.only`, no
  `.skip`, no reading of source files, the whole test folder green three times in a row on the real code, and at
  least one new test red when the break is applied.
- **gate** waits for SonarQube to analyze the exact commit. If the quality gate is red, the issues go back to the
  Writer as its next instructions, and to every later Writer as rules not to break again.
- The first attempt uses a small model, the later ones a stronger one. After three attempts the case is dropped and
  the report says why.

## When something goes wrong at 3 AM

| What happens | What Hobbs does |
|---|---|
| The process is killed | Start the same command again. It finds the unfinished run, logs how long it was down and which step was in flight, and repeats only that step |
| The machine is busy and a test times out | Runs the tests again before it believes the failure |
| A break makes the tests eat all the memory | The test run is stopped at 1 GB and the break counts as noticed. Should a break ever take Hobbs itself down twice, it is skipped and the report names it |
| The model's usage limit is reached | A spare model from `relief` takes over at once. Only when all of them are at their limit does it log a `wait`, sleep until the first is back and repeat the step |
| Tirion fails without writing anything | Waits 5 minutes and tries again. After three failures in a row it drops that case and moves on |
| GitHub or SonarQube is down | Waits and retries. Pushing, opening and merging are safe to repeat. If SonarQube does not answer for 10 minutes three times, the case is dropped |
| The Writer breaks the rules | The proof refuses the change and the Writer gets the reason |
| The computer wants to sleep | Hobbs keeps it awake while the shift runs |

Tests a model wrote run without your tokens: the test process gets a short list of system variables and nothing else.
That is not a sandbox, so run Hobbs on a machine where you would run your own tests.

## Run it on your own repository

You need Node.js 22.18 or later, [Tirion](https://github.com/tirioncode/tirion) signed in to a model, the `gh` command
signed in to GitHub, and a SonarQube Cloud project connected to the repository. Tests must run with vitest.

`hobbs.config.json`:

```json
{
  "repo": "you/your-repo",
  "sonarProject": "you_your-repo",
  "baseBranch": "main",
  "targets": [{ "file": "src/cart.ts", "testDir": "tests" }],
  "hours": 7,
  "writerModels": ["claude-haiku-5-5", "claude-sonnet-5-6"],
  "inspectorModel": "claude-haiku-5-5",
  "testTimeoutMs": 45000,
  "gateTimeoutMs": 600000,
  "maxAttempts": 3,
  "casesPerFunction": 8,
  "relief": [{ "provider": "google", "model": "gemini-3.5-flash-lite", "keyVariable": "GOOGLE_API_KEY" }]
}
```

The key stays in the environment, Hobbs only knows the variable's name.

| Command | What it does |
|---|---|
| `node src/cli.ts shift --hours 7` | Works until the time is up. Run it again after a crash to continue |
| `node src/cli.ts shift --extend 2` | Picks up an unfinished run and lets it end 2 hours from now. Without one, the same as `--hours 2`. Not together with `--hours` |
| `node src/cli.ts sweep` | Only breaks the code and shows what the tests miss. No models, no pull requests |
| `node src/cli.ts status` | What the current shift is doing |
| `node src/cli.ts report` | Writes `report.md` and `report.html` for the last run |
| `node src/cli.ts plug-test` | The pull-the-plug test |

Set `HOBBS_TIRION` if `tirion` is not on your `PATH`.

## What it was tried on

`sample/tear-here` is the server part of [Tear Here](https://github.com/blamy11-z/tear-here), a small multiplayer game by
the same author: one file of 613 lines and the seven tests it shipped with. The other folders in [`sample/`](sample/README.md)
are copies of seven MIT-licensed libraries by [UnJS](https://github.com/unjs), with their own tests. All of it was copied
here so that the crew can open pull requests without touching anybody's project.

The three nights are in [`runs/`](runs/README.md), with everything that went wrong.

## What it does not do

- It works on TypeScript tested with vitest, and one break is always one small change. Two mistakes that hide each
  other stay hidden.
- A caught break shows that a test reacts, not that the behavior is what you wanted. The Writer learns the behavior
  from the code as it is, so a bug that is already there would be written down as correct.
- "Harmless" is a model's opinion. The report counts those breaks separately so that you can disagree.
- Every break runs the tests once, so it suits test folders that take seconds, not minutes.

## AI tools used

- **Tirion** wrote the code in `src/` and `tests/`, session by session, from written tasks. It also fixed all eleven issues
  SonarQube found in that code. [Every task, session and commit](docs/tirion/README.md) is in the repository. It is also
  the crew's Writer and the model behind the Inspector.
- **Claude Sonnet 5.6 and Haiku 5.5** are the models Tirion ran on, for building Hobbs and for the crew.
- **Google Gemini**: `gemini-3.5-flash-lite` was the crew's spare model on the third night. It wrote 11 tests, and none of them
  passed the proof. The voice in the demo video is Gemini too.
- **Claude Code** was used for planning, reviewing Tirion's work, a few small edits, this README and the demo video.

## License

MIT
