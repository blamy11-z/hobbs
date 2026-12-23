# Three nights

Times are UTC. `events.jsonl` is the record, `night-shift.log` is the same for people, `report.md` and `report.html`
are what waited in the morning.

| | First night | Second night | Third night |
|---|---|---|---|
| Log | [night-shift.log](2026-12-22T07-10-11-319Z/night-shift.log) | [night-shift.log](2026-12-22T20-54-54-805Z/night-shift.log) | [night-shift.log](2026-12-23T02-29-32-337Z/night-shift.log) |
| Morning report | [page](https://blamy11-z.github.io/hobbs/runs/2026-12-22T07-10-11-319Z/report.html) | [page](https://blamy11-z.github.io/hobbs/runs/2026-12-22T20-54-54-805Z/report.html) | [page](https://blamy11-z.github.io/hobbs/runs/2026-12-23T02-29-32-337Z/report.html) |
| From, to | Dec 22, 07:10 to 19:56 | Dec 22, 20:54 to Dec 23, 06:41 | Dec 23, 02:29 to 12:34 |
| **Without a hand on it** | **11:24 to 19:56, 8 h 31 min** | 20:54 to 03:17, 6 h 22 min | **04:04 to 12:34, 8 h 30 min** |
| Done, then only watching for commits | | 02:38 | 10:18 |
| Code | the server of a small game, 1 file | the same file | 18 files of seven open-source libraries |
| Breaks noticed | 263, then 368 of 441 | then 434 of 441 | 1045, then 1206 of 1249 |
| Pull requests merged | 36 | 27 | 73 |
| Asleep at a usage limit | 9 h 21 min | 3 h 2 min | 0 |
| The Writer cost | $1.80 | $0.77 | $2.79, and $0.23 for the spare model |

**What "without a hand on it" means in the third night.** The laptop ran out of memory at 07:08 and at 08:40. A small
script, [keep-running.ps1](../scripts/keep-running.ps1), stopped the shift and started the same command again, 1 and 23
minutes later. No person did. The log has both stops, the step they happened in, and how Hobbs went on from there.
At 04:04 a person did step in: see below.

**What went wrong, in order.**

- First night, 11:06 to 11:08: a loop. The same break was opened 19 times. We stopped it, Tirion fixed the code.
- First night: Hobbs had merged a test so slow that it sometimes timed out on correct code. Three cases were given up for it.
- First and second night: the model's usage limit. Hobbs slept through it. Since then it has spare models.
- Second night, 03:17: the work was long done and Hobbs only watched for new commits when the laptop ran out of memory.
- Third night, 03:07 to 03:39: one break turned a loop in `pathe` into one that never ends and eats all memory. The shift
  was stopped and started 20 times, each time on the same break. We gave up waiting, Tirion put a limit of 1 GB on every
  test run, and at 04:04 the same shift went on from the same break.
- Third night, 06:04: the usage limit again. `gemini-3.5-flash-lite` took over at once and wrote 11 tests in the next 40
  minutes. Not one of them passed the proof, so not one was merged.
