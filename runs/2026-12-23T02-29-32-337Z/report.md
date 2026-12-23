Good morning.

I broke your code 1249 times. Your tests noticed 1045. Now they notice 1206.

2026-12-23 02:29 to 12:34 UTC, 10 h 4 min. 73 pull requests merged, the Writer cost $2.79 plus 11 runs on spare models. The longest stretch without a restart was 3 h 30 min.

Worked 6 h 33 min, slept 5 min 0 s waiting, watched for new commits 2 h 15 min with nothing left to do, was down 1 h 10 min.

## Needs you

- `match` in sample/pathe/src/\_glob.ts: 3 missed breaks, lines 64, 67, 72. Try line 64, `target.flags.includes("y")` becoming `false`.
- `and` in sample/pathe/src/\_glob.ts: 1 missed break, line 101. Try line 101, `false` becoming `undefined`.
- `nodeSourceCached` in sample/pathe/src/\_glob.ts: 1 missed break, line 236. Try line 236, `>` becoming `>=`.
- `splitByCase` in sample/scule/src/index.ts: 1 missed break, line 65. Try line 65, `0` becoming `1`.

## File by file

| file | breaks | noticed before | noticed now | new tests |
| --- | --- | --- | --- | --- |
| sample/ufo/src/parse.ts | 46 | 42 | 45 | 2 |
| sample/ufo/src/query.ts | 33 | 29 | 31 | 1 |
| sample/ufo/src/url.ts | 51 | 43 | 50 | 5 |
| sample/ufo/src/utils.ts | 214 | 196 | 211 | 8 |
| sample/ufo/src/encoding.ts | 14 | 14 | 14 | 0 |
| sample/cookie-es/src/cookie/parse.ts | 41 | 26 | 39 | 5 |
| sample/cookie-es/src/set-cookie/split.ts | 39 | 32 | 34 | 2 |
| sample/cookie-es/src/\_utils.ts | 29 | 22 | 27 | 3 |
| sample/destr/src/index.ts | 49 | 41 | 47 | 1 |
| sample/scule/src/index.ts | 66 | 59 | 65 | 5 |
| sample/defu/src/defu.ts | 31 | 27 | 31 | 2 |
| sample/defu/src/\_utils.ts | 18 | 18 | 18 | 0 |
| sample/pathe/src/\_path.ts | 219 | 196 | 209 | 8 |
| sample/pathe/src/utils.ts | 41 | 34 | 41 | 3 |
| sample/pathe/src/\_glob.ts | 173 | 143 | 159 | 7 |
| sample/hookable/src/hookable.ts | 112 | 74 | 112 | 13 |
| sample/hookable/src/utils.ts | 46 | 26 | 46 | 6 |
| sample/hookable/src/debugger.ts | 27 | 23 | 27 | 2 |
| all | 1249 | 1045 | 1206 | 73 |

## What went wrong

- claude-sonnet-5-6 ran into its usage limit 1 time. gemini-3.5-flash-lite took over and wrote 0 of the 73 tests.
- Gave up on 9 cases (`joinRelativeURL`, `parse`, `splitSetCookieString`, `destr`, `normalizeString`, `basename`, `or`, `repeat`): every break was judged harmless.
- Gave up on 1 case (`splitByCase`): still missed: 51a1e82d3c at sample/scule/src/index.ts:65 (number: "0" to "1").
- Gave up on 1 case (`match`): still missed: a96b386712 at sample/pathe/src/\_glob.ts:64 (condition: "target.flags.includes("y")" to "false"); still missed: 53afbbcd44 at...
- Gave up on 1 case (`match`): still missed: 4218d8e240 at sample/pathe/src/\_glob.ts:72 (return: "false" to "undefined").
- Gave up on 1 case (`and`): still missed: 043f768630 at sample/pathe/src/\_glob.ts:101 (return: "false" to "undefined").
- Gave up on 1 case (`star`): the tests failed on the real code: Zeptomatch fuzz\_tests.
- Gave up on 1 case (`nodeSourceCached`): still missed: 796d959263 at sample/pathe/src/\_glob.ts:236 (boundary: "\>" to "\>=").
- Stopped 20 times in 57 min 11 s during sweep before, down for 45 min 36 s in all. Picked it up each time.
- Stopped during case 4bb995f5 at write, down for 1 min 11 s. Picked it up at 07:09 UTC from that step.
- Stopped during case 31c8f994 at write, down for 23 min 33 s. Picked it up at 09:03 UTC from that step.
- Waited 5 min 0 s in total, 1 time: Tirion failed.

## What your tests notice now

- [A resolved URL's fragment stops applying](<https://github.com/blamy11-z/hobbs/pull/76>): `resolveURL` in sample/ufo/src/utils.ts, catches 3 breaks
- [Two-character cookies like 'a=' vanish](<https://github.com/blamy11-z/hobbs/pull/80>): `parse` in sample/cookie-es/src/cookie/parse.ts, catches 3 breaks
- [Stray-quoted input returns mangled text](<https://github.com/blamy11-z/hobbs/pull/90>): `destr` in sample/destr/src/index.ts, catches 3 breaks
- [Untrusted input with \_\_proto\_\_ key rewrites result](<https://github.com/blamy11-z/hobbs/pull/96>): `_defu` in sample/defu/src/defu.ts, catches 3 breaks
- [A trailing-slash alias quietly stops matching its own](<https://github.com/blamy11-z/hobbs/pull/107>): `reverseResolveAlias` in sample/pathe/src/utils.ts, catches 3 breaks
- [Rejected hook registrations lose their no-op unsubscribe](<https://github.com/blamy11-z/hobbs/pull/116>): `Hookable.hook` in sample/hookable/src/hookable.ts, catches 3 breaks
- The new tests also caught 47 breaks on the side, without a pull request of their own.

<details>
<summary>The other 67 new tests</summary>

- [Async hook calls stop triggering after-hooks](<https://github.com/blamy11-z/hobbs/pull/120>): `Hookable.callHookWith` in sample/hookable/src/hookable.ts, catches 3 breaks
- [An after-hook can no longer be unregistered](<https://github.com/blamy11-z/hobbs/pull/124>): `Hookable.afterEach` in sample/hookable/src/hookable.ts, catches 3 breaks
- [Invalid hook registrations are no longer rejected](<https://github.com/blamy11-z/hobbs/pull/125>): `HookableCore.hook` in sample/hookable/src/hookable.ts, catches 3 breaks
- [Earlier hooks for a repeated key silently stop running](<https://github.com/blamy11-z/hobbs/pull/129>): `mergeHooks` in sample/hookable/src/utils.ts, catches 3 breaks
- [Filtered events stop being logged or counted](<https://github.com/blamy11-z/hobbs/pull/135>): `createDebugger` in sample/hookable/src/debugger.ts, catches 3 breaks
- [Query strings stop being copied verbatim](<https://github.com/blamy11-z/hobbs/pull/77>): `resolveURL` in sample/ufo/src/utils.ts, catches 3 breaks
- [DefaultProto would stop being applied to schemeless input](<https://github.com/blamy11-z/hobbs/pull/64>): `parseURL` in sample/ufo/src/parse.ts, catches 2 breaks
- [A URL's existing fragment vanishes unexpectedly](<https://github.com/blamy11-z/hobbs/pull/79>): `withFragment` in sample/ufo/src/utils.ts, catches 2 breaks
- [Trailing valueless fragments stop being skipped](<https://github.com/blamy11-z/hobbs/pull/81>): `parse` in sample/cookie-es/src/cookie/parse.ts, catches 2 breaks
- [Malformed headers silently drop or merge cookies](<https://github.com/blamy11-z/hobbs/pull/82>): `parse` in sample/cookie-es/src/cookie/parse.ts, catches 2 breaks
- [Array inputs stop producing title-cased output](<https://github.com/blamy11-z/hobbs/pull/95>): `titleCase` in sample/scule/src/index.ts, catches 2 breaks
- [Joining root '/' yields double-slash paths](<https://github.com/blamy11-z/hobbs/pull/99>): `join` in sample/pathe/src/\_path.ts, catches 2 breaks
- [Repeated calls lose the same-object shortcut](<https://github.com/blamy11-z/hobbs/pull/106>): `normalizeAliases` in sample/pathe/src/utils.ts, catches 2 breaks
- [Empty sequences return undefined instead of alternation](<https://github.com/blamy11-z/hobbs/pull/110>): `sequence` in sample/pathe/src/\_glob.ts, catches 2 breaks
- [Unsubscribing no longer stops the callback from firing](<https://github.com/blamy11-z/hobbs/pull/126>): `HookableCore.hook` in sample/hookable/src/hookable.ts, catches 2 breaks
- [DevTools async stack context for createTask-wrapped calls](<https://github.com/blamy11-z/hobbs/pull/130>): top level in sample/hookable/src/utils.ts, catches 2 breaks
- [Non-Node callers lose the root fallback](<https://github.com/blamy11-z/hobbs/pull/100>): `cwd` in sample/pathe/src/\_path.ts, catches 2 breaks
- [A hook's arguments silently vanish](<https://github.com/blamy11-z/hobbs/pull/133>): `serialCaller` in sample/hookable/src/utils.ts, catches 2 breaks
- [Hooks silently stop receiving their arguments](<https://github.com/blamy11-z/hobbs/pull/134>): `parallelCaller` in sample/hookable/src/utils.ts, catches 2 breaks
- [Callers see wrong absolute-path results for ordinary URLs](<https://github.com/blamy11-z/hobbs/pull/67>): `$URL.isAbsolute` in sample/ufo/src/url.ts, catches 2 breaks
- [URL query strings lose correct question marks](<https://github.com/blamy11-z/hobbs/pull/68>): `$URL.search` in sample/ufo/src/url.ts, catches 2 breaks
- [Parsing hangs or mangles keys silently](<https://github.com/blamy11-z/hobbs/pull/83>): `parse` in sample/cookie-es/src/cookie/parse.ts, catches 2 breaks
- [The boundary test coverage quietly disappears](<https://github.com/blamy11-z/hobbs/pull/87>): `eqIndex` in sample/cookie-es/src/\_utils.ts, catches 2 breaks
- [The guard dropping \_\_proto\_\_](<https://github.com/blamy11-z/hobbs/pull/66>): `parseQuery` in sample/ufo/src/query.ts, catches 1 break
- [A query-only or fragment-only URL gets an unexpected slash](<https://github.com/blamy11-z/hobbs/pull/73>): `withoutTrailingSlash` in sample/ufo/src/utils.ts, catches 1 break
- [Relative paths gain a leading slash](<https://github.com/blamy11-z/hobbs/pull/74>): `withoutBase` in sample/ufo/src/utils.ts, catches 1 break
- [URLs without queries stop returning unchanged](<https://github.com/blamy11-z/hobbs/pull/75>): `filterQuery` in sample/ufo/src/utils.ts, catches 1 break
- [Speed on plain strings drops](<https://github.com/blamy11-z/hobbs/pull/84>): `decode` in sample/cookie-es/src/cookie/parse.ts, catches 1 break
- [Digits stop returning undefined, becoming false](<https://github.com/blamy11-z/hobbs/pull/91>): `isUppercase` in sample/scule/src/index.ts, catches 1 break
- [Array inputs stop joining into one PascalCase string](<https://github.com/blamy11-z/hobbs/pull/92>): `pascalCase` in sample/scule/src/index.ts, catches 1 break
- [Array inputs silently return empty strings](<https://github.com/blamy11-z/hobbs/pull/93>): `kebabCase` in sample/scule/src/index.ts, catches 1 break
- [Array input silently returns an empty string](<https://github.com/blamy11-z/hobbs/pull/94>): `trainCase` in sample/scule/src/index.ts, catches 1 break
- [The explicit empty-string early return disappears from](<https://github.com/blamy11-z/hobbs/pull/98>): `normalize` in sample/pathe/src/\_path.ts, catches 1 break
- [A cyclic graph hangs getNodes forever](<https://github.com/blamy11-z/hobbs/pull/111>): `getNodes` in sample/pathe/src/\_glob.ts, catches 1 break
- [A subclass reads protected \_hooks and expects undefined](<https://github.com/blamy11-z/hobbs/pull/128>): `HookableCore.removeHook` in sample/hookable/src/hookable.ts, catches 1 break
- [Auth-less URLs stop returning an empty string](<https://github.com/blamy11-z/hobbs/pull/69>): `$URL.encodedAuth` in sample/ufo/src/url.ts, catches 1 break
- [CreateURL stops returning any URL object](<https://github.com/blamy11-z/hobbs/pull/71>): `createURL` in sample/ufo/src/url.ts, catches 1 break
- [Callers can no longer cancel the hook](<https://github.com/blamy11-z/hobbs/pull/117>): `Hookable.hookOnce` in sample/hookable/src/hookable.ts, catches 1 break
- [Synchronous hook callers lose their computed return values](<https://github.com/blamy11-z/hobbs/pull/122>): `Hookable.callHookWith` in sample/hookable/src/hookable.ts, catches 1 break
- [Repeated globs stop reusing cached RegExp objects](<https://github.com/blamy11-z/hobbs/pull/115>): `compileGlob` in sample/pathe/src/\_glob.ts, catches 1 break
- [Events keep logging after closing the debugger](<https://github.com/blamy11-z/hobbs/pull/136>): `createDebugger` in sample/hookable/src/debugger.ts, catches 1 break
- [Protocol-less URLs lose their bare path href](<https://github.com/blamy11-z/hobbs/pull/70>): `$URL.href` in sample/ufo/src/url.ts, catches 1 break
- [Non-script protocols get flagged as scripts](<https://github.com/blamy11-z/hobbs/pull/72>): `isScriptProtocol` in sample/ufo/src/utils.ts, catches 1 break
- [An object default swallows a non-object override](<https://github.com/blamy11-z/hobbs/pull/97>): `_defu` in sample/defu/src/defu.ts, catches 1 break
- [X../.. keeps x.. instead of resolving to empty](<https://github.com/blamy11-z/hobbs/pull/102>): `normalizeString` in sample/pathe/src/\_path.ts, catches 1 break
- ['./x' paths lose their '.' directory](<https://github.com/blamy11-z/hobbs/pull/105>): `parse` in sample/pathe/src/\_path.ts, catches 1 break
- [Malformed or trailing input gets silently accepted](<https://github.com/blamy11-z/hobbs/pull/109>): `parse` in sample/pathe/src/\_glob.ts, catches 1 break
- [A promise-returning hook call rejects unexpectedly](<https://github.com/blamy11-z/hobbs/pull/121>): `Hookable.callHookWith` in sample/hookable/src/hookable.ts, catches 1 break
- [Protocol-relative URLs stop being flagged correctly](<https://github.com/blamy11-z/hobbs/pull/65>): `parseURL` in sample/ufo/src/parse.ts, catches 1 break
- [Nothing: this mutant is behaviorally equivalent](<https://github.com/blamy11-z/hobbs/pull/89>): `valueSlice` in sample/cookie-es/src/\_utils.ts, catches 1 break
- [Column letters shift; A becomes C](<https://github.com/blamy11-z/hobbs/pull/112>): `int2alpha` in sample/pathe/src/\_glob.ts, catches 1 break
- [Equal bounds recurse until stack overflow](<https://github.com/blamy11-z/hobbs/pull/113>): `makeRangeInt` in sample/pathe/src/\_glob.ts, catches 1 break
- [Empty hook lists trigger needless createTask calls](<https://github.com/blamy11-z/hobbs/pull/131>): `serialTaskCaller` in sample/hookable/src/utils.ts, catches 1 break
- [No hooks exist: the undefined return vanishes](<https://github.com/blamy11-z/hobbs/pull/132>): `parallelTaskCaller` in sample/hookable/src/utils.ts, catches 1 break
- [A one-letter bare query flag disappears](<https://github.com/blamy11-z/hobbs/pull/78>): `resolveURL` in sample/ufo/src/utils.ts, catches 1 break
- [A second cookie loses its first character](<https://github.com/blamy11-z/hobbs/pull/85>): `splitSetCookieString` in sample/cookie-es/src/set-cookie/split.ts, catches 1 break
- [Adjacent commas stop splitting cookies](<https://github.com/blamy11-z/hobbs/pull/86>): `splitSetCookieString` in sample/cookie-es/src/set-cookie/split.ts, catches 1 break
- [Leading tabs survive valueSlice trimming](<https://github.com/blamy11-z/hobbs/pull/88>): `valueSlice` in sample/cookie-es/src/\_utils.ts, catches 1 break
- [The last argument gets silently ignored](<https://github.com/blamy11-z/hobbs/pull/101>): `resolve` in sample/pathe/src/\_path.ts, catches 1 break
- [A dot-named segment before '..' stops being removed](<https://github.com/blamy11-z/hobbs/pull/103>): `normalizeString` in sample/pathe/src/\_path.ts, catches 1 break
- [A/../. under allowAboveRoot wrongly returns '..'](<https://github.com/blamy11-z/hobbs/pull/104>): `normalizeString` in sample/pathe/src/\_path.ts, catches 1 break
- [A.txt's stem 'a' disappears entirely](<https://github.com/blamy11-z/hobbs/pull/108>): `filename` in sample/pathe/src/utils.ts, catches 1 break
- [Nothing observable changes at all](<https://github.com/blamy11-z/hobbs/pull/114>): top level in sample/pathe/src/\_glob.ts, catches 1 break
- [A neighboring hook silently stops firing](<https://github.com/blamy11-z/hobbs/pull/118>): `Hookable.removeHook` in sample/hookable/src/hookable.ts, catches 1 break
- [A long-lived hook keeps unregister closures alive](<https://github.com/blamy11-z/hobbs/pull/119>): `Hookable.addHooks` in sample/hookable/src/hookable.ts, catches 1 break
- [A repeated unsubscribe silently removes another hook](<https://github.com/blamy11-z/hobbs/pull/123>): `Hookable.beforeEach` in sample/hookable/src/hookable.ts, catches 1 break
- [Removing an unknown callback silently deletes another hook](<https://github.com/blamy11-z/hobbs/pull/127>): `HookableCore.removeHook` in sample/hookable/src/hookable.ts, catches 1 break

</details>

## Judged harmless

- I rattled 37 breaks and found nothing behind them that a test could care about. Disagree if you do.
- `valueSlice`, line 26: `min === max` becoming `false`
- `or`, line 116: `handler` becoming `false`
- `repeat`, line 136: `state.index === index` becoming `false`

<details>
<summary>Every break still missed (43)</summary>

| line | function | before | after |
| --- | --- | --- | --- |
| sample/cookie-es/src/\_utils.ts:26 | valueSlice | `min === max` | `false` |
| sample/cookie-es/src/\_utils.ts:34 | valueSlice | `<` | `<=` |
| sample/cookie-es/src/cookie/parse.ts:46 | parse | `>` | `>=` |
| sample/cookie-es/src/cookie/parse.ts:75 | parse | `<` | `<=` |
| sample/cookie-es/src/set-cookie/split.ts:34 | splitSetCookieString | `<` | `<=` |
| sample/cookie-es/src/set-cookie/split.ts:37 | splitSetCookieString | `<` | `<=` |
| sample/cookie-es/src/set-cookie/split.ts:59 | splitSetCookieString | `<` | `<=` |
| sample/cookie-es/src/set-cookie/split.ts:64 | splitSetCookieString | `<` | `<=` |
| sample/cookie-es/src/set-cookie/split.ts:81 | splitSetCookieString | `!` | removed |
| sample/destr/src/index.ts:46 | destr | `9` | `10` |
| sample/destr/src/index.ts:55 | destr | `undefined as T` | `undefined` |
| sample/pathe/src/\_glob.ts:50 | match | `false` | `undefined` |
| sample/pathe/src/\_glob.ts:64 | match | `target.flags.includes("y")` | `false` |
| sample/pathe/src/\_glob.ts:67 | match | `&&` | `\|\|` |
| sample/pathe/src/\_glob.ts:72 | match | `false` | `undefined` |
| sample/pathe/src/\_glob.ts:101 | and | `false` | `undefined` |
| sample/pathe/src/\_glob.ts:116 | or | `handler` | `false` |
| sample/pathe/src/\_glob.ts:117 | or | `_apply(state, length, handler);` | `;` |
| sample/pathe/src/\_glob.ts:122 | or | `false` | `undefined` |
| sample/pathe/src/\_glob.ts:135 | repeat | `1` | `2` |
| sample/pathe/src/\_glob.ts:136 | repeat | `state.index === index` | `false` |
| sample/pathe/src/\_glob.ts:141 | repeat | `false` | `undefined` |
| sample/pathe/src/\_glob.ts:228 | nodeSourceCached | `>` | `>=` |
| sample/pathe/src/\_glob.ts:236 | nodeSourceCached | `>` | `>=` |
| sample/pathe/src/\_glob.ts:454 | compileGlob | `_cache.delete(glob);` | `;` |
| sample/pathe/src/\_path.ts:108 | resolve | `-` | `+` |
| sample/pathe/src/\_path.ts:138 | resolve | `0` | `1` |
| sample/pathe/src/\_path.ts:150 | normalizeString | `0` | `1` |
| sample/pathe/src/\_path.ts:158 | normalizeString | `char === "/"` | `false` |
| sample/pathe/src/\_path.ts:173 | normalizeString | `>` | `>=` |
| sample/pathe/src/\_path.ts:177 | normalizeString | `0` | `1` |
| sample/pathe/src/\_path.ts:187 | normalizeString | `0` | `1` |
| sample/pathe/src/\_path.ts:194 | normalizeString | `0` | `1` |
| sample/pathe/src/\_path.ts:210 | normalizeString | `1` | `2` |
| sample/pathe/src/\_path.ts:274 | basename | `-` | `+` |
| sample/scule/src/index.ts:65 | splitByCase | `0` | `1` |
| sample/ufo/src/parse.ts:88 | parseURL | `0` | `1` |
| sample/ufo/src/query.ts:58 | parseQuery | `<` | `<=` |
| sample/ufo/src/query.ts:58 | parseQuery | `2` | `3` |
| sample/ufo/src/url.ts:96 | $URL.encodedAuth | `!this.auth` | `false` |
| sample/ufo/src/utils.ts:467 | joinRelativeURL | `!i \|\| i === "/"` | `false` |
| sample/ufo/src/utils.ts:467 | joinRelativeURL | `\|\|` | `&&` |
| sample/ufo/src/utils.ts:741 | withFragment | `hash === ""` | `false` |

</details>

Hobbs. I only add tests. Your code is as you left it.
