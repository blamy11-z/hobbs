# How Tirion built Hobbs

Hobbs was written by Tirion from written tasks: what to change, which files it may touch, and which checks must pass
before it stops. The plan came first ([plan.md](../plan.md)), then these sessions, in this order. The tasks are here word
for word; only one path on our own disk is replaced.

| | Task | Tirion session | Commit |
|---|---|---|---|
| 1 | [List every small break of a file and apply one](01-breaks.txt) | `sess_f42d28117c694d94` | [`c2cf2e6`](https://github.com/blamy11-z/hobbs/commit/c2cf2e6) |
| 2 | [Event log, pull requests, the SonarQube gate, first report](02-log-github-sonar-report.txt) | `sess_8c45ee81aaa61d35` | [`7c8d20e`](https://github.com/blamy11-z/hobbs/commit/7c8d20e) |
| 3 | [Scratch worktrees, Tirion as an Omega subagent, the proof](03-bench-tirion-proof.txt) | `sess_a9b9749de67c1f0c` | [`e8176fb`](https://github.com/blamy11-z/hobbs/commit/e8176fb) |
| 4 | [**The quality gate of main was red.** Fix its three findings](04-red-gate.txt) | `sess_d8bcb0e9efa5ff4d` | [`735e12a`](https://github.com/blamy11-z/hobbs/commit/735e12a) |
| 5 | [Four more SonarQube findings and a security review](05-sonar-security.txt) | `sess_680205e4920fe5ae` | [`5e4f1bd`](https://github.com/blamy11-z/hobbs/commit/5e4f1bd) |
| 6 | [The Omega workflow, the shift with crash recovery, the command line](06-crew-shift-cli.txt) | `sess_242d45917df81e83` | [`9bca035`](https://github.com/blamy11-z/hobbs/commit/9bca035) |
| 7 | [Git calls without our secrets and three more changes](07-hardening.txt) | `sess_044c61b9e9ea5767` | [`9bca035`](https://github.com/blamy11-z/hobbs/commit/9bca035) |
| 8 | [The proof judges the Writer, not the Writer itself](08-proof-decides.txt) | `sess_c2e32f3d7ae40c8d` | [`0bd3d12`](https://github.com/blamy11-z/hobbs/commit/0bd3d12) |
| 9 | [A morning report a person will read](09-morning-report.txt) | `sess_8c375266a45c28a9` | [`c4989b4`](https://github.com/blamy11-z/hobbs/commit/c4989b4) |
| 10 | [The crew signs its own merges](10-crew-signs.txt) | `sess_e4d00cc619868d39` | [`639a69b`](https://github.com/blamy11-z/hobbs/commit/639a69b) |
| 11 | [The loop that stopped the first shift](11-loop.txt) | `sess_bfb40d28252551a3` | [`9191546`](https://github.com/blamy11-z/hobbs/commit/9191546) |
| 12 | [Refuse slow tests](12-slow-tests.txt) | `sess_dc44024ad4cf85a7` | [`5ca94a8`](https://github.com/blamy11-z/hobbs/commit/5ca94a8) |
| 13 | [What needs you comes first, the night as a bar](13-report-order.txt) | `sess_ee15740770877b98` | [`cdcb10e`](https://github.com/blamy11-z/hobbs/commit/cdcb10e) |
| 14 | [Two SonarQube findings in the new report](14-report-regex.txt) | `sess_d5ccbee846fea0e9` | [`898888e`](https://github.com/blamy11-z/hobbs/commit/898888e) |
| 15 | [Run the tests again before believing a timeout](15-busy-machine.txt) | `sess_fb5136ea6d43d7a3` | [`35a82d5`](https://github.com/blamy11-z/hobbs/commit/35a82d5) |
| 16 | [Spare models, so that nobody sleeps through a usage limit](16-spare-models.txt) | `sess_f7e3e5f834fc9bb4` | [`d6198a5`](https://github.com/blamy11-z/hobbs/commit/d6198a5) |
| 17 | [**The gate of main was red again.** Fix its finding](17-red-gate-again.txt) | `sess_b35530c6837b6d4f` | [`5bd556b`](https://github.com/blamy11-z/hobbs/commit/5bd556b) |
| 18 | [The report, file by file](18-many-files.txt) | `sess_05d5f538d394d82e` | [`0d89b89`](https://github.com/blamy11-z/hobbs/commit/0d89b89) |
| 19 | [One break cannot eat all the memory, or take the shift down for ever](19-memory.txt) | `sess_078f76adb9dcc8a4` | [`14cd511`](https://github.com/blamy11-z/hobbs/commit/14cd511) |

Every session ran `claude-sonnet-5-6` through `tirion --prompt`. The first attempt at task 6 was cut off by the model's usage
limit and was started again in the morning. Two smaller fixes were made in Tirion's terminal app; both were recorded, and
one of them is in the demo video. Task 1 ended as "incomplete" with both of its checks green, which is where the
rule "code decides, not the model" comes from. Tasks 16 and 19 were stopped from outside just before they finished, by a
computer out of memory and by our own time limit; we ran their checks by hand and changed one line after task 16.

Claude Code planned, wrote the tasks, reviewed every result, made a few small edits and wrote the documentation.

## What SonarQube found in our own code

Eleven issues on `main`, all eleven fixed, all eleven by Tirion. Times are UTC, December 22 and 23, 2026, from
[SonarQube's own list](https://sonarcloud.io/project/issues?id=blamy11-z_hobbs&issueStatuses=FIXED).

| Found | Rule | Where | Fixed | By |
|---|---|---|---|---|
| 00:03 | S5850, regex precedence | `src/github.ts` | 00:09 | task 4, [`735e12a`](https://github.com/blamy11-z/hobbs/commit/735e12a) |
| 00:03 | S8786, regex that backtracks, twice | `src/log.ts` | 00:09 | task 4, [`735e12a`](https://github.com/blamy11-z/hobbs/commit/735e12a) |
| 00:08 | S4036, program looked up through `PATH`, twice | `src/bench.ts` | 05:40 | task 5, [`5e4f1bd`](https://github.com/blamy11-z/hobbs/commit/5e4f1bd) |
| 00:08 | S7727, function passed straight to `reduce` | `src/log.ts` | 05:40 | task 5, [`5e4f1bd`](https://github.com/blamy11-z/hobbs/commit/5e4f1bd) |
| 00:08 | S8786 | `src/tirion.ts` | 05:40 | task 5, [`5e4f1bd`](https://github.com/blamy11-z/hobbs/commit/5e4f1bd) |
| 07:09 | S8786 | `src/crew.ts` | 11:00 | Tirion's terminal app, [`7135725`](https://github.com/blamy11-z/hobbs/commit/7135725) |
| 21:16 | S8786, twice | `src/report.ts` | 21:22 | task 14, [`898888e`](https://github.com/blamy11-z/hobbs/commit/898888e) |
| 02:11, next day | S6959, `reduce()` without a first value | `src/crew.ts` | 02:19 | task 17, [`5bd556b`](https://github.com/blamy11-z/hobbs/commit/5bd556b) |

The quality gate of `main` turned red at 00:03, with the first real code, and stayed red until 05:40, when the first seven
were fixed ([gate history](https://sonarcloud.io/api/measures/search_history?component=blamy11-z_hobbs&metrics=alert_status)).
The two of 21:16 were real too: on a line of 200,000 characters the two old expressions took 7 and 10 seconds. The test
Tirion added allows half a second for the whole report. The gate turned red once more in the second night, with the
code for the spare models, and was green again after seven minutes.
