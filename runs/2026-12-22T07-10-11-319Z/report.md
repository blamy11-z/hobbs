I broke your code 441 times. Your tests noticed 263. Now they notice 368.

2026-12-22 07:10 to 19:56 UTC, 12 h 45 min. 36 pull requests merged, models cost $1.80. The longest stretch without a restart was 8 h 31 min.

## What your tests notice now

- [Parcels exceed their promised layer limit](<https://github.com/blamy11-z/hobbs/pull/1>): top level, catches 3 breaks
- [A gift overflows the old 300-character cap](<https://github.com/blamy11-z/hobbs/pull/2>): top level, catches 3 breaks
- [A paper loses its 80-stroke cap](<https://github.com/blamy11-z/hobbs/pull/3>): top level, catches 1 break
- [Senders can make a 31st parcel](<https://github.com/blamy11-z/hobbs/pull/4>): top level, catches 2 breaks
- [A sixth ink color gets accepted unexpectedly](<https://github.com/blamy11-z/hobbs/pull/5>): top level, catches 2 breaks
- [Bad input stops getting a safe empty list](<https://github.com/blamy11-z/hobbs/pull/6>): `cleanPoints`, catches 2 breaks
- [Points clamp at a shifted edge](<https://github.com/blamy11-z/hobbs/pull/7>): `cleanPoints`, catches 2 breaks
- [Invalid coordinates silently become 1 instead of 0](<https://github.com/blamy11-z/hobbs/pull/8>): `cleanPoints`, catches 1 break
- [Null input stops falling back to defaults](<https://github.com/blamy11-z/hobbs/pull/9>): `cleanPaper`, catches 3 breaks
- [Stickers lose their exact saved placement](<https://github.com/blamy11-z/hobbs/pull/10>): `cleanPaper`, catches 3 breaks
- [A sticker's rotation exceeds 180 degrees](<https://github.com/blamy11-z/hobbs/pull/11>): `cleanPaper`, catches 1 break
- [Unset stroke colors shift to ink one](<https://github.com/blamy11-z/hobbs/pull/12>): `cleanPaper`, catches 1 break
- [Zero-tone papers silently change appearance](<https://github.com/blamy11-z/hobbs/pull/13>): `cleanPaper`, catches 1 break
- [Code expecting ten-character ids breaks](<https://github.com/blamy11-z/hobbs/pull/14>): `makeId`, catches 1 break
- [Strangers see the gift and openKey](<https://github.com/blamy11-z/hobbs/pull/15>): `wrapView`, catches 1 break
- [A parcel with no layers reads as opened](<https://github.com/blamy11-z/hobbs/pull/16>): `isOpened`, catches 2 breaks
- [Unknown parcel ids stop getting a clean null](<https://github.com/blamy11-z/hobbs/pull/17>): `Hub.load`, catches 3 breaks
- [Repeated loads return fresh, non-identical Parcel objects](<https://github.com/blamy11-z/hobbs/pull/18>): `Hub.load`, catches 3 breaks
- [Id-loaded parcels lose their open-key index](<https://github.com/blamy11-z/hobbs/pull/19>): `Hub.load`, catches 1 break
- [Saved edits stop reaching storage](<https://github.com/blamy11-z/hobbs/pull/20>): `Hub.touch`, catches 3 breaks
- [Flushes stop clearing the dirty-parcel tracking](<https://github.com/blamy11-z/hobbs/pull/21>): `Hub.flush`, catches 2 breaks
- [A failed save silently drops unsaved parcel changes](<https://github.com/blamy11-z/hobbs/pull/22>): `Hub.flush`, catches 3 breaks
- [A sender's hourly slot reopens on time](<https://github.com/blamy11-z/hobbs/pull/23>): `Hub.create`, catches 2 breaks
- [A parcel gets created with no sender](<https://github.com/blamy11-z/hobbs/pull/24>): `Hub.create`, catches 3 breaks
- [Clients assume the old key length](<https://github.com/blamy11-z/hobbs/pull/25>): `Hub.create`, catches 3 breaks
- [Clients handling 409 conflicts stop matching](<https://github.com/blamy11-z/hobbs/pull/26>): `Hub.canWrap`, catches 1 break
- [Missing layers return 405 instead of 404](<https://github.com/blamy11-z/hobbs/pull/27>): `Hub.findLayer`, catches 1 break
- [A layer's author name stops updating](<https://github.com/blamy11-z/hobbs/pull/28>): `Hub.updateLayer`, catches 2 breaks
- [A layer's edits reach open viewers live](<https://github.com/blamy11-z/hobbs/pull/29>): `Hub.updateLayer`, catches 2 breaks
- [Removing one layer wipes the others](<https://github.com/blamy11-z/hobbs/pull/30>): `Hub.removeLayer`, catches 2 breaks
- [A removed layer disappears for live viewers](<https://github.com/blamy11-z/hobbs/pull/31>): `Hub.removeLayer`, catches 1 break
- [A gift is overwritten mid-opening](<https://github.com/blamy11-z/hobbs/pull/32>): `Hub.setGift`, catches 2 breaks
- [A sender receives its own broadcast message](<https://github.com/blamy11-z/hobbs/pull/33>): `Hub.broadcast`, catches 2 breaks
- [A missing parcel silently gets no reply](<https://github.com/blamy11-z/hobbs/pull/34>): `Hub.onMessage`, catches 3 breaks
- [A returning recipient loses their drawn tears](<https://github.com/blamy11-z/hobbs/pull/35>): `Hub.onMessage`, catches 3 breaks
- [A stray reaction crashes the handler](<https://github.com/blamy11-z/hobbs/pull/36>): `Hub.onMessage`, catches 1 break
- The new tests also caught 33 breaks on the side, without a pull request of their own.

## Needs you

- `Hub.onMessage`: 25 missed breaks, lines 496, 503-504, 510-512, 518, 522-524, 526, 528-529, 537. Try line 524, `!o.startedAt` becoming `false`.
- `handleApi`: 23 missed breaks, lines 575, 585, 587-588, 591, 596, 601, 603, 606-607 and 1 more places. Try line 603, `!p` becoming `false`.
- `body`: 5 missed breaks, lines 549, 553. Try line 549, `text.length > 200_000` becoming `false`.
- 1 limit at the top level (line 20) can be off by one without any test noticing.
- Also waiting: 9 more functions. The table at the bottom has every missed break.

## What went wrong

- Gave up on 1 case (`Hub.create`): the tests failed on the real code (run 2 of 3): sample/tear-here/tests/module.hobbs.test.ts \> tear and creation limits keeps exactly 30000 tear numbers on on...
- Gave up on 1 case (`Hub.addLayer`): the tests failed on the real code (run 3 of 3): sample/tear-here/tests/module.hobbs.test.ts \> tear and creation limits keeps exactly 30000 tear numbers on on...
- Gave up on 1 case (`Hub.send`): the tests failed on the real code (run 1 of 3): sample/tear-here/tests/module.hobbs.test.ts \> tear and creation limits keeps exactly 30000 tear numbers on on...
- `cleanPoints` in sample/tear-here/shared/parcel.ts, line 105: `0` becoming `1`, was opened 19 times between 2026-12-22 11:06 and 2026-12-22 11:08 UTC.
- Stopped unexpectedly during case 2ec11a2f at recheck, down for 14 min 35 s, back at 2026-12-22 11:23 UTC.
- Stopped unexpectedly during case 225e9a64 at write, down for 15 s, back at 2026-12-22 11:24 UTC.
- Waited 9 h 21 min in total, 3 times: model limit.

## Judged harmless

- I rattled 5 breaks and found nothing behind them that a test could care about. Disagree if you do.
- `cleanPaper`, line 128: `budget <= 0` becoming `false`
- `cleanPaper`, line 128: `<=` becoming `<`
- top level, line 18: `1200` becoming `1201`

<details>
<summary>Every break still missed (73)</summary>

| line | function | before | after |
| --- | --- | --- | --- |
| 18 | top level | `1200` | `1201` |
| 19 | top level | `8000` | `8001` |
| 20 | top level | `30000` | `30001` |
| 128 | cleanPaper | `budget <= 0` | `false` |
| 128 | cleanPaper | `<=` | `<` |
| 128 | cleanPaper | `0` | `1` |
| 130 | cleanPaper | `1` | `2` |
| 263 | Hub.constructor | `1500` | `1501` |
| 301 | Hub.flush | `this.dirty.clear()` | `undefined` |
| 339 | Hub.create | `0` | `1` |
| 358 | Hub.addLayer | `8` | `9` |
| 358 | Hub.addLayer | `16` | `17` |
| 361 | Hub.addLayer | `this.changed(p);` | `;` |
| 379 | Hub.updateLayer | `this.touch(p);` | `;` |
| 388 | Hub.removeLayer | `this.touch(p);` | `;` |
| 400 | Hub.send | `ownerKey !== p.ownerKey` | `false` |
| 400 | Hub.send | `403` | `404` |
| 403 | Hub.send | `this.touch(p);` | `;` |
| 404 | Hub.send | `this.changed(p);` | `;` |
| 432 | Hub.out | `!c.alive` | `false` |
| 496 | Hub.onMessage | `0` | `1` |
| 496 | Hub.onMessage | `0` | `1` |
| 503 | Hub.onMessage | `0` | `1` |
| 504 | Hub.onMessage | `layer !== o.progress \|\| layer >= p.layers.length` | `false` |
| 504 | Hub.onMessage | `\|\|` | `&&` |
| 504 | Hub.onMessage | `>=` | `>` |
| 510 | Hub.onMessage | `+` | `-` |
| 511 | Hub.onMessage | `0` | `1` |
| 511 | Hub.onMessage | `1e6` | `1000001` |
| 511 | Hub.onMessage | `0` | `1` |
| 512 | Hub.onMessage | `0` | `1` |
| 512 | Hub.onMessage | `400` | `401` |
| 512 | Hub.onMessage | `-` | `+` |
| 518 | Hub.onMessage | `this.touch(p);` | `;` |
| 522 | Hub.onMessage | `0` | `1` |
| 522 | Hub.onMessage | `0` | `1` |
| 523 | Hub.onMessage | `n !== o.progress + 1` | `false` |
| 524 | Hub.onMessage | `!` | removed |
| 524 | Hub.onMessage | `!o.startedAt` | `false` |
| 526 | Hub.onMessage | `n >= p.layers.length` | `false` |
| 526 | Hub.onMessage | `>=` | `>` |
| 528 | Hub.onMessage | `n >= p.layers.length` | `false` |
| 528 | Hub.onMessage | `>=` | `>` |
| 529 | Hub.onMessage | `this.touch(p);` | `;` |
| 537 | Hub.onMessage | `this.touch(p);` | `;` |
| 549 | body | `text.length > 200_000` | `false` |
| 549 | body | `>` | `>=` |
| 549 | body | `200_000` | `200001` |
| 549 | body | `413` | `414` |
| 553 | body | `400` | `401` |
| 575 | handleApi | `&&` | `\|\|` |
| 575 | handleApi | `&&` | `\|\|` |
| 585 | handleApi | `req.method === 'DELETE'` | `false` |
| 585 | handleApi | `===` | `!==` |
| 587 | handleApi | `hub.removeLayer(p, parts[3], b.editKey);` | `;` |
| 587 | handleApi | `3` | `4` |
| 588 | handleApi | `json({ ok: true })` | `undefined` |
| 591 | handleApi | `&&` | `\|\|` |
| 596 | handleApi | `&&` | `\|\|` |
| 601 | handleApi | `&&` | `\|\|` |
| 601 | handleApi | `&&` | `\|\|` |
| 601 | handleApi | `&&` | `\|\|` |
| 603 | handleApi | `!p` | `false` |
| 603 | handleApi | `404` | `405` |
| 606 | handleApi | `parts[0] === 'health'` | `false` |
| 606 | handleApi | `0` | `1` |
| 606 | handleApi | `===` | `!==` |
| 606 | handleApi | `json({ ok: true, parcels: hub.parcels.size, live: hub.conns.size, store: hub.sto` | `undefined` |
| 606 | handleApi | `hub.store` | `false` |
| 607 | handleApi | `404` | `405` |
| 610 | handleApi | `console.error(e);` | `;` |
| 611 | handleApi | `json({ error: 'Something went wrong on our side. Try again.' }, 500)` | `undefined` |
| 611 | handleApi | `500` | `501` |

</details>
