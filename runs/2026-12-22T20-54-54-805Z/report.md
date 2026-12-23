Good morning.

I broke your code 441 times. Your tests noticed 371. Now they notice 434.

2026-12-22 20:54 to 2026-12-23 06:41 UTC, 9 h 47 min. 27 pull requests merged, the Writer cost $0.77. The longest stretch without a restart was 6 h 22 min.

Worked 2 h 36 min, slept 3 h 7 min waiting for the model limit and other things, watched for new commits 38 min 53 s with nothing left to do, was down 3 h 24 min.

## Needs you

- `Hub.onMessage`: 3 missed breaks, lines 496, 512. Try line 496, `0` becoming `1`.

## What went wrong

- Gave up on 1 case (`cleanPaper`): every break was judged harmless.
- Stopped during watching for commits, down for 3 h 24 min. Picked it up at 2026-12-23 06:41 UTC from that step.
- Waited 5 min 0 s in total, 1 time: Tirion failed.

## What your tests notice now

- [A stranger can send your parcel](<https://github.com/blamy11-z/hobbs/pull/45>): `Hub.send`, catches 3 breaks
- [Tears land on the wrong layer](<https://github.com/blamy11-z/hobbs/pull/49>): `Hub.onMessage`, catches 3 breaks
- [Layers open out of sequence](<https://github.com/blamy11-z/hobbs/pull/52>): `Hub.onMessage`, catches 3 breaks
- [The final gift reveal arrives live](<https://github.com/blamy11-z/hobbs/pull/54>): `Hub.onMessage`, catches 3 breaks
- [Oversized layers stop getting rejected](<https://github.com/blamy11-z/hobbs/pull/56>): `body`, catches 3 breaks
- [Layers can no longer be deleted over HTTP](<https://github.com/blamy11-z/hobbs/pull/58>): `handleApi`, catches 3 breaks
- The new tests also caught 15 breaks on the side, without a pull request of their own.

<details>
<summary>The other 21 new tests</summary>

- [Another viewer's screen stops updating live](<https://github.com/blamy11-z/hobbs/pull/42>): `Hub.addLayer`, catches 3 breaks
- [Stroke ids stop matching what was sent](<https://github.com/blamy11-z/hobbs/pull/50>): `Hub.onMessage`, catches 3 breaks
- [A parcel's opening never records its start](<https://github.com/blamy11-z/hobbs/pull/53>): `Hub.onMessage`, catches 2 breaks
- [A server failure reports success](<https://github.com/blamy11-z/hobbs/pull/62>): `handleApi`, catches 2 breaks
- [The server restarts, erasing their progress](<https://github.com/blamy11-z/hobbs/pull/55>): `Hub.onMessage`, catches 2 breaks
- [Health checks stop returning ok](<https://github.com/blamy11-z/hobbs/pull/60>): `handleApi`, catches 2 breaks
- [The 1200-point stroke cap stops holding](<https://github.com/blamy11-z/hobbs/pull/37>): top level, catches 2 breaks
- [Someone's reaction shows the wrong emoji](<https://github.com/blamy11-z/hobbs/pull/48>): `Hub.onMessage`, catches 2 breaks
- [A dead client receives messages it shouldn't](<https://github.com/blamy11-z/hobbs/pull/47>): `Hub.out`, catches 1 break
- [The server hits unexpected errors](<https://github.com/blamy11-z/hobbs/pull/61>): `handleApi`, catches 1 break
- [Dirty ids pile up without a store](<https://github.com/blamy11-z/hobbs/pull/40>): `Hub.flush`, catches 1 break
- [An edited layer reverts after restart](<https://github.com/blamy11-z/hobbs/pull/43>): `Hub.updateLayer`, catches 1 break
- [A removed layer returns after restart](<https://github.com/blamy11-z/hobbs/pull/44>): `Hub.removeLayer`, catches 1 break
- [A parcel is sent live](<https://github.com/blamy11-z/hobbs/pull/46>): `Hub.send`, catches 1 break
- [A parcel's tears fail to persist](<https://github.com/blamy11-z/hobbs/pull/51>): `Hub.onMessage`, catches 1 break
- [A stray POST sends the parcel](<https://github.com/blamy11-z/hobbs/pull/59>): `handleApi`, catches 1 break
- [Your highest tone silently disappears](<https://github.com/blamy11-z/hobbs/pull/38>): `cleanPaper`, catches 1 break
- [A default save lands one millisecond late](<https://github.com/blamy11-z/hobbs/pull/39>): `Hub.constructor`, catches 1 break
- [A fresh parcel starts already partly opened](<https://github.com/blamy11-z/hobbs/pull/41>): `Hub.create`, catches 1 break
- [Bad JSON wrongly reports authentication failure](<https://github.com/blamy11-z/hobbs/pull/57>): `body`, catches 1 break
- [A paper's point budget silently grows by one](<https://github.com/blamy11-z/hobbs/pull/63>): top level, catches 1 break

</details>

## Judged harmless

- I rattled 4 breaks and found nothing behind them that a test could care about. Disagree if you do.
- `cleanPaper`, line 128: `budget <= 0` becoming `false`
- `handleApi`, line 610: removing `console.error(e);`
- `cleanPaper`, line 128: `<=` becoming `<`

<details>
<summary>Every break still missed (7)</summary>

| line | function | before | after |
| --- | --- | --- | --- |
| 128 | cleanPaper | `budget <= 0` | `false` |
| 128 | cleanPaper | `<=` | `<` |
| 128 | cleanPaper | `0` | `1` |
| 496 | Hub.onMessage | `0` | `1` |
| 512 | Hub.onMessage | `0` | `1` |
| 512 | Hub.onMessage | `400` | `401` |
| 610 | handleApi | `console.error(e);` | `;` |

</details>

Hobbs. I only add tests. Your code is as you left it.
