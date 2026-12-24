# Hand-off to Eligian: eligius 4.7.0, tweens, choreographies and Flip jumps

This document is for a session in the Eligian repository (`F:\projects\eligius\eligian`). It is self-contained: it says what changed in eligius 4.7.0, what breaks in Eligian, and which Eligian changes are suggested. Sections 1 to 7 are about tweens, section 8 about choreographies, section 9 about animated jumps. The eligius repository delivers only this document; it changes no Eligian file.

References into Eligian were taken on 2026-12-23 at commit `94bb010`. If a line moved, search for the quoted text.

eligius 4.7.0 is a minor release with breaking changes. The owner publishes it after a manual browser check; bump the pin only once it is on npm.

## 1. What eligius 4.7.0 adds

`animate` and `animateWithClass` run on the wall clock: they ignore pause and seek. 4.7.0 adds animations with [GSAP](https://gsap.com) that the **timeline position** drives, so pause, seek in either direction, loops, scroll and video all show the right picture.

- Operation `tween(from, to)`: a GSAP tween on the selected elements. Both arguments are objects with GSAP vars.
- Operation `loadGsap()`: no arguments; loads GSAP and waits, for init actions.
- Lint codes `E340`, `E341`, `E342`.
- Optional peer dependency `gsap` `^3.15.1`.
- Also: display frames no longer freeze while a navigation waits for a slow source.

The positional order `tween(from, to)` is public API from now on.

## 2. Breaking changes that affect Eligian

| Change in eligius | Where it hits Eligian | What to do |
|---|---|---|
| `tween` and `loadGsap` are new built-in operation names. | A host operation with one of those names is rejected without `override`. | Regenerate the operation metadata. A program whose host module exports one of them must rename it. |
| `IEngineServices` has two new required members, `getPosition()` and `onDispose(callback)`. | The hand-written services objects in `packages/language/src/compiler/__tests__/else-if.spec.ts` (near line 188) and `runtime-concatenation.spec.ts` (near line 68). | Add `getPosition: unused('getPosition'), onDispose: unused('onDispose'),`. |
| `ITimelineAction` has a new required member, `addRunCleanup(runId, cleanup)`. | Only hand-written timeline actions. Search for `ITimelineAction`. | Add it to any double. |

The eligius pin is in `package.json` and `packages/cli/package.json` (both `"eligius": "4.6.1"` on 2026-12-23).

## 3. The two operations

`tween` works only in the start operations of a timeline action, on the current selection:

```json
{"systemName": "selectElement", "operationData": {"selector": "#title"}},
{"systemName": "tween", "operationData": {
  "from": {"autoAlpha": 0, "y": 40, "duration": 0.6, "ease": "power2.out"}}}
```

- `from` only animates towards the authored style, `to` only away from it, both between them. With both, the timing keys (`duration`, `delay`, `ease`, `repeat`, `repeatDelay`, `yoyo`, `easeReverse`, `yoyoEase`, `stagger`, `keyframes`, `easeEach`) belong in `to`; one in `from` throws.
- **Leave an unused argument out of `operationData`.** `null` does not mean "not given": `from: null` throws "tween vars must be a plain object". A call that only has `to` must compile without a `from` key, so Eligian needs a way to skip the first positional argument.
- The clock is seconds since the action start. Without `duration` the tween fills the action; an open-ended action needs a `duration`. A list of `keyframes` of which at least one has a `duration` is not stretched: it lasts as long as its keyframes together (0.5 seconds for one without a `duration`), also in an open-ended action.
- Inside a percentage keyframe only `ease` is allowed as a timing key.
- The tween is reverted when the action ends, before the end operations. Do not compile exit animations into end operations.
- Property chains in `from` and `to` are resolved, also in nested objects.
- The vars are an allowlist: timing keys, GSAP's transform names, `autoAlpha`, camel-cased CSS properties, `--*` variables and `attr`. Callbacks, plugin keys and element members are refused. The table is in the eligius README, "Tween vars".
- Only one tween at a time writes a property of an element; the action with the earlier start wins and the conflict is reported. A shorthand (`margin`) and its longhands (`marginLeft`) are the same property.
- The operation is synchronous and never waits for GSAP.

```json
{"initActions": [{"id": "init-gsap", "name": "LoadGsap",
  "startOperations": [{"id": "i1", "systemName": "loadGsap", "operationData": {}}],
  "endOperations": []}]}
```

`loadGsap` never rejects: a missing GSAP is reported and the presentation plays without tweens.

## 4. Suggested Eligian changes

1. Bump the pin and regenerate the operation metadata. `tween(from, to)` and `loadGsap()` come from it, with their category `Animation`.
2. Add `getPosition` and `onDispose` to the two services doubles.
3. **Emit `loadGsap` in an init action when a program uses `tween`**, once, so a deep link does not first show elements without their tweens.
4. Add a `gsap-not-installed` check in `packages/cli/src/check/review.ts`, next to `lottie-web-not-installed` (`lottieInstalled`, `lottieNotInstalled`): report every operation that loads GSAP (`tween`, `loadGsap`) when no `node_modules/gsap/package.json` exists at or above the presentation, and say `npm install gsap`. Register the code wherever `lottie-web-not-installed` is listed (the code list, `promotion-evidence.ts`, the specs that enumerate the codes).
5. Wherever Eligian installs or bundles lottie-web for a presentation, handle `gsap` the same way.
6. **Do not filter `E340`, `E341` or `E342`**: leave them out of `LINT_RULES_CHECKED_BY_ELIGIAN` (`packages/language/src/compiler/eligius-lint.ts`) unless the validator reports the same problem at its source.
7. Regenerate the knowledge pages, and put the rules of section 3 and the licence text of section 6 where authors read about `tween`.

## 5. Lint codes

| Code | Meaning |
|---|---|
| `E340` | `tween` outside the start operations of a timeline action (in other actions it throws; in end operations it does nothing) |
| `E341` | a var in `from` or `to` that is certainly refused, a timing key in `from` next to a `to`, or a missing `duration` in an action without an end; the path goes down to the key |
| `E342` | `tween` with neither `from` nor `to` |

## 6. GSAP licence

A reading of the licence text, not legal advice.

- GSAP is not part of Eligius and is not open source. The application installs it under Webflow's ["Standard no charge" licence](https://gsap.com/standard-license), which allows commercial use including all plugins.
- That licence prohibits use, without written consent, in tools that let users build visual animations without code. A visual editor built on Eligius metadata that authors GSAP animations needs its own licence check.
- A standalone bundle made by Eligian's bundler is part of a website, which the licence permits.

Never copy GSAP source or files into the Eligian repository.

## 7. Known limitations in 4.7.0

- Plugins (`motionPath` and others) are not available through `tween`.
- A `from`-only or `to`-only tween reads the element's style when it is built. If that style depends on an element that another tween animates (an inherited `color`, `em` under a tweened `fontSize`), playing and seeking can differ. Give both `from` and `to`.

## 8. Host choreographies

A *choreography* is a host class whose `build` method returns a GSAP tween or timeline, for what `tween` cannot say in JSON. The host registers it by name under `choreographies` (`EligiusResourceImporter` and `createImporter`), and the new operation runs it:

```json
{"systemName": "selectElement", "operationData": {"selector": "#chart"}},
{"systemName": "runChoreography", "operationData": {
  "choreography": "ChartIntro", "options": {"color": "#224466"}}}
```

- The positional order `runChoreography(choreography, options)` is public API from now on.
- **Leave `options` out of `operationData` when it is not given.** `null` throws "options must be an object".
- Only in the start operations of a timeline action, on the current selection. Do not compile exit animations into end operations: everything is reverted when the action ends.
- Property chains in `options` are resolved, also in nested objects. `build` gets a frozen copy.
- After a `language-change` the engine builds every shown choreography and `tween` again, so Eligian needs nothing for texts that change size.
- A choreography counts as writing every property of all selected elements and everything inside them. A `tween` or another choreography there, in an action that runs at the same time, is a conflict: the action with the earlier start wins.

**Breaking:** `runChoreography` is a new built-in operation name. A host operation with that name is rejected without `override`. Choreography names share one namespace with the other registrations and cannot be a built-in name, also with `override`.

**Suggested Eligian changes**

1. Bump the pin and regenerate the operation metadata.
2. Add a host resource kind `choreography` that follows the `renderer` kind: the host declaration in the extensions import and its validation (`HostKind` in `packages/language/src/validators/extensions-validator.ts`, including the shared namespace and `host-name-clash`), the host module's registrations (`packages/cli/src/dev/host-module.ts`), the bundler's importer map (`packages/cli/src/bundler/runtime-bundler.ts`, next to `hostRenderers`), and the brief (`packages/cli/src/mcp/brief/adopt.ts`).
3. Pass the declared names to the linter as `customChoreographies`, next to `customRenderers` in `packages/language/src/compiler/eligius-lint.ts`. If the validator reports an unknown choreography name at its source, add `E321` to `LINT_RULES_CHECKED_BY_ELIGIAN` there, as `E320` is; otherwise leave it out of that list.
4. `runChoreography` loads GSAP: include it where section 4 says `tween` (emitting `loadGsap` in an init action, and `gsap-not-installed`).
5. `E340` now also reports `runChoreography` outside the start operations of a timeline action.
6. Regenerate the knowledge pages. The rules a host's `build` must follow are in the eligius README, "Choreographies: GSAP timelines in host code": no side effects, only the selected elements and their descendants, every created animation is part of the returned one, callbacks never fire, and no two tweens overlapping in time on one property.

## 9. Jump events and the Flip recipe

The jump events and the recipe break nothing in Eligian and need no change there. What Eligian must change to take 4.7.0 is in sections 2 and 8.

- **Engine events** `jumpStart(jump)` and `jumpEnd(jump, completed)` bracket every `seek()`, `navigate()` and timeline switch. They are host code API and are not forwarded to the eventbus, so a configuration cannot react to them.
- **Flip recipe**: `node_modules/eligius/src/recipes/gsap/flip-jumps.ts` morphs the elements marked with `data-flip-id` across navigations and timeline switches. It is a source file to copy, not an export. The eligius README, "Animated jumps with Flip", has the rules.
- **It needs host access to the engine.** `createFlipJumps({Flip}).connect(engine)` is called by the application that creates the engine. Eligian has to offer that access before Eligian users can flip.
- **`captureFlipState` and `playFlip` are host operations** (`flip.operations`), not built-ins. A program that uses them registers them in its host module, and the linter must get them in `customOperations`. Every operation between the two must be synchronous.

**Suggested Eligian changes** (only when authors should be able to flip)

1. Give a host module a way to run code with the engine after it is created, and call `connect(engine)` there, before `init()` when a deep link should morph. When tweens or choreographies measure flipped elements, also call `flip.finish()` on the eventbus event `language-change`.
2. Register `flip.operations` through the host module like other custom operations (`packages/cli/src/dev/host-module.ts`, `packages/cli/src/bundler/runtime-bundler.ts`).
3. Install or bundle `gsap` for such a program (`gsap/Flip` included), as for `tween` in section 4. The licence text of section 6 applies.
