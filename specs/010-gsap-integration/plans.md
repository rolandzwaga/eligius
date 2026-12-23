# 010 candidate plans

Written by two Opus planners on 2026-12-23 (gsap-integration workflow, design mode). Citations are file:line at commit 69fbf6be. Superseded by [roadmap.md](roadmap.md).

## Plan A: core-first

### Title

Plan A, core-first: one GsapController as a parameter target, a named lookup through `functions`, and Flip and ScrollTrigger as tested host recipes

### Angle

A: CORE-FIRST

### Pitch

Eligius already has a mechanism that makes a value follow the timeline position: a parameter target driven by `animateParameter`. The core gains one built-in controller, `GsapController`. It builds a paused GSAP timeline from JSON vars or from a host function, registers it as a target with the parameters `progress` and `time`, and reverts it on detach. One authoring rule makes it exact at every position: attach in the start operations of the action and remove in its end operations. Outside the action the element is untouched. Inside it, a deep link gives the same picture as playback, because every run starts from the reverted element (measured with GSAP 3.15.1). I2 needs no new registry, because host timelines are functions registered under the existing `functions` map. I5 needs exactly one engine change, a `switchStart` event, because nothing today fires before a cross-timeline jump tears the DOM down. I4 needs no engine change. Both ship as type-checked, unit-tested source recipes that host code copies, because only a real browser can prove them and both touch page-global GSAP state. In total: no new entry, importer option, lint code or operation. One new built-in name, one optional peer and one engine event.

### Goals

- I1 (engine code): a GSAP tween built from JSON vars whose state inside its action depends only on the engine position, under playback, pause, backward and forward seek, loop, scroll and video
- I1: the element returns to its pre-tween state when the action ends, whatever ended it (crossing, jump, stop, switch, destroy), and no tween, context or listener survives
- I2 (engine code, thin): host-built timelines selected by name from configuration and driven by the same controller, with names checked by the existing lint code E320
- I5 (documented host recipe plus one engine event): menu clicks, deep links, Back/Forward and other navigations morph the layout, on the same timeline and across timelines
- I4 (documented host recipe, no engine change): a ScrollTrigger position source with pinning, smoothing and snapping to route positions
- gsap stays an optional peer: applications without it build, load and type-check unchanged

### Non goals

- Everything the owner left out (I3): a GsapPositionSource, SplitText, an easing bridge, Observer or Draggable input, a reduced-motion policy
- A `tween` shorthand operation in this version (see open_decisions; it can be added later without changing anything here)
- A new package entry or npm package, a new importer map, a new lint code, a `providers` option on EligiusResourceImporter
- Built-in ScrollTrigger or Flip code: neither plugin is ever imported by src/index.ts or src/runtime.ts
- Two GSAP writers on one element at the same time: refused with an error, not arbitrated
- Flip on loop wraps, stop, keyboard steps, plain seek() calls and scroll jumps
- Exit animations of elements that end operations remove from the DOM
- ScrollTrigger inside an EngineFactory iframe window: the plugin is bound to the global window, so it is documented as unsupported

### Packaging

## Decision: built-in name in the core, GSAP loaded on demand (option A)

`GsapController` lives in `src/controllers/gsap-controller.ts` and is exported through the controllers barrel, so from `eligius` and `eligius/runtime`.

**Why not `eligius/gsap` or a separate package**
- The dynamic import already keeps GSAP out of bundles that do not use it. A separate entry saves only the size of a small controller, which `createImporter` users can drop anyway.
- Metadata, JSON schema, the lint built-in list, the fluent API and Eligian's registry are all generated from `src/controllers/*.ts` and `src/operation/*.ts`. A separate entry needs a second metadata channel for each of them.
- Eligian's bundler imports every non-host name from `eligius/runtime`, so a separate entry breaks it.
- The parts that are arguably optional (ScrollTrigger, Flip) are not shipped as package code at all in this plan.

Cost: `GsapController` becomes a reserved built-in name (Breaking registration).

## Files outside src/controllers
- `src/util/load-gsap.ts`: internal loader
- `src/util/gsap-vars.ts`: internal check and copy of vars
- `src/examples/gsap/*.ts`: the I4 and I5 recipes. They are inside `src`, so `tsc`, Biome, Oxlint and Vitest cover them. No entry imports them, so they never reach `dist`. The README links to them. They import from `@/index.ts`, which a host replaces with `eligius`.

## package.json
```json
"peerDependencies": {"gsap": "^3.15.1"},
"peerDependenciesMeta": {"gsap": {"optional": true}},
"devDependencies": {"gsap": "3.15.1"}
```
(merged into the existing objects). `exports`, `typesVersions` and `sideEffects` do not change. The peer entry is essential: tsdown bundles an imported package that is only a devDependency, which would copy GSAP into `dist`.

## tsdown.config.ts
`external: ['lottie-web', 'jquery', 'gsap', /^gsap\//]`. No new build.

## Loading and registering
```ts
let core: IGsapCore | undefined;
let loader: Promise<IGsapCore> | null = null;
export const getLoadedGsap = () => core;
export function loadGsap(): Promise<IGsapCore> {
  loader ??= import('gsap').then(
    module => (core = module.gsap as IGsapCore),
    (error: unknown) => {
      loader = null;
      throw new Error("GsapController requires the optional peer dependency 'gsap'. Install it with: npm install gsap", {cause: error});
    });
  return loader;
}
```
- Keep the `.then(ok, fail)` form: esbuild was tested and lets a missing optional package pass only when the rejection is handled.
- `getLoadedGsap()` lets every attach after the first be synchronous, so a jump has no gap.
- Eligius loads and registers **no plugin**. A host that wants MotionPath, CustomEase, Flip or ScrollTrigger imports it and calls `gsap.registerPlugin(...)` itself. With one installed `gsap` both sides get the same instance. A `window.gsap` script tag is not picked up; without a bundler the page needs an import map, as for lottie-web.

## Declarations
Public members use the structural types in `src/controllers/types.ts`. Data interfaces use `Record<string, unknown>`. A mirror spec checks the real types against the structural ones in `npm run typecheck`. I checked that `gsap`, `gsap/ScrollTrigger` and `gsap/Flip` resolve under NodeNext. `npm run check:types` runs without gsap installed, so it catches any type leak without a change.

## What no current spec catches
A static `import 'gsap'` would pass today. Increment 1.1 adds throwing mocks to the DOM-free specs and a published spec for `eligius` and `eligius/runtime`.

## Licence text for the README
- GSAP is not open source. It is free, including commercial use and all plugins, under Webflow's "Standard no charge" licence. Eligius neither bundles nor redistributes it; the application installs it and accepts its licence.
- The licence prohibits use, without written consent, in tools that let users build visual animations without code. A visual editor built on Eligius metadata that authors GSAP animations needs its own licence check.
- A standalone Eligian bundle inlines GSAP into the presentation. The licence text does not address redistribution, so whoever publishes such a bundle should check it. This is a reading of the text, not legal advice.

### Api design

## Verdict per idea

| Idea | Form | Engine change |
|---|---|---|
| I1 | Engine code: `GsapController` | none (registry and frame clock untouched) |
| I2 | Engine code: the `timeline` setting of `GsapController` | none |
| I5 | Recipe in `src/examples/gsap/` | one new engine event, `switchStart` |
| I4 | Recipe in `src/examples/gsap/` | none |

No operation is added or changed.

## I1 and I2: `GsapController`
Exported from `src/controllers/index.ts` (so `eligius` and `eligius/runtime`).

```ts
export interface IGsapControllerOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /**
   * The parameter target name, for animateParameter and setParameter.
   * @required
   */
  target: string;
  /**
   * End values and tween settings (duration, ease, stagger, keyframes...).
   * @type=ParameterType:object
   */
  toVars?: Record<string, unknown>;
  /**
   * Start values. Alone: a from() tween, settings included. With toVars: a fromTo().
   * @type=ParameterType:object
   */
  fromVars?: Record<string, unknown>;
  /** Name of a host function (registered under `functions`) that builds the timeline. */
  timeline?: string;
  /**
   * JSON data passed to that function.
   * @type=ParameterType:object
   */
  options?: Record<string, unknown>;
}

static readonly configurationKeys =
  ['target', 'toVars', 'fromVars', 'timeline', 'options'] as const; // public order
```
The interface is flat because the metadata generator drops inherited properties. `null` counts as absent, so Eligian can skip a positional setting.

**Parameters**
- `time`: seconds from the start of the tween, `totalTime(value, true)`. It holds at the end once the tween is over.
- `progress`: 0..1 over the whole tween, repeats and stagger included, `totalProgress(value, true)`. It throws for an infinite `repeat`; use `time` there.
- `suppressEvents` is always `true`, so GSAP callbacks and `.call()` never fire. Side effects belong in Eligius operations.
- A non-finite value throws.

**init** throws unless there is a `target`, at least one selected element, and either `toVars`/`fromVars` or `timeline`, not both.

**attach** (`Promise<void> | void`)
1. `beginAttach`. Throw when any selected element already has another attached GsapController: "one GsapController per element at a time; use keyframes, a host timeline or a wrapper element".
2. Register the target with `addParameterTarget`. A value that arrives while GSAP loads is kept, last one wins.
3. Continue synchronously when GSAP is loaded, else after `loadGsap()`, guarded by an attach generation as in LottieController.
4. Inside `gsap.context(..., scope)`, build a `gsap.timeline({paused: true})` holding one `to`/`from`/`fromTo` with `lazy: false, overwrite: false`, then call `totalTime(0, true)`. The wrapper makes `delay` count; a bare tween ignores it. The start state is on the element when attach returns.
5. Apply the pending value. On failure revert, detach and rethrow.

**detach**: remove the target, bump the generation, drop the animation reference, then `context.revert()`. Dropping the reference first matters: a reverted *timeline* still renders when driven.

### Vars rules (`src/util/gsap-vars.ts`)
`copyTweenVars(controllerName, vars)` returns a deep copy, because GSAP writes into vars. It throws, naming the key path, for:
- `__proto__`, `constructor`, `prototype` at any depth
- every key and value that `assertSafeAttribute` refuses, at any depth and for each array element: `on*` (GSAP callbacks and DOM handlers alike), `srcdoc`, `javascript:` URLs
- keys that write HTML: `innerHTML`, `outerHTML`, `text`, `scrambleText`
- keys that take control away from the engine: `scrollTrigger`, `paused`, `lazy`, `overwrite`, `immediateRender`, `modifiers`
- `random(` strings and `stagger.from: 'random'`: another picture after every rebuild

Selector text in vars resolves inside the engine root, because creation and first render run inside the context.

### Host timelines
```ts
export interface IGsapTimelineContext<TGsap = IGsapCore> {
  readonly gsap: TGsap;                       // the instance Eligius loaded
  readonly element: HTMLElement;              // first selected element, also the selector scope
  readonly elements: readonly HTMLElement[];
  readonly root: HTMLElement;                 // engine root
  readonly options: Record<string, unknown>;  // a fresh copy
}
export type TGsapTimelineFactory<TGsap = IGsapCore> =
  (context: IGsapTimelineContext<TGsap>) => IGsapAnimation;
```
A host that wants full types writes `TGsapTimelineFactory<typeof gsap>`.

- Lookup: `lookupNamedEntry('GsapController', name, n => services.getImport(n), 'timeline')`, then `checkShape('function', ...)`, then a check that the result has `totalTime`, `totalDuration`, `pause` and `revert`. An operation or a custom function named by mistake fails with "did not return a GSAP animation".
- Why `functions` and not a new map: the resolver already refuses function names as operations, both importers list them, and `ILintOptions.customFunctions` exists. What a new kind would add is telling a timeline factory from another function before it runs.
- `gsap.registerEffect` is not used: re-registering a name silently replaces it for the whole page.

### Structural types (`src/controllers/types.ts`)
`IGsapAnimation`, `IGsapTimeline`, `IGsapContext`, `IGsapCore`, `IGsapTimelineContext`, `TGsapTimelineFactory`.

## Lint
**E320** is extended, no new code: a literal `timeline` of a `GsapController` that is not in `customFunctions` is reported, with did-you-mean, only when that option is given. A property chain inside vars already gives W150.

## I5: the engine event
```ts
// EngineEvents in src/types.ts
/** A timeline switch is about to deactivate the current timeline; its DOM is still intact. */
switchStart: [uri: string, position: number, cause: 'navigate' | 'switch'];
```
Emitted in `_switchTimeline` after `_assertRouteReachable` and directly before `_switching = true` (src/eligius-engine.ts:1617-1629), followed by a second `_destroyed` check. It is not forwarded to the eventbus. A same-timeline navigation needs no new event: `routeChange` with cause `navigate` is emitted before `_reconcileActions` (1471-1472).

### Recipe `src/examples/gsap/flip-navigation.ts`
```ts
export function createFlipNavigation(options: {
  Flip: IFlipLike;
  selector?: string;                  // default '[data-flip-id]'
  vars?: Record<string, unknown>;     // Flip.from vars
}): {
  connect(engine: IEligiusEngine): () => void;
  operations: {captureFlip: TOperation<any, any>; playFlip: TOperation<any, any>};
};
```

## I4: recipe `src/examples/gsap/scroll-trigger-position-source.ts`
```ts
export function createScrollTriggerPositionSource(deps: {
  gsap: IGsapCore;
  ScrollTrigger: IScrollTriggerLike;
  getSnapPositions?: (timelineUri: string) => readonly number[];
}): new (config: IScrollTriggerPositionSourceConfig) => IPositionSource & ISeekable;

interface IScrollTriggerPositionSourceConfig {
  scroller: string;      // selector of the scrolling element
  duration: number;      // supplied by EngineFactory
  timelineUri?: string;  // for getSnapPositions
  pin?: string;          // selector of the pinned element
  smooth?: number;       // seconds, 0 = off
  snap?: boolean;        // snap to getSnapPositions, plus 0 and duration
}
```
The name is the host's choice in `providers`, for example `ScrollTriggerPositionSource`. It extends the exported `BasePositionSource`, implements `ISeekable` and deliberately has no `getFramePosition`. The closure solves what a built-in source could not: sources receive only their options and the duration, never routes or a window.

### Semantics

## The rule that makes I1 exact
`animateParameter` is a function of the position only *while its action is active*. A jump over an action never creates a binding, so a controller attached once in an init action keeps whatever value it last had: play to 10 s and the tween is at 1, deep link to 10 s and it is at 0. Therefore attach in the action's start operations and remove in its end operations. Inside the action every run is rebuilt from the reverted element; outside it the element is untouched. Removal also unregisters the target before the next frame, so the registry's release write (src/util/parameter-registry.ts:374-387) finds no target and cannot undo the revert.

An action whose final state must stay until the end of the timeline uses `end: -1`.

## I1 and I2 (a host timeline behaves the same)

| Moment | Engine does | GSAP is told | On screen | Released |
|---|---|---|---|---|
| Action start | runs start operations: attach, bind | build paused, `totalTime(0, true)` | start state at once, the value for the position in the next frame | nothing |
| Each frame while playing | registry writes in phase `update` | one `totalTime` or `totalProgress` | exact state for the position | nothing |
| Pause | dispatches to the exact position, `pause` frame | one write | exact paused state | nothing |
| Resume | `start` frame | one write | continues | nothing |
| Seek within the action | no start or end, `seek` frame | one write, forward or backward | state at the target | nothing |
| Seek into it | start operations, then a frame | build, then a write | same as playback | nothing |
| Seek over it | nothing for this action | nothing | untouched element | nothing |
| Seek out of it | end operations | `context.revert()` | pre-tween state | tween, context, target; binding in the next frame |
| Loop wrap | ends and restarts the action | revert, rebuild | start of the tween | the old run's tween |
| Loop wrap, open-ended action from 0 | action stays active | one write | state at the new position | nothing |
| Stop | ends active actions | revert | pre-tween state | everything of the action |
| switchTimeline | ends the old timeline's actions | revert | pre-tween state | same |
| Navigate, deep link | a seek or a switch | as those rows | as those rows | as those rows |
| Detach (element cleared) | detaches the controller | revert | pre-tween state | everything |
| Destroy | ends actions, then detaches controllers | revert | pre-tween state | everything; no frame needed |
| gsap missing | start operation fails, `error` event | nothing | untouched element | target name freed; the next attach retries |
| gsap still loading | attach pending; target keeps the last value | nothing | untouched, then the right state | an end during loading waits for the start operations, then detaches |
| Two engines | separate registries | separate contexts | independent | independent; the GSAP ticker is shared but unused |
| Iframe window | the iframe's frames | tween on a foreign element | worked in jsdom, unproven in browsers | same |

The first attach on a page can be a moment late while GSAP loads. A host avoids that with `import 'gsap'` in its own code.

## I5 (recipe)

| Moment | Engine does | GSAP is told | On screen | Released |
|---|---|---|---|---|
| Action start, frames, pause, resume | normal | nothing; a running flip plays on the wall clock | normal | nothing |
| Navigate, same timeline | `seekStart`, `routeChange(navigate)`, reconcile, frame | `Flip.getState` at `routeChange`; `Flip.from` in the first `overlay` frame | layout morphs from old to new | the state, in that frame |
| Navigate, other timeline (deep link, Back, menu) | `switchStart(navigate)`, teardown, `routeChange`, reconcile, frame | capture at `switchStart` | morph across timelines, matched by `data-flip-id` | same |
| Deep link at page load | same path as a navigation right after init | morphs from the layout at position 0 | short morph; a host connects after `init()` settles to avoid it | same |
| Seek (progress bar), loop, stop, switchTimeline | no `navigate` cause | nothing | snaps as today | nothing |
| Superseded navigation | a later navigation takes over | the first capture is kept | one morph, from what was visible | in the next delivered frame |
| Failed or cancelled jump | a frame without a `navigate` route change | nothing | no morph | state dropped in that frame |
| Navigation during a flip | captures again | `getState` finishes the running flip | next morph starts from mid-flight geometry | the old flip |
| Detach, destroy | `destroyed` | running flip to its end, then killed | final layout | state, listeners, frame handler |
| gsap missing or loading | not applicable: the host imports Flip itself | | | |
| Two engines | one `connect` each | selector queried inside `engine.engineRoot` | independent, but `data-flip-id` values should differ | independent |
| Iframe window | | | unproven | |

Why the first `overlay` frame: frames are held until `navigate()` settles, and `update` handlers have already written tweens and parameters by then, so Flip measures the real end state. At `seekComplete` it would not.

Limits: asynchronous start operations that finish later are not measured. Slow end operations and a video that must first start can paint the new layout before the morph. An element driven by a GsapController must not match the flip selector; put the tween on a child.

`captureFlip` and `playFlip` work around synchronous operations in one list. While a navigation capture is held, both do nothing, so one element never gets two flips.

## I4 (recipe)

| Moment | Source does | ScrollTrigger is told | On screen | Released |
|---|---|---|---|---|
| Activate | reports the current offset synchronously | nothing new; the trigger exists since `init` | actions at that offset | nothing |
| Scroll while active | `setPosition` from progress, or from the smoothed proxy | reads only | timeline follows | nothing |
| Pause | ignores updates; snap function returns its input | nothing | page can scroll, timeline holds | nothing |
| Resume | reports the current offset; the engine reconciles | nothing | jumps to the offset | nothing |
| Seek, navigate | scroll, `update()`, scrub tween to its end, then the exact position once | snap leaves the offset alone | exact target, no sweep | nothing |
| End, loop | boundary `end`; with loop 0, `start`, instant scroll to 0 | scroll 0 | restarts | nothing |
| Stop, switch | inactive, position 0; offset stays | nothing | as ScrollPositionSource | nothing |
| Destroy | | proxy tween killed, `trigger.kill(true)` | pin removed | this trigger; GSAP keeps some page-level listeners |
| Two engines | one trigger each | separate scrollers required | independent | independent |
| Iframe window | unsupported | global window | | |

### Configuration example

## Making gsap available (host)
```ts
import 'gsap'; // optional: loads it up front, so the first tween is not late
import {EligiusResourceImporter, EngineFactory} from 'eligius';

const factory = new EngineFactory(new EligiusResourceImporter(), window, {routeHistory: true});
const {engine, destroy} = factory.createEngine(config);
await engine.init();
await engine.start();
```
`npm install gsap` is enough for configuration-only use. A plugin such as MotionPath needs `gsap.registerPlugin(MotionPathPlugin)` in host code.

## I1: a position-bound tween on a timeline action
The title enters in 0.6 s, stays, and is restored at 7 s. `to` is the length of the action in seconds, so `time` runs at timeline speed.
```json
{
  "id": "ta-title", "name": "ShowTitle", "duration": {"start": 2, "end": 7},
  "startOperations": [
    {"id": "s1", "systemName": "selectElement", "operationData": {"selector": "#title"}},
    {"id": "s2", "systemName": "getControllerInstance", "operationData": {"systemName": "GsapController"}},
    {"id": "s3", "systemName": "addControllerToElement", "operationData": {
      "target": "titleIn",
      "fromVars": {"opacity": 0, "y": 40, "duration": 0.6, "ease": "back.out(1.7)"}}},
    {"id": "s4", "systemName": "animateParameter", "operationData": {
      "target": "titleIn", "parameter": "time", "from": 0, "to": 5}}
  ],
  "endOperations": [
    {"id": "e1", "systemName": "selectElement", "operationData": {"selector": "#title"}},
    {"id": "e2", "systemName": "removeControllerFromElement", "operationData": {"controllerName": "GsapController"}}
  ]
}
```
To stretch the tween over the whole action, use `"parameter": "progress", "from": 0, "to": 1`.

## I2: a host-registered timeline
```ts
import {gsap} from 'gsap';
import {EligiusResourceImporter, type TGsapTimelineFactory} from 'eligius';

const heroIntro: TGsapTimelineFactory<typeof gsap> = ({gsap, options}) =>
  gsap.timeline()
    .from('.word', {yPercent: 100, stagger: Number(options.stagger ?? 0.1)})
    .from('.rule', {scaleX: 0}, '<0.2');

const importer = new EligiusResourceImporter({functions: {heroIntro}});
```
The selectors resolve inside the selected element. In the action above, `s3` becomes:
```json
{"id": "s3", "systemName": "addControllerToElement", "operationData": {
  "target": "hero", "timeline": "heroIntro", "options": {"stagger": 0.08}}}
```
Lint with `lintConfiguration(config, {customFunctions: ['heroIntro']})`.

## I4: ScrollTrigger source with routes as snap points
```json
{
  "timelineProviderSettings": {
    "animation": {
      "positionSource": {
        "systemName": "ScrollTriggerPositionSource",
        "scroller": "#story", "pin": "#stage", "smooth": 0.4, "snap": true, "timelineUri": "main"
      },
      "containerProvider": {"systemName": "DomContainerProvider", "selector": "#stage"}
    }
  },
  "routes": [
    {"name": "intro", "timelineUri": "main", "position": 0},
    {"name": "chapter-2", "timelineUri": "main", "position": 12}
  ]
}
```
`EligiusResourceImporter` has no `providers` map, so the host either uses `createImporter({providers})` or wraps the default importer:
```ts
import {gsap} from 'gsap';
import {ScrollTrigger} from 'gsap/ScrollTrigger';
import {EligiusResourceImporter, EngineFactory, type IEligiusEngine, type IResourceImporter} from 'eligius';
import {createScrollTriggerPositionSource} from './scroll-trigger-position-source';

gsap.registerPlugin(ScrollTrigger);
let engine: IEligiusEngine | undefined;
const ScrollTriggerPositionSource = createScrollTriggerPositionSource({
  gsap, ScrollTrigger,
  getSnapPositions: uri =>
    (engine?.routes ?? []).filter(r => r.timelineUri === uri).map(r => r.position),
});

const builtIn = new EligiusResourceImporter();
const name = 'ScrollTriggerPositionSource';
const importer: IResourceImporter = {
  getOperationNames: () => builtIn.getOperationNames(),
  getControllerNames: () => builtIn.getControllerNames(),
  getProviderNames: () => [...builtIn.getProviderNames(), name],
  getFunctionNames: () => builtIn.getFunctionNames(),
  getRendererNames: () => builtIn.getRendererNames(),
  import: n => (n === name ? {[name]: ScrollTriggerPositionSource} : builtIn.import(n)),
};
engine = new EngineFactory(importer, window).createEngine(config).engine;
```

## I5: Flip around a route change
Elements that belong together carry the same id in both states:
```html
<img data-flip-id="planet" class="thumb" src="planet.png">
```
```ts
import {gsap} from 'gsap';
import {Flip} from 'gsap/Flip';
import {createFlipNavigation} from './flip-navigation';

gsap.registerPlugin(Flip);
const flip = createFlipNavigation({Flip, vars: {duration: 0.5, ease: 'power2.inOut', absolute: true}});
const importer = new EligiusResourceImporter({operations: flip.operations});
const {engine, destroy} = new EngineFactory(importer, window, {routeHistory: true}).createEngine(config);
const disconnect = flip.connect(engine);
```
The configuration only navigates, with `navigateToRoute` or a `NavigationController`. In one operation list:
```json
[
  {"id": "o1", "systemName": "captureFlip", "operationData": {}},
  {"id": "o2", "systemName": "selectElement", "operationData": {"selector": "#cards"}},
  {"id": "o3", "systemName": "toggleClass", "operationData": {"className": "grid"}},
  {"id": "o4", "systemName": "playFlip", "operationData": {}}
]
```

### Migration

**Existing configurations:** nothing changes. No operation, controller, setting or default is altered.

**CHANGELOG 4.7.0 (phase 1)**
- `### Breaking`: `GsapController` is a new built-in controller name. A host controller registered under it needs another name or `override: true`.
- `### Added`: the optional peer `gsap`, the structural types, and E320 for the `timeline` of a `GsapController` when `customFunctions` is given.

**CHANGELOG 4.8.0 (phase 2):** `### Added`: the engine event `switchStart`. It adds a key to `EngineEvents`, not a member to `IEligiusEngine`, so custom engines and test doubles still compile. An engine that does not emit it only loses cross-timeline flips.

Phase 3 changes no package code and needs no release.

**`animate` (jQuery) and `animateWithClass` stay exactly as they are.** They play on the wall clock and suit feedback on user input. The README gains one paragraph: use `GsapController` when the motion must follow pause, seek and scroll. Do not run either on an element while a GsapController drives it; GSAP caches transforms and overwrites other writers.

**Eligian hand-off (`specs/010-gsap-integration/eligian-handoff.md`)**
- Regenerate the registry from `eligius/metadata`. Positional order is `target, toVars, fromVars, timeline, options`; that order is public API. `null` skips a setting.
- No new operation and no new provider name.
- Generate the pair: attach plus `animateParameter` in the start operations, `selectElement` plus `removeControllerFromElement` in the end operations. Eligian knows the action's length, so it should fill in `to` for the `time` parameter itself.
- Host timelines are `function` extensions, a kind it already has. Pass their names as `customFunctions`; decide whether to filter E320 as is done today.
- Add a `gsap-not-installed` check next to `lottie-web-not-installed`, and mention that a standalone bundle inlines GSAP.
- Position sources are hard-coded by name there, so the ScrollTrigger recipe needs timeline syntax for a host provider. Optional, and only after phase 3 proves itself.

### Testing strategy

## Verified before planning
With gsap 3.15.1 and jsdom, in the scratchpad:
- The real package loads through a dynamic import in Vitest 5.1.2 with `pool: 'vmThreads'`, in two files in one worker. It renders `opacity` and `transform` and reverts them. No GSAP mock is needed, so `src/test/setup.ts` stays as it is.
- With `lazy: false` and `totalTime(0, true)` the start state is on the element synchronously.
- 60 forward steps and one direct jump gave identical values for an ease, an overshooting ease, keyframes and repeat with yoyo, when the element was reverted in between.
- `revert()` removed the inline values, also after a host function threw halfway.

## I1 and I2: the real gsap under jsdom
- Controller specs assert inline styles, not calls. `loadGsap` failure and slow loading use `vi.mock('gsap')` with a throwing or deferred factory in their own spec file.
- The integration spec runs a real `EligiusEngine` with `createManualPositionSource` and `createManualFrameScheduler`; frames are driven with `flush(time)`. The manual source has no boundary callback, so the loop test uses `RafPositionSource` as `frame-parameters.spec.ts` does.
- Leak check: `gsap.globalTimeline.getChildren()` is empty after detach, after 100 loop runs and after destroy.
- Use elements without a previous inline transform: jsdom's computed transform is not a matrix, and GSAP then ignores the tween silently.

## I5
- `switchStart` order and the recipe's capture, frame and release logic run in jsdom against the real engine.
- Flip is a fake (`src/test/fixtures/flip-factory.ts`): records `getState` and `from` with a snapshot of the DOM order at each call, and returns a fake animation. jsdom has no geometry, so nothing visual is asserted.

## I4
- A fake ScrollTrigger (`src/test/fixtures/scroll-trigger-factory.ts`): stores `create` vars, rounds `scroll(n)` to whole pixels, updates progress only on `update()`, runs `snapTo` on demand, and has a scrub tween that must be finished by `progress(1)`. These reproduce the behaviours measured in the research.
- The cases of `scroll-position-source.spec.ts` are repeated for the new source, plus one integration spec with routes and `RouteHistoryAdapter`.

## Guards
Throwing mocks for `gsap`, `gsap/ScrollTrigger` and `gsap/Flip` in the four DOM-free specs; a published spec that imports the main and runtime entries with the same mocks; the structural type mirror spec; `check:types` unchanged.

## Manual browser checklist
`specs/010-gsap-integration/browser-checklist.md` and `browser-check/index.html`, in Chrome, Firefox and Safari:
1. Tween with transform and opacity: play, pause, drag a progress bar both ways, deep link into the middle; compare with playback at the same position.
2. 100 tweened elements: scripting plus rendering per frame under 16 ms.
3. An engine in an iframe window: tween and revert.
4. Flip: menu click, Back, Forward, on one timeline and across two; a replaced element with the same `data-flip-id`; no flash of the new layout with a RAF source.
5. Flip during a running flip, and next to a tweened child.
6. ScrollTrigger: pin and unpin on destroy, resize, smoothing.
7. ScrollTrigger: `seek()` and `navigate()` to a non-route position stay there for two seconds with snap on; the URL is not rewritten by a sweep.
8. ScrollTrigger: touch momentum, browser scroll restoration on Back, a hidden tab.

### Phases

#### 1. GsapController: position-bound tweens and host timelines

**Goal:** I1 and I2 work from JSON with gsap as an optional peer, exact under every transport command; releasable as 4.7.0

**Estimate:** 4 days for one developer with an AI assistant

**Increments:** 

##### 1.1 Optional peer wiring and leak guards

**Idea:** shared

**Tier:** mechanical

**Description:** Add gsap 3.15.1 to devDependencies, ^3.15.1 to peerDependencies and optional: true to peerDependenciesMeta; update package-lock.json with the pinned npm. Add 'gsap' and /^gsap\// to `external` in tsdown.config.ts. Add vi.mock factories that throw for 'gsap', 'gsap/ScrollTrigger' and 'gsap/Flip' (one per specifier, copying the lottie-web ones) to the four DOM-free specs. Add a published spec that mocks the three to throw and imports 'eligius', 'eligius/runtime' and 'eligius/metadata'. No GSAP mock in src/test/setup.ts.

**Files:** 

- package.json
- package-lock.json
- tsdown.config.ts
- src/test/unit/lint/node-environment.spec.ts
- src/test/unit/configuration/api/node-environment.spec.ts
- src/test/unit/configuration-api.spec.ts
- src/test/published/lint-entry.spec.ts
- src/test/published/optional-gsap.spec.ts


**Tests:** 

- src/test/published/optional-gsap.spec.ts: given gsap that throws on import, when eligius and eligius/runtime are imported, then both load
- src/test/published/optional-gsap.spec.ts: given the built package, when the dist files are read, then none contains GSAP source
- src/test/unit/lint/node-environment.spec.ts: given gsap that throws on import, when a valid configuration is linted, then there are no diagnostics


**Exit criteria:** npm ci, build, typecheck, check:types, lint, test and test:published are green; check:types runs without gsap installed in its consumers

##### 1.2 Structural types and loader

**Idea:** I1

**Tier:** standard

**Description:** Add IGsapAnimation, IGsapTimeline, IGsapContext, IGsapCore, IGsapTimelineContext and TGsapTimelineFactory to src/controllers/types.ts, none importing gsap. Add src/util/load-gsap.ts (internal): loadGsap() caches the promise, clears it on failure and throws the install hint with cause, using import('gsap').then(ok, fail); getLoadedGsap() returns the instance once loaded. Add a mirror spec in the mould of lottie-structural-types.spec.ts, one direction only: the real types extend the structural ones.

**Files:** 

- src/controllers/types.ts
- src/util/load-gsap.ts
- src/test/unit/util/load-gsap.spec.ts
- src/test/unit/util/load-gsap-missing.spec.ts
- src/test/unit/controllers/gsap-structural-types.spec.ts


**Tests:** 

- load-gsap.spec.ts: given gsap is installed, when loadGsap resolves, then getLoadedGsap returns the same instance
- load-gsap.spec.ts: given two calls, when both resolve, then gsap was loaded once
- load-gsap-missing.spec.ts: given gsap cannot be imported, when loadGsap is called, then it rejects with the install hint and the cause
- load-gsap-missing.spec.ts: given a failed load, when loadGsap is called again, then it tries again
- gsap-structural-types.spec.ts: given the real gsap types, then they extend the structural types


**Exit criteria:** All gates green; the new types appear in dist/index.d.mts without a gsap import

##### 1.3 Vars check and copy

**Idea:** I1

**Tier:** standard

**Description:** src/util/gsap-vars.ts (internal): copyTweenVars(controllerName, vars) deep-copies plain data and walks every key at every depth, carrying the key down through arrays. Refuse __proto__, constructor and prototype; whatever assertSafeAttribute refuses for the key and each value; innerHTML, outerHTML, text and scrambleText; scrollTrigger, paused, lazy, overwrite, immediateRender and modifiers; strings containing 'random(' and stagger.from 'random'; functions. Messages start with the controller name and give the key path, for example toVars.keyframes[1].onComplete.

**Files:** 

- src/util/gsap-vars.ts
- src/test/unit/util/gsap-vars.spec.ts


**Tests:** 

- given nested vars with keyframes and stagger, when copied, then the result is equal and shares no object
- given a frozen vars object, when copied, then the copy is writable
- given a constructor key at depth two, when copied, then it throws with the key path
- given onComplete or attr.onclick, when copied, then it throws with the key path
- given href as an array holding a javascript: URL, when copied, then it throws
- given innerHTML or text, when copied, then it throws
- given scrollTrigger or paused, when copied, then it throws
- given a random( string, when copied, then it throws


**Exit criteria:** Every refused key has a test; no gsap or jquery import in the file

##### 1.4 GsapController with toVars and fromVars

**Idea:** I1

**Tier:** standard

**Description:** src/controllers/gsap-controller.ts in the mould of LottieController: static configurationKeys ['target','toVars','fromVars'] in interface order, init validation (null counts as absent, empty selection throws), target registered before loading, one pending {name, value}, attach generation, self-detach on failure. attach returns void when getLoadedGsap() has an instance. Build inside gsap.context with the engine root as scope: gsap.timeline({paused: true}) plus one to/from/fromTo with lazy: false and overwrite: false, then totalTime(0, true). Parameters time and progress call totalTime/totalProgress(value, true); progress throws when totalDuration() is 1e10 or more. attach throws when any selected element (each via .eq(i)) already carries another GsapController. detach drops the animation reference, then reverts the context. Export from the controllers barrel, run ctrls-metadata and regenerate the controllers README.

**Files:** 

- src/controllers/gsap-controller.ts
- src/controllers/index.ts
- src/controllers/README.md
- src/test/unit/controllers/GsapController.spec.ts
- src/test/unit/controllers/GsapController.loading.spec.ts


**Tests:** 

- GsapController.spec.ts: given fromVars, when attached with gsap loaded, then attach returns nothing and the start state is on the element
- given toVars, when time is set forward and then back, then the style equals the earlier value
- given a delay, when time is below it, then the start state is shown
- given a stagger over three elements, when progress is 0.5, then each element has its own value
- given an infinite repeat, when progress is set, then it throws and time still works
- given an element with an inline opacity, when detached, then that opacity is back
- given a detached controller, when its old target is driven, then the element does not change
- given a second GsapController on one of the elements, when attached, then it throws and its target name is free
- given neither vars nor a target, when init runs, then it throws
- GsapController.loading.spec.ts: given gsap is still loading, when two values arrive, then only the last is applied
- given gsap is still loading, when detached, then no tween is created
- given gsap cannot be loaded, when attached, then it rejects and the target name can be used again


**Exit criteria:** configuration-keys and lint conformance specs are green; gsap.globalTimeline.getChildren() is empty after each spec

##### 1.5 Exactness through the real engine

**Idea:** I1

**Tier:** standard

**Description:** An integration spec with a real engine, a manual position source and the manual frame scheduler (RafPositionSource for the loop) running the documented pattern: attach plus animateParameter in the start operations, removeControllerFromElement in the end operations. Compare the inline style after playback with the style after a direct seek at the same position. Fix whatever this shows inside GsapController only; when it shows an engine or registry fault, stop and report.

**Files:** 

- src/test/integration/gsap-tweens.spec.ts
- src/controllers/gsap-controller.ts


**Tests:** 

- given playback to 3.2 s and a direct seek to 3.2 s, then the element has the same style
- given a seek backward inside the action, then the style is that of the earlier position
- given a seek out of the action, when the next frame is delivered, then the element is still in its pre-tween state
- given a pause between two ticks, then the style belongs to the exact paused position
- given a looping timeline, when it wraps 100 times, then at most one tween exists
- given stop, switchTimeline or destroy during the action, then the element is reverted and no tween is left
- given two adjacent actions tweening one element, when the boundary is crossed in both directions, then neither throws
- given two engines with the same target name, then each drives its own element


**Exit criteria:** All transport rows of the I1 semantics table that jsdom can show have a passing test

##### 1.6 Host timelines by name

**Idea:** I2

**Tier:** standard

**Description:** Add timeline and options after fromVars to the data interface and configurationKeys. init rejects timeline together with vars. Look the name up with lookupNamedEntry('GsapController', name, getImport, 'timeline'), check it with checkShape('function'), call it inside gsap.context scoped to the first selected element with {gsap, element, elements, root, options}, options deep-copied per attach. The result must have totalTime, totalDuration, pause and revert; then pause() and totalTime(0, true). When the function throws, revert the context, detach and rethrow with the name. Regenerate metadata and the controllers README.

**Files:** 

- src/controllers/gsap-controller.ts
- src/controllers/README.md
- src/test/unit/controllers/GsapController.timeline.spec.ts
- src/test/integration/custom-registrations.spec.ts


**Tests:** 

- given a registered function, when attached, then its timeline is paused at 0 and follows time
- given an unpaused timeline, when 80 ms pass without a frame, then nothing moved
- given selector text in the function, then it matches only inside the selected element
- given an unknown name, when attached, then it throws with a did-you-mean hint
- given a function that returns nothing, when attached, then the error says it did not return a GSAP animation
- given a function that throws after creating a tween, when attached, then the element is reverted
- given a timeline with .call(), when scrubbed, then the callback never runs
- custom-registrations.spec.ts: given functions {heroIntro}, when the action runs in an engine, then the host timeline follows the position


**Exit criteria:** configurationKeys equals the generated metadata order target, toVars, fromVars, timeline, options

##### 1.7 E320 for host timeline names

**Idea:** I2

**Tier:** standard

**Description:** In src/lint/rules.ts, when the last literal getControllerInstance is GsapController and customFunctions was given, report E320 for a literal timeline outside that list, with did-you-mean and the path of operationData.timeline. Add customFunctions to the rule context in lint-configuration.ts as customRenderers is. Skip property chains. Update the E320 text in types.ts and the lint TypeDoc. Vars are not linted.

**Files:** 

- src/lint/rules.ts
- src/lint/lint-configuration.ts
- src/lint/types.ts
- src/test/unit/lint/lint-configuration.spec.ts


**Tests:** 

- given customFunctions [heroIntro] and timeline heroInto, when linted, then E320 is reported at timeline and suggests heroIntro
- given no customFunctions option, when linted, then there is no E320
- given a property chain as timeline, when linted, then there is no E320
- given a host controller with a timeline setting, when linted, then there is no E320


**Exit criteria:** Seeded corpus, conformance and resolver parity specs are green

##### 1.8 Documentation, browser page and Eligian hand-off

**Idea:** shared

**Tier:** mechanical

**Description:** README section 'GSAP animations': installation, the licence text, the attach-and-remove pattern and why an init-action controller is not exact, time against progress, refused vars, one controller per element, host timelines, iframe note, comparison with animate and animateWithClass. CHANGELOG 4.7.0 with the Breaking name; version bump; CLAUDE.md (peer list, controller list, E320, structure). Create the browser page for checklist items 1 to 3 with an import map to node_modules/gsap, and the hand-off document.

**Files:** 

- README.md
- CHANGELOG.md
- CLAUDE.md
- package.json
- package-lock.json
- specs/010-gsap-integration/browser-checklist.md
- specs/010-gsap-integration/browser-check/index.html
- specs/010-gsap-integration/eligian-handoff.md


**Tests:** 

- No new spec; the README JSON of the tween example is the fixture of gsap-tweens.spec.ts


**Exit criteria:** Checklist items 1 to 3 are run by hand and their results recorded; all gates green


#### 2. Flip around navigations

**Goal:** I5 as a tested recipe that covers same-timeline and cross-timeline navigations, with the one engine event it needs; releasable as 4.8.0

**Estimate:** 2.5 days for one developer with an AI assistant

**Increments:** 

##### 2.1 Engine event switchStart

**Idea:** I5

**Tier:** hard

**Description:** Add switchStart: [uri, position, cause: 'navigate' | 'switch'] to EngineEvents. Emit it in _switchTimeline after _prepareProvider and _assertRouteReachable, directly before _switching = true, and return when the engine was destroyed by a listener. Do not forward it to the eventbus. Nothing else in the transport order changes.

**Files:** 

- src/types.ts
- src/eligius-engine.ts
- src/test/unit/eligius-engine-switch-start.spec.ts


**Tests:** 

- given a navigation to another timeline, when it runs, then switchStart comes before the first end operation and timelineChange after the last
- given switchTimeline, then the cause is switch
- given a route beyond the new source's duration, when navigating, then switchStart is not emitted
- given a source that fails to initialise, then switchStart is not emitted
- given a switch to the current timeline, then switchStart is not emitted
- given a listener that destroys the engine, then the switch stops and nothing throws
- given a listener that throws, then the switch completes


**Exit criteria:** All existing engine, navigation and route-history specs pass unchanged

##### 2.2 Recipe: flip on navigation

**Idea:** I5

**Tier:** hard

**Description:** src/examples/gsap/flip-navigation.ts with createFlipNavigation({Flip, selector, vars}). connect(engine) captures at switchStart with cause navigate, and at routeChange with cause navigate when nothing is captured yet. A capture queries the selector inside engine.engineRoot and subscribes one onFrame handler in phase overlay. The first delivered frame removes the handler and calls Flip.from(state, {...vars, targets: the selector queried again}) when a navigate route change was seen, else drops the state. An existing capture is kept, never replaced. The returned function and the destroyed event remove listeners and the frame handler, drop the state and finish then kill a running flip. Add the fake Flip fixture.

**Files:** 

- src/examples/gsap/flip-navigation.ts
- src/test/fixtures/flip-factory.ts
- src/test/unit/examples/flip-navigation.spec.ts
- src/test/integration/gsap-flip-navigation.spec.ts


**Tests:** 

- given a same-timeline navigation, then the capture sees the old DOM and the flip the new DOM
- given a cross-timeline navigation, then the capture is made before the old end operations
- given an animateParameter that starts at the target, when the flip runs, then its first value was already written
- given a seek, then nothing is captured
- given a second navigation before the first settled, then one flip runs from the first capture
- given a navigation that fails after switchStart, then the state is dropped in the next frame
- given destroy while a capture is held, then no flip runs and no listener is left
- given no matching elements, then Flip is not called


**Exit criteria:** Runs against the real engine with the manual frame scheduler; the recipe imports nothing from gsap

##### 2.3 Recipe: captureFlip and playFlip

**Idea:** I5

**Tier:** standard

**Description:** Add the two host operations to the same factory. captureFlip puts the state in the operation data under flipState; playFlip removes it and calls Flip.from with the selector queried again. Both do nothing while a navigation capture is held. The TypeDoc says that every operation between them must be synchronous.

**Files:** 

- src/examples/gsap/flip-navigation.ts
- src/test/unit/examples/flip-operations.spec.ts


**Tests:** 

- given captureFlip, toggleClass and playFlip, when the list runs, then the flip starts from the old layout and flipState is gone
- given playFlip without captureFlip, then it does nothing
- given a held navigation capture, when the list runs, then neither operation calls Flip


**Exit criteria:** The operations register through EligiusResourceImporter({operations}) without override

##### 2.4 Flip documentation and browser check

**Idea:** I5

**Tier:** mechanical

**Description:** README section on the recipe with its limits: asynchronous operations, video activation, no tweened element in the selector, no exit animations, deep link at page load. CHANGELOG 4.8.0, CLAUDE.md (event, src/examples), hand-off update. Add a Flip variant to the browser page: transform the recipe with esbuild (already installed through tsx) with @/index.ts external, and map that name to dist/index.mjs in the import map.

**Files:** 

- README.md
- CHANGELOG.md
- CLAUDE.md
- package.json
- package-lock.json
- specs/010-gsap-integration/browser-checklist.md
- specs/010-gsap-integration/browser-check/index.html
- specs/010-gsap-integration/eligian-handoff.md


**Tests:** 

- No new spec; checklist items 4 and 5


**Exit criteria:** Checklist items 4 and 5 pass in Chrome, Firefox and Safari, or the failing case is documented as a limit


#### 3. ScrollTrigger position source recipe

**Goal:** I4 as a tested recipe without engine changes; smoothing and snapping are kept only when the browser check passes

**Estimate:** 3 days for one developer with an AI assistant

**Increments:** 

##### 3.1 Recipe: source without smoothing or snapping

**Idea:** I4

**Tier:** hard

**Description:** src/examples/gsap/scroll-trigger-position-source.ts: createScrollTriggerPositionSource(deps) returns a class extending BasePositionSource and implementing ISeekable. doInit resolves the scroller (rejects with 'Element not found') and creates one trigger with start 0 and end as a function returning the scrollable height; it lives until doDestroy, which kills it with revert. onUpdate reports only while active. seek clamps, scrolls, calls update() with reporting suppressed, remembers {scroll offset, exact position} and calls setPosition with the exact value in every state. startTicking reports the current offset synchronously. Port boundary and loop handling from ScrollPositionSource. Do not implement getFramePosition. Add the fake ScrollTrigger fixture.

**Files:** 

- src/examples/gsap/scroll-trigger-position-source.ts
- src/test/fixtures/scroll-trigger-factory.ts
- src/test/unit/examples/scroll-trigger-position-source.spec.ts


**Tests:** 

- given a seek to 3.3333 s, when the scroll offset is rounded, then the position stays exactly 3.3333
- given a seek while inactive, when activated, then the first position is the target
- given the same seek twice, then the second changes nothing
- given a suspended source, when the user scrolls, then nothing is emitted
- given the bottom is reached, then end is emitted once
- given loop, when the end is reached, then end, position 0 and start follow in that order
- given no scrollable height, then the position is 0 and a seek still reports its target
- given destroy, then the trigger is killed with revert and later calls do nothing


**Exit criteria:** Every behaviour covered by scroll-position-source.spec.ts has a counterpart

##### 3.2 Recipe: smoothing and route snapping

**Idea:** I4

**Tier:** hard

**Description:** smooth: give the trigger a paused proxy tween (p 0 to 1, ease none) with scrub: smooth and report from the proxy. seek finishes the scrub tween with getTween()?.progress(1) and a snap in progress with getTween(true)?.kill() while reporting is suppressed, then reports the exact target once. snap: a snapTo function that returns its input unless the source is active and the last scroll was the user's; otherwise the nearest of 0, duration and getSnapPositions(timelineUri), as progress, read at call time.

**Files:** 

- src/examples/gsap/scroll-trigger-position-source.ts
- src/test/fixtures/scroll-trigger-factory.ts
- src/test/unit/examples/scroll-trigger-smoothing.spec.ts


**Tests:** 

- given smoothing in progress, when seek is called, then only the target position is emitted
- given a seek to a position between two snap points, when snap is evaluated, then it returns the current progress
- given a user scroll after a seek, when snap is evaluated, then it returns the nearest route
- given a suspended source, when snap is evaluated, then it returns its input
- given routes that do not include the end, then the end can still be reached
- given destroy while smoothing, then the proxy tween is killed


**Exit criteria:** Specs green with a fake that rounds offsets and updates progress only on update()

##### 3.3 Pinning, importer wrapper and routes integration

**Idea:** I4

**Tier:** standard

**Description:** Pass pin to the trigger (selector resolved in the scroller, an error when it matches nothing). Integration spec with a real engine, the importer wrapper from the README, routes and routeHistory: the wrapper resolves the provider name, a deep link lands on the exact route position, and navigations never write an intermediate route to the URL.

**Files:** 

- src/examples/gsap/scroll-trigger-position-source.ts
- src/test/unit/examples/scroll-trigger-position-source.spec.ts
- src/test/integration/gsap-scroll-trigger.spec.ts


**Tests:** 

- given the wrapped importer, when an engine is created, then the source is constructed with its options and the duration
- given a navigation across three routes with smoothing on, then one routeChange is emitted and one history entry written
- given a pin selector that matches nothing, when init runs, then it rejects and names the selector
- given engine.destroy, then the trigger is killed


**Exit criteria:** No file outside src/examples and src/test changed

##### 3.4 Browser check and documentation

**Idea:** I4

**Tier:** mechanical

**Description:** Add a scroll variant to the browser page and run checklist items 6 to 8. Remove smooth or snap from the recipe and README when its item fails and has no small fix. README section: when plain ScrollPositionSource with CSS position: sticky is enough, the importer wrapper, one scroller per engine, no iframe window, page-level listeners that GSAP keeps. Update CLAUDE.md and the hand-off.

**Files:** 

- README.md
- CLAUDE.md
- CHANGELOG.md
- specs/010-gsap-integration/browser-checklist.md
- specs/010-gsap-integration/browser-check/index.html
- specs/010-gsap-integration/eligian-handoff.md


**Tests:** 

- No new spec; checklist items 6 to 8


**Exit criteria:** Items 6 to 8 are recorded for Chrome, Firefox and Safari, and the README claims only what passed


### Risks

- Verbosity: one tween needs four start operations and two end operations, and the `to` of the `time` parameter repeats the action's length. A wrong length is silent. Eligian can generate it; hand-written JSON cannot.
- An author who attaches the controller in an init action gets a tween that is not exact after a jump over its action. Only the documentation prevents this.
- Forgetting the end operation leaves the tween on the element; the next run then fails with 'already registered'. It fails visibly, but only on the second run.
- Rebuilding on every run costs about 6 ms per 100 elements in jsdom. A jump that enters several large staggered actions at once may exceed a frame in a browser; that is unmeasured.
- The first tween on a page can appear late while GSAP loads, unless the host imports gsap up front.
- The vars check is a list of refusals. A host-registered plugin that writes HTML under another key is not covered.
- Invalid vars and wrong ease names are not reported at resolve time: refused keys fail when the action starts, with the action and operation named but no JSON path, and GSAP accepts unknown ease names silently.
- Host timelines and custom functions share one map, so the linter accepts any custom function as a timeline name; the mistake shows at run time.
- Flip can flash the new layout when end operations are slow or a video source has to start first. The engine offers no fix without holding the DOM changes.
- The ScrollTrigger behaviour around programmatic scrolling with snap and scrub is only known from jsdom with stubbed metrics. Phase 3 may end with a source that only pins.
- Recipes are copied, so a host does not receive later fixes automatically.
- Iframe windows are unproven for tweens and Flip in real browsers, and unsupported for ScrollTrigger.

### Open decisions

- The `tween` shorthand from the owner's sketch is left out, because GsapController plus animateParameter already does the work and Eligian can generate the pattern. If hand-written JSON matters, add it after phase 1: `tween` in the start operations creates a GsapController with a generated target name and binds `time` over the action's length, and an end operation finds it through a WeakMap keyed by the action object, which is the same object in start and end operations. About one day, two new built-in names, no registry change. Recommendation: decide after writing the first real presentation.
- H2 is overturned as worded. The registry's run binding alone does not restore the element: its release write comes after the end operations. Removing the controller in the end operations does. This plan therefore changes no registry code. Confirm that 'restored after the action' is the wanted resting state rather than 'keeps its end state'.
- Should two GsapControllers on one element be an error, as planned? Measured reverts in either order leave wrong values, and removeControllerFromElement removes the first by name. The alternative is a documented warning.
- I2 uses the existing `functions` map instead of a `renderers`-like registry. A dedicated map would let the linter and resolver tell timelines from other functions, for about one more day and one more Eligian extension kind. Recommendation: start with `functions`.
- Is `switchStart` acceptable as a public engine event? Without it, I5 covers same-timeline navigations only.
- Flip runs on navigations only, not on seek(), so a dragged progress bar does not flip. Confirm.
- Are copied recipes in src/examples enough for I4 and I5, or should Eligian users get them as built-ins? Recommendation: decide after the browser checks. A built-in ScrollTrigger source would also need an engine hook to receive its route positions.
- Should `random()` values be refused, as planned, or allowed with a note that the picture changes after every rebuild?
- GSAP callbacks and .call() never fire under this design. Confirm that no host timeline needs them.
- The peer range: ^3.15.1 is proposed, while jquery and lottie-web are pinned exactly.
- Licence: the owner should confirm the README wording, and check the licence for standalone Eligian bundles that inline GSAP.

## Plan B: complete resource pack

### Title

GSAP for Eligius: a complete, position-exact resource pack (plan B)

### Angle

B: COMPLETE RESOURCE PACK. I1, I2, I4 and I5 as one first-class system behind one packaging choice (built-in names, GSAP loaded on demand). I1 is usable on its own after phase 1.

### Pitch

Eligius stays the clock and GSAP becomes its best animation library. A `tween` operation in a timeline action builds a paused GSAP tween from JSON whose clock is `position - action.start`, in timeline seconds. It lives exactly as long as its action and is reverted synchronously when the action ends, so every seek, pause, loop, scroll or deep link shows the picture that belongs to that position. Two tweens may overlap on one element: a small per-engine scrub registry unwinds and rebuilds them in a fixed order, which I checked against gsap 3.15.1. The same registry runs host-written choreographies registered by name on the importer (`runChoreography`), and a longer-lived `GsapController` driven by `animateParameter`. A matched jump bracket in the engine lets a `FlipController` morph the layout across seeks, navigations and timeline switches. A `ScrollTriggerPositionSource` adds pinning, smoothing and snapping to routes while keeping exact seeks. GSAP is an optional peer loaded with `import()` on first use. It never reaches the DOM-free entries, the dist bundles or the published declarations.

### Goals

- Same position, same picture: a tween's output depends only on the timeline position and the set of active actions, not on whether that position was reached by playback, seek, loop or deep link.
- I1 as engine code, usable after phase 1: operations `tween`, `revertTweens`, `loadGsap`, with automatic revert when the action run ends.
- I2 as engine code: a `choreographies` map on both importers, the `runChoreography` operation, a `GsapController` for longer-lived animations, and lint rule E321.
- I5 as engine code: a matched jump bracket in the engine, a `FlipController`, and the pair `captureFlipState` / `playFlip`.
- I4 as engine code behind a browser go/no-go gate: `ScrollTriggerPositionSource` with pin, smoothing and snap to route positions, and exact idempotent seeks.
- GSAP is an optional peer: hosts without it still build, type-check and lint. Guard specs fail on any static import.
- JSON vars are checked against an allowlist before GSAP sees them, and every rebuild gets a fresh copy.
- Everything is released on action end, detach and destroy, also after a partial attach. No GSAP tween outlives its engine.
- README, CLAUDE.md, CHANGELOG, a manual browser checklist with a check page, and a self-contained Eligian hand-off.

### Non goals

- I3, a GSAP timeline as master clock. A later version would need an IFramePositionSource around a GSAP timeline.
- SplitText subtitles and labels, an easing bridge for animateParameter, an Observer step source, a Draggable scrubber and a reduced-motion policy.
- Keeping a tween's end state after its action ends (`onEnd: 'keep'`). It would break 'same position, same picture', because a seek past the action never runs it. Recipe instead: let the action cover the whole period the effect is visible and give the tween its own `duration`.
- A JSON timeline language (a list of steps with position parameters). Keyframes cover the simple cases, choreographies the rest.
- `gsap.registerEffect`. It is page-global, and registering a name again silently replaces it.
- Flip on loop wraps, stop, keyboard steps and scroll jumps, and exit animations for elements that end operations removed.
- ScrollTrigger inside an iframe window. It is refused with a clear error.
- Changing `animate` and `animateWithClass`, or the binding rules of the parameter registry.

### Packaging

## Decision: built-in names in the core, GSAP loaded on demand (option A)

**Why not a separate entry or package**

| | A: built-in names | B: `eligius/gsap` entry | C: separate package |
|---|---|---|---|
| Linter, JSON schema, fluent API, READMEs | Automatic: all read the generated metadata of `src/operation` and `src/controllers` | Needs a second metadata channel. The schema's `oneOf` rejects custom operations | As B |
| Eligian | Regenerates metadata. Its bundler imports every non-host name from `eligius/runtime` | Bundler must learn a second entry | Bundler must learn a second package |
| Engine hooks (run cleanup, jump bracket, route positions) | In place | Still have to land in the core | Still have to land in the core |
| Bundle cost for hosts without GSAP | Only our glue code. `eligius/runtime` tree-shakes it | Slightly less | Slightly less |

The dynamic import already keeps GSAP's bytes out, so B and C buy almost nothing. The price of A is that each new name is a Breaking registration (W4 accepts that).

**Where the code lives**

| Part | File | Exported from |
|---|---|---|
| Structural GSAP types, choreography types | `src/util/gsap/types.ts` | `src/index.ts`, `src/runtime.ts` (type-only) |
| Loader | `src/util/gsap/gsap-loader.ts` | internal |
| Vars checker (DOM-free, shared with lint) | `src/util/gsap/tween-vars.ts` | internal |
| Layer builders (tween, choreography) | `src/util/gsap/scrub-layer.ts` | internal |
| Flip runner | `src/util/gsap/flip-runner.ts` | internal |
| Scrub registry (DOM-free, no GSAP import, not even dynamic) | `src/util/scrub-registry.ts` | internal class. Its interfaces are in `src/types.ts` |
| Operations | `src/operation/{tween,revert-tweens,load-gsap,run-choreography,capture-flip-state,play-flip}.ts` | `src/operation/index.ts` |
| Controllers | `src/controllers/{gsap-controller,flip-controller}.ts` | `src/controllers/index.ts` |
| Position source | `src/timelineproviders/position-sources/scroll-trigger-position-source.ts` | `src/timelineproviders/index.ts` |

Never export a helper from the operation, controller or provider barrels: every export there becomes a built-in name. `src/engine-services.ts` is reachable from the linter, so it may import `scrub-registry.ts` but never the loader.

**package.json**

- `peerDependencies`: `"gsap": "^3.15.1"`
- `peerDependenciesMeta`: `"gsap": {"optional": true}`
- `devDependencies`: `"gsap": "3.15.1"` (exact, like the others)
- `exports`, `typesVersions`, `sideEffects: false`: unchanged

A devDependency alone would be bundled into dist by tsdown. The peer entry prevents that, and the externals below make it explicit.

**tsdown.config.ts**: `external: ['lottie-web', 'jquery', 'gsap', /^gsap\//]`. Still four builds.

**Loading and registering**

```ts
// src/util/gsap/gsap-loader.ts (shape)
import('gsap').then(module => module.gsap ?? module.default, error => {
  core = null; // a failed load is not cached
  throw new Error("GSAP is an optional peer dependency. Install it with: npm install gsap", {cause: error});
});
```

- Always the `.then(ok, fail)` form. esbuild fails the build on a bare `import()` of a missing package.
- `loadGsap()` returns a promise. `getLoadedGsap()` returns the instance synchronously, or undefined. Operations use the synchronous path once GSAP is loaded, so they add no microtask to a start list.
- `loadGsapPlugin('Flip' | 'ScrollTrigger' | 'MotionPathPlugin')` has one literal `import('gsap/<name>')` per plugin, then calls `gsap.registerPlugin`. Each plugin is cached separately.
- Plain Node: importing does not throw, using it does. Nothing loads GSAP before an engine runs.

**Declarations.** Public members use the structural copies in `src/util/gsap/types.ts`. A spec assigns the real types to them in `npm run typecheck`. I verified the copies below against 3.15.1 with TypeScript, NodeNext, `skipLibCheck: false`, including a host class typed with the real `typeof gsap`. Operation and controller data interfaces type vars as `Record<string, unknown>` and never name a GSAP type, because metadata, lint and configuration-api import those interfaces.

**Guards against a leak**

- The four Node-environment specs also mock `gsap`, `gsap/Flip`, `gsap/ScrollTrigger` and `gsap/MotionPathPlugin` to throw. Each specifier needs its own mock.
- A new published spec imports `eligius` and `eligius/runtime` with all of them throwing, and checks that dist contains only dynamic imports of gsap.
- `check:types` already fails on a leaked type.

**Licence text the documentation must carry** (README and hand-off; our reading, not legal advice)

- GSAP is not part of Eligius and not MIT. The host installs it under Webflow's Standard "no charge" licence.
- That licence prohibits use, without written consent, in tools that let users build visual animations without code. A visual editor built on Eligius metadata that authors GSAP animations needs its own licence check.
- A standalone bundle made by a host or by Eligian's bundler contains GSAP. The text does not address redistribution, so the owner should check that before publishing such bundles.

### Api design

## Verdict per idea

| Idea | Verdict | Mechanism |
|---|---|---|
| I1 | Engine code | `tween` operation on a new scrub registry, not on the parameter registry |
| I2 | Engine code | `choreographies` registration, `runChoreography`, `GsapController` |
| I4 | Engine code, behind a browser gate | `ScrollTriggerPositionSource`. Sources cannot get routes from outside, so a host recipe would not work |
| I5 | Engine code | Jump bracket, `FlipController`, operation pair |

## Two changes to the owner's sketch

1. **`tween` does not use `animateParameter`.** `ParameterRegistry` releases a binding in the frame *after* the action ended and then writes one last value (`src/util/parameter-registry.ts:374-387`), which undoes a revert. The next action's start operations also run before that frame, so they would capture dirty start values.
2. **Time instead of progress.** The animation time is `clamp(position - action.start, 0, action.end - action.start)`. `delay`, `repeat`, `repeat: -1` and `stagger` then work in timeline seconds. GSAP's `progress()` covers one iteration only.

## 1. Run cleanup (`src/action/types.ts`, `timeline-action.ts`)

```ts
interface ITimelineAction {
  /**
   * Runs `cleanup` once, synchronously, when the end operations of run `runId`
   * have settled (also when they failed), before the promise of `end()` settles
   * and before a waiting start runs. Returns a remover. When that run is
   * already over, `cleanup` runs at once.
   */
  addRunCleanup(runId: number, cleanup: () => void): () => void;
}
```

`_reconcileActions` waits for the ends before it starts anything (`src/eligius-engine.ts:2681-2714`), so cleanups always run before the next actions start. Every way an action ends goes through `end()`, destroy included. A throwing cleanup is logged and does not stop the others.

## 2. Scrub registry (interfaces in `src/types.ts`)

```ts
export interface IScrubAnimation {
  readonly targets: readonly Element[];
  /** Total length in seconds, repeats included */
  readonly duration: number;
  /** Shows the exact state at `time`; `force` rewrites it also when unchanged */
  render(time: number, force?: boolean): void;
  revert(): void;
}
export interface IScrubBinding {
  /** Pure; called again when an overlapping animation comes or goes */
  build(): IScrubAnimation;
  action: ITimelineAction;
  runId: number;
}
export interface IScrubHandle {
  readonly duration: number;
  setTime(time: number): void;
  remove(): void;
}
export interface IExternalWriter {
  readonly targets: readonly Element[];
  /** Brings the writer to its end state at once and releases the elements */
  finish(): void;
}
export interface IScrubRegistry {
  bind(binding: IScrubBinding): () => void;
  add(build: () => IScrubAnimation): IScrubHandle;
  isAnimating(element: Element): boolean;
  addWriter(writer: IExternalWriter): () => void;
}
interface IEngineServices { getScrubRegistry(): IScrubRegistry }
```

Rules:

- `bind` builds and renders at `engine.position` at once, so the first paint is right. Afterwards it renders in the `update` phase when the frame is not a plain `frame` or the position moved.
- **Order.** Handles from `add` come first, then bindings by `action.duration.start`, then by creation. The later one wins a shared property.
- **Overlap.** When animations share an element, adding or removing one reverts the whole connected group in reverse order. It then rebuilds the group in order, rendering the earlier members at the newcomer's start position before each build. Start values therefore do not depend on the path taken.
- **Forced writes.** Members of an overlapping group render with `force`. GSAP skips a call whose time did not change, so without force a resting later tween loses to an earlier one that still moves (measured: 0.2 instead of 0.5).
- The registry subscribes to frames only while it holds bindings. `dispose()` finishes writers and reverts everything. `EngineServices.dispose` calls it before the parameter registry's.

## 3. Operations (`src/operation/index.ts`, `@category Animation`)

```ts
export interface ITweenOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** GSAP vars to animate to. @type=ParameterType:object @erased */
  to?: Record<string, unknown>;
  /** GSAP vars to animate from. @type=ParameterType:object @erased */
  from?: Record<string, unknown>;
}
export const tween: TOperation<ITweenOperationData, Omit<ITweenOperationData, 'to' | 'from'>>;
```

- `to` only is `gsap.to`, `from` only is `gsap.from`, both is `gsap.fromTo` with the timing keys in `to`. Neither throws.
- Without `duration` the tween fills its action. In an open-ended action `duration` is required.
- It works only in the start operations of a timeline action, like `animateParameter`. An empty selection warns and does nothing.
- Chains in `to` and `from` are resolved with `resolvePropertyValues`.

```ts
/** End (or start) operation: reverts the tweens and choreographies of this action run now. Optional. */
export interface IRevertTweensOperationData {}
export const revertTweens: TOperation<IRevertTweensOperationData>;

/** For initActions: loads GSAP (and plugins) before the first timeline action. */
export interface ILoadGsapOperationData {
  /** 'Flip', 'ScrollTrigger', 'MotionPathPlugin'. @type=ParameterType:array @erased */
  plugins?: string[];
}
export const loadGsap: TOperation<ILoadGsapOperationData>;

export interface IRunChoreographyOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** @required @erased */
  choreography: string;
  /** @type=ParameterType:object @erased */
  options?: Record<string, unknown>;
}
export const runChoreography: TOperation<IRunChoreographyOperationData>;

export interface ICaptureFlipStateOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** Elements inside the selected element; default '[data-flip-id]'. @type=ParameterType:selector @erased */
  selector?: string;
}
/** Adds `flipState` to the operation data (null while the engine jumps). */
export const captureFlipState: TOperation<ICaptureFlipStateOperationData>;

export interface IPlayFlipOperationData {
  /** @dependency @erased */
  flipState: IFlipCapture | null;
  /** Seconds, default 0.6. @erased */
  duration?: number;
  /** @erased */ ease?: string;
  /** @erased */ absolute?: boolean;
  /** @erased */ scale?: boolean;
  /** @erased */ nested?: boolean;
  /** @erased */ fade?: boolean;
}
export const playFlip: TOperation<IPlayFlipOperationData>;
```

`revertTweens` is needed only when a later end operation must see the reverted element, for example `animateWithClass` as an outro. Without it the revert happens after the last end operation.

## 4. Tween vars (`src/util/gsap/tween-vars.ts`)

Runtime uses an **allowlist**. A denylist is not enough: `{"remove": 1}` removed the element from the document as soon as the tween was built.

| Allowed | Rule |
|---|---|
| Timing | `duration`, `delay`, `ease`, `repeat`, `repeatDelay`, `yoyo`, `yoyoEase`, `stagger` (number or `each`, `amount`, `from`, `grid`, `axis`, `ease`, `repeat`, `yoyo`), `keyframes`, `easeEach` |
| CSS | `--*`, a key whose `element.style[key]` is a string except `cssText`, and GSAP's aliases (`x`, `y`, `z`, `xPercent`, `yPercent`, `scale*`, `rotation*`, `skew*`, `autoAlpha`, `alpha`, `transformOrigin`, `svgOrigin`, `transformPerspective`, `force3D`) |
| `attr` | An object without `on*`, `style`, `srcdoc`, `src`, `href`, `xlink:href`, `action`, `formaction` |
| Plugins | `motionPath`, `drawSVG`, `morphSVG` |

Everything else throws with the path and a did-you-mean. Also refused at any depth: `__proto__`, `constructor`, `prototype`, and `random(` strings (they differ on every build). An unknown ease throws, because `gsap.parseEase` returns undefined for it. GSAP mutates vars, so every build gets a deep copy. `overwrite: false` is always set. Selector text resolves inside the engine root, because build and first render run inside `gsap.context(fn, engineRoot)`.

## 5. Choreographies (I2)

```ts
export interface IChoreographyContext<TGsap = any> {
  gsap: TGsap;                                   // the instance Eligius loaded
  element: HTMLElement;                          // first selected element
  root: HTMLElement;                             // engine root; selector text is scoped to it
  options: Readonly<Record<string, unknown>>;    // copy of the configured options
  duration: number | undefined;                  // action length in seconds; undefined when open-ended or in a controller
}
export interface IChoreography<TGsap = any> {
  /** Returns one tween or timeline. May be called more than once: build only, no side effects. */
  build(context: IChoreographyContext<TGsap>): IGsapAnimation;
}
export type TChoreographyClass = new (eventbus: IEventbus) => IChoreography;
```

- `IEligiusResourceRegistrations.choreographies` (and so `IImporterResources`), kind `'choreography'`. The shape check needs a class with a `build` method on its prototype. A plain function could not be told apart from an operation or a custom function.
- `getChoreographyNames()` on both importers, optional on `IResourceImporter`. The resolver rejects these names as an operation or provider `systemName`. `override` never applies.
- The returned animation is paused and nested in the layer's own timeline. Callbacks are suppressed while scrubbing, so `.call()` never fires.

## 6. Controllers (`src/controllers/index.ts`)

**`GsapController`**, `configurationKeys = ['target', 'to', 'from', 'choreography', 'options']`

```ts
export interface IGsapControllerOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** @required */ target: string;
  /** @type=ParameterType:object */ to?: Record<string, unknown>;
  /** @type=ParameterType:object */ from?: Record<string, unknown>;
  choreography?: string;
  /** @type=ParameterType:object */ options?: Record<string, unknown>;
}
```

A parameter target with `progress` (0..1 over the whole length; refused with `repeat: -1`) and `time` (seconds). It needs either `to`/`from` or `choreography`. The load, pending value and attach generation follow `LottieController`; one pending slot, the last value wins. Without `duration` a tween is 1 second long. Detach reverts. It is for animations that several actions, a slider or `setParameter` drive.

**`FlipController`**, `configurationKeys = ['selector', 'duration', 'ease', 'seeks', 'absolute', 'scale', 'nested', 'fade']`

```ts
export interface IFlipControllerOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** Default '[data-flip-id]'. @type=ParameterType:selector */ selector?: string;
  /** Seconds, default 0.6 */ duration?: number;
  ease?: string;
  /** Also animate plain seek() calls; default false (a scrubber sends a stream of them) */ seeks?: boolean;
  absolute?: boolean; scale?: boolean; nested?: boolean; fade?: boolean;
}
```

## 7. Jump bracket (engine)

```ts
export interface IJump {
  kind: 'seek' | 'navigate' | 'switch';
  from: {timelineUri: string; position: number};
  to: {timelineUri: string; position: number};
  routeName?: string;
}
// EngineEvents
jumpStart: [jump: IJump];                      // before seekStart, or before the old timeline is deactivated
jumpEnd: [jump: IJump, completed: boolean];    // after seekComplete, or after the new timeline's starts have begun

interface IEngineServices {
  onJump(observer: {start?(jump: IJump): void; end?(jump: IJump, completed: boolean): void}): () => void;
  getCurrentJump(): IJump | undefined;
}
```

- Every `jumpStart` gets exactly one `jumpEnd`, except when the engine is destroyed.
- Jumps that supersede each other share one bracket, so the first picture is the one captured.
- Not forwarded to the eventbus: events there carry no engine identity.

## 8. `ScrollTriggerPositionSource` (I4)

```ts
export interface ScrollTriggerPositionSourceConfig {
  selector: string;              // the trigger element (required)
  duration: number;              // from the timeline
  scroller?: string;             // default: the viewport
  start?: string;                // default 'top top'
  end?: string;                  // default 'bottom bottom'
  pin?: boolean | string;        // true pins the trigger element
  pinSpacing?: boolean;
  smoothing?: number;            // seconds, default 0
  snap?: 'routes' | number[];    // number[] in timeline seconds; 0 and the duration are always added
  snapDuration?: number;         // seconds, default 0.3
  snapDelay?: number;            // seconds, default 0.1
}
export class ScrollTriggerPositionSource extends BasePositionSource implements ISeekable {
  setRoutePositions(positions: readonly number[]): void; // called by the engine before each activation
}
```

It does not implement `getFramePosition`, so page-edge boundaries stay ordinary frames, as with `ScrollPositionSource`.

## 9. Structural GSAP types (verified against 3.15.1)

`IGsapAnimation` (`totalTime`, `totalDuration`, `render(time, suppressEvents?, force?)`, `pause`, `kill`, `revert`), `IGsapTimeline` (adds `getChildren`), `IGsapCore` (`to`, `from`, `fromTo`, `timeline`, `context`, `registerPlugin`, `parseEase`), `IFlipStatic`, `IScrollTriggerStatic`, `IScrollTriggerInstance`. `getTween(true)` is typed `IGsapAnimation | number`: it returned `0` when no snap was running.

## 10. Lint codes

| Code | Meaning |
|---|---|
| E321 | `choreography` not in the new `customChoreographies` option (only when given), for `runChoreography` and `GsapController` |
| E341 | A var in `to` or `from` that is certainly refused: unsafe key, callback, HTML property, forbidden attribute, control key, `random(` |
| E342 | `tween` with neither `to` nor `from` |

E111, E120 and W110 come from metadata. W150 follows `RESOLVING_FIELDS`, which gains `tween: ['to', 'from']` and `runChoreography: ['options']`. Unknown CSS names are a run-time error only, because lint has no DOM.

## Events

No new eventbus events, so no events metadata change.

### Semantics

`t` is `clamp(position - action.start, 0, action.end - action.start)`.

## I1: `tween`

| Situation | What the engine does | What GSAP is told | On screen | Released |
|---|---|---|---|---|
| Action start | Runs the start operations | Build a paused layer in a context, render it at the current position | Exact state at once, `from` state included | Nothing |
| Every frame while playing | `update` phase | `totalTime(t, true)`; forced render for overlapping tweens | Exact at display rate | Nothing |
| Pause | Dispatches to the exact position, `pause` frame | Same call at the paused position | Frozen | Nothing |
| Resume | `start` frame | Same call | Continues | Nothing |
| Seek into the action | Ends others, starts this one | Build, render at the target | State at the target | Nothing |
| Seek inside the action | Action stays active, `seek` frame | `totalTime(t)` forwards or backwards | State at the target | Nothing |
| Seek or playback over the action | Not started by a seek. A skipped playback range starts and ends it back to back | Nothing, or build then revert | No trace | The layer |
| Seek out of the action | Calls `end()`, runs its cleanups, then starts others | `context.revert()` | Authored state | The layer |
| Loop wrap | Ends and restarts covered actions. An open-ended action from 0 stays active | Revert and rebuild, or only `totalTime(0)` | State at 0 | The old run's layer |
| Natural end | Actions ending at or before the duration end. Later ones stay active | Revert, or rest at the duration | Authored state, or the last state | Ended layers |
| Stop | Ends active actions | Revert | Authored state | All layers |
| `switchTimeline` | Ends the old timeline's actions before the new source is seeked | Revert | Authored state, then the new timeline | All old layers |
| Navigate, deep link | As a seek or a switch. `loadGsap` in `initActions` has finished before the first deep link runs | As a seek | State at the route | As a seek |
| Element removed mid-action | Nothing | Keeps writing to the detached element | Nothing | At action end |
| Destroy | Ends active actions, then disposes services | Revert, then registry `dispose()` | Container is emptied | Everything |
| Peer missing | The operation rejects, the engine emits `error` with the install hint | Nothing | Authored, untweened state | Nothing to release. The next use tries again |
| Still loading | The operation waits. The action's end operations queue behind it | After loading, builds only when the run is still active, at the position of that moment | Untweened until then | Nothing |
| Two engines | One registry each | Shared GSAP, separate layers | Independent | Per engine |
| Iframe window | Selectors resolve in the engine root | Tweens elements of the other document (worked in jsdom) | Expected to work. Checklist item | As above |

**Overlap.** Two active tweens on one element: the later start wins a shared property, different properties combine. When one ends, the other is rebuilt from the authored state. Other code that writes the same property during the action loses, and its value is discarded by the revert.

## I2: `runChoreography` and `GsapController`

`runChoreography` follows the I1 table; only the build differs. `GsapController`:

| Situation | What the engine does | What GSAP is told | On screen | Released |
|---|---|---|---|---|
| Attach (action start or init) | Awaits the attach | Build, render at time 0 | State at 0 | Nothing |
| Every frame while playing | The parameter registry writes `progress` or `time` | `totalTime(value)` | Exact for the ramp | Nothing |
| Pause, resume | Labelled frames | Same call | Frozen, then continues | Nothing |
| Seek | The ramp's action decides. Afterwards one release write of the end or start value | `totalTime(value)` | The last written value. A controller holds state between ramps, like Lottie | The parameter binding |
| Loop wrap, stop, natural end | Release write at that position | `totalTime(value)` | Value at the position | The binding |
| `switchTimeline`, navigate to another timeline | No parameter write after a switch | Nothing | Keeps its last value until detached | The binding |
| Detach | Unregisters the target | Revert | Authored state | Animation, target |
| Destroy | Detaches, then disposes | Revert | Emptied | Everything |
| Peer missing | The attach rejects and detaches itself | Nothing | Authored state | The target name is free again |
| Still loading | Keeps the last value | Applies it after the build | Then exact | Dropped by detach |
| Build throws or returns no animation | Operation or attach fails, naming the choreography | Context is reverted | Authored state | Everything built so far |
| Two engines, iframe | Per-engine target names | As I1 | As I1 | As I1 |

## I5: Flip around jumps

| Situation | What the engine does | What GSAP is told | On screen | Released |
|---|---|---|---|---|
| Action start, frames while playing | No jump | Nothing | A running Flip plays on the wall clock | Nothing |
| Pause, resume during a Flip | Nothing special | Nothing | The transition finishes | Nothing |
| Navigate, Back/Forward, menu, deep link | `jumpStart`, reconcile, `jumpEnd(true)`, one frame | `Flip.getState` at `jumpStart`; `Flip.from` in the `overlay` phase of the next frame, with the targets queried again | Layout morphs | State after the Flip was created |
| Plain seek | As above | Nothing unless `seeks` is true | Snaps, or morphs with `seeks` | As above |
| Superseding jumps | One bracket | One capture, one Flip | One morph from the first picture | State |
| Jump during a running Flip | New bracket | `getState` records the current geometry and completes the old Flip | Continues from where it was | Old Flip |
| `switchTimeline`, route on another timeline | `jumpStart` before the old timeline is deactivated, `jumpEnd` after the new starts began | As a navigation | Morphs elements that share a `data-flip-id` | State |
| Loop wrap, keyboard, scroll jump | No bracket | Nothing | Snaps | Nothing |
| Stop | A pending jump ends with `completed: false` | Nothing new | Snaps. A running Flip finishes | The capture |
| Element driven by a tween after the jump | Tween renders in `update` | Element is left out of `Flip.from` | Tween wins, no morph | Nothing |
| Tween starts on a flipping element | Registry finishes the writer first, then builds | `progress(1)` on the whole Flip | Flip ends early, tween is exact | The Flip |
| Asynchronous end operations | `jumpEnd` waits for them | Capture was taken before them | Half-changed layout can be painted first, then the morph. Documented | State |
| Asynchronous start operations | Not awaited | Flip measures before they finish | Late elements appear without a morph. Documented | State |
| Video source that must start playing | Bracket stays open until playback starts | Later `Flip.from` | A frame of the new layout can show first | State |
| Detach | Removes observer and frame listener | `progress(1)`, revert of leftovers | Final layout | Everything |
| Destroy | Detach, writers finished by `dispose()` | As detach | Emptied | Everything |
| Peer missing | Attach rejects with the hint | Nothing | Jumps snap as today | Nothing held |
| Still loading | Jumps in that time are not captured | Nothing | Snap | Nothing |
| Two engines | Brackets and controllers per engine | Flips only its own elements | Independent | Per engine |
| Iframe | Same | Untested. Checklist item | Unknown | Same |

`captureFlipState` during a jump yields `null` and `playFlip` then does nothing, so the pair animates in playback and user-triggered actions and never competes with a jump.

## I4: `ScrollTriggerPositionSource`

| Situation | What the engine does | What GSAP is told | On screen | Released |
|---|---|---|---|---|
| Activate | `startTicking` | Enable and update the trigger; apply a position sought while inactive | Pinned; actions reconciled at the current offset | Nothing |
| Scroll while playing | Position updates | Trigger update; with `smoothing` one proxy tween towards the target | Follows the scroll | Superseded proxy tween |
| User scroll ends | Position updates | Native snap to the nearest snap point | Rests on the exact route position | Snap tween |
| Pause | `suspend()` | Kill proxy and snap tweens; the snap function returns the current progress | Still pinned. Scrolling changes nothing | Proxy tween |
| Resume | `activate()` | Update | Jumps to the current offset, like today's scroll source | Nothing |
| Seek, navigate, deep link | `seek(p)` | Kill proxy and snap tweens, scroll instantly, remember offset and exact position | Exactly `p`; the scroll echo repeats `p` | Both tweens |
| Seek while inactive | `seek(p)` | Nothing until activation | Actions at `p`; page not scrolled yet | Nothing |
| Loop | `'end'`, 0, `'start'`, then an instant scroll to the top | As a seek | Restarts | Both tweens |
| Stop, `switchTimeline` away | `deactivate()` | `disable(true)`: unpins | Page returns to its unpinned layout | Pin spacer, listeners of this trigger |
| Destroy | `destroy()` | `kill(true)` | Unpinned | Trigger, tweens. GSAP's page-wide listeners stay (documented) |
| Peer missing | `init()` rejects | Nothing | Error with the install hint | Nothing |
| Still loading | `init()` awaits both modules | Nothing | Engine is not initialised yet | Loading is abandoned after destroy |
| Two engines or timelines | One trigger each, enabled only while active | Page-global registry, own instances only | Do not share one pin element | Own instances only |
| Iframe window | `init()` rejects | Nothing | Clear error naming the limit | Nothing |

### Configuration example

Fragments of one `IEngineConfiguration`. They are not validated against a build, because the operations do not exist yet.

## 1. Position-bound tween on a timeline action

The action covers the whole time the title is visible. The tween uses its first 1.5 seconds and then rests.

```json
{
  "initActions": [
    {
      "id": "init-gsap",
      "name": "LoadGsap",
      "startOperations": [
        {"id": "op-1", "systemName": "loadGsap", "operationData": {"plugins": ["Flip"]}}
      ],
      "endOperations": []
    }
  ],
  "timelines": [
    {
      "id": "tl-main", "uri": "main", "type": "animation", "duration": 60, "loop": false,
      "selector": "#stage",
      "timelineActions": [
        {
          "id": "act-title", "name": "Title",
          "duration": {"start": 2, "end": 10},
          "startOperations": [
            {"id": "op-2", "systemName": "selectElement", "operationData": {"selector": "#title"}},
            {"id": "op-3", "systemName": "tween", "operationData": {
              "from": {"autoAlpha": 0, "y": 40, "duration": 1.5, "ease": "power2.out"}
            }}
          ],
          "endOperations": []
        }
      ]
    }
  ]
}
```

No end operation is needed: the tween is reverted when the action ends at 10.

## 2. Host-registered choreography

```ts
import {EligiusResourceImporter, EngineFactory} from 'eligius';
import type {IChoreography, IChoreographyContext} from 'eligius';
import type {gsap} from 'gsap';

type TGsap = typeof gsap; // an alias: a parameter named gsap would shadow the import

class ChartIntro implements IChoreography<TGsap> {
  build({gsap, element, options}: IChoreographyContext<TGsap>) {
    return gsap
      .timeline()
      .from('.bar', {scaleY: 0, transformOrigin: 'bottom', stagger: 0.1, duration: 0.8})
      .to(element, {backgroundColor: String(options.color), duration: 0.4}, '<');
  }
}

const importer = new EligiusResourceImporter({choreographies: {ChartIntro}});
const factory = new EngineFactory(importer, window, {routeHistory: true});
const {engine} = factory.createEngine(configuration);
await engine.init();
await engine.start();
```

```json
{
  "id": "act-chart", "name": "Chart",
  "duration": {"start": 12, "end": 20},
  "startOperations": [
    {"id": "op-4", "systemName": "selectElement", "operationData": {"selector": "#chart"}},
    {"id": "op-5", "systemName": "runChoreography", "operationData": {
      "choreography": "ChartIntro",
      "options": {"color": "#224466"}
    }}
  ],
  "endOperations": []
}
```

Linting: `lintConfiguration(configuration, {customChoreographies: ['ChartIntro']})`.

## 3. A timeline on ScrollTrigger with routes as snap points

```json
{
  "timelineProviderSettings": {
    "animation": {
      "positionSource": {
        "systemName": "ScrollTriggerPositionSource",
        "selector": "#story",
        "start": "top top",
        "end": "+=4000",
        "pin": true,
        "smoothing": 0.4,
        "snap": "routes"
      },
      "container": {"systemName": "DomContainerProvider", "selector": "#stage"}
    }
  },
  "routes": [
    {"name": "intro", "timelineUri": "main", "position": 0},
    {"name": "chapter-2", "timelineUri": "main", "position": 20},
    {"name": "chapter-3", "timelineUri": "main", "position": 40}
  ]
}
```

`#story` must exist in the page or in `layoutTemplate`. Snap points are 0, 20, 40 and the duration.

## 4. Flip around a route change

```json
{
  "layoutTemplate": "<div id='stage'><figure data-flip-id='photo' class='hero'></figure></div>",
  "initActions": [
    {
      "id": "init-flip", "name": "FlipRoutes",
      "startOperations": [
        {"id": "op-6", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
        {"id": "op-7", "systemName": "getControllerInstance", "operationData": {"systemName": "FlipController"}},
        {"id": "op-8", "systemName": "addControllerToElement", "operationData": {
          "duration": 0.6, "ease": "power2.inOut", "absolute": true
        }}
      ],
      "endOperations": []
    }
  ]
}
```

The same move inside one operation list, for example in an action that a click runs:

```json
[
  {"id": "op-9", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
  {"id": "op-10", "systemName": "captureFlipState", "operationData": {}},
  {"id": "op-11", "systemName": "toggleClass", "operationData": {"className": "is-grid"}},
  {"id": "op-12", "systemName": "playFlip", "operationData": {"duration": 0.5}}
]
```

Every operation between the pair must be synchronous.

## 5. Making GSAP available

`npm install gsap`. Nothing else: Eligius imports it on first use. A page without a bundler needs an import map for `gsap` and `gsap/`. A host that uses extra plugins calls `gsap.registerPlugin(...)` on the same installed package.

### Migration

**Existing configurations** keep working unchanged. `animate`, `animateWithClass`, `animateParameter`, `setParameter` and `ScrollPositionSource` stay exactly as they are. The README adds one rule for choosing: `tween` for motion that must follow the timeline, `animate` and `animateWithClass` for wall-clock effects such as a reaction to a click.

**CHANGELOG "### Breaking"** (minor version bumps, no shims)

| Change | Affected | Migration |
|---|---|---|
| New operation names `tween`, `revertTweens`, `loadGsap`, `runChoreography`, `captureFlipState`, `playFlip` | Host operations registered under those names | Rename, or `override: true` |
| New controller names `GsapController`, `FlipController` | Host controllers under those names | Same |
| New provider name `ScrollTriggerPositionSource` | Host resources under that name | Same |
| `ITimelineAction.addRunCleanup` is required | Hand-written timeline actions and test doubles | Implement it; `TimelineAction` does |
| `IEngineServices` gains `getScrubRegistry`, `onJump`, `getCurrentJump` | Hand-written services objects | Add them; `createUnavailableServices()` and `createDefaultScope()` supply throwing ones |
| `EngineEvents` gains `jumpStart`, `jumpEnd` | Custom engine classes, exhaustive event maps | Emit them, or accept that Flip never runs |

Additive, not breaking: `choreographies`, `getChoreographyNames?()`, `customChoreographies`, the optional `gsap` peer, the new position source keys.

**Positional order for Eligian** (interface declaration order, public API from the first release)

| Name | Order |
|---|---|
| `tween` | `to`, `from` |
| `loadGsap` | `plugins` |
| `runChoreography` | `choreography`, `options` |
| `captureFlipState` | `selector` |
| `playFlip` | `duration`, `ease`, `absolute`, `scale`, `nested`, `fade` |
| `GsapController` | `target`, `to`, `from`, `choreography`, `options` |
| `FlipController` | `selector`, `duration`, `ease`, `seeks`, `absolute`, `scale`, `nested`, `fade` |

**What the Eligian hand-off asks for**

1. Regenerate the operation and controller metadata.
2. A new host resource kind `choreography` in the extensions import, the bundler's importer map and the lint call (`customChoreographies`).
3. Timeline syntax for `ScrollTriggerPositionSource`. Eligian hard-codes the source names today.
4. A `gsap-not-installed` check like the existing one for lottie-web.
5. A note that a standalone bundle then contains GSAP, plus the licence paragraph.

No built-in here creates another controller by name, so the bundler needs no hidden-dependency rule.

### Testing strategy

**Principle.** Scrubbing runs against the real gsap package. Anything that needs layout uses a fake plus the browser checklist. There is no global gsap mock in `src/test/setup.ts`.

| Idea | Real gsap under jsdom | Faked | Integration |
|---|---|---|---|
| I1 | Layers, vars, overlap, revert, `tween` | The loader's import, for the missing-peer and loading cases (`vi.mock('gsap')`) | `gsap-tween.spec.ts`: real engine, manual frame scheduler, seek, pause, loop, stop, switch, destroy |
| I2 | Choreography builds, `GsapController` | Nothing | `gsap-choreography.spec.ts` |
| I5 | Only that `Flip` loads and registers | `createFakeFlip()` records `getState` and `from` and can finish a Flip | `gsap-flip.spec.ts`: jump brackets, order against tweens, superseded and cross-timeline jumps |
| I4 | Only that `ScrollTrigger` loads | `createFakeScrollTrigger()` plus stubbed scroll metrics | `scroll-trigger-source.spec.ts` with routes and `RouteHistoryAdapter` |

**Fixtures** (`src/test/fixtures/gsap-factory.ts`, documented in TESTING-GUIDE)

- `createRecordingScrubAnimation(targets)`: a GSAP-free `IScrubAnimation` for registry specs.
- `createFakeFlip()`, `createFakeScrollTrigger()`, `installScrollMetrics(element, {scrollHeight, clientHeight})`, which rounds `scrollTop` to whole pixels.
- `engine-services-factory` gains a real `ScrubRegistry` driven by `emitFrame` (option `position`), `emitJumpStart` and `emitJumpEnd`.
- `action-factory` mocks gain `addRunCleanup` with the real rules.

**Path-independence property.** A fast-check spec builds random sets of overlapping actions and random seek paths, and compares every element's inline style with a fresh engine sent straight to the same position. It uses numeric CSS properties and `fromTo` as well as `to`.

**Known jsdom limits.** Computed transforms are not matrices, so a tween on an element with an author-written inline transform can do nothing. Specs avoid that case and the checklist covers it. A reverted element can keep an empty `style=""`, and a reverted `attr` tween leaves an empty attribute.

**Leak checks.** After destroy, `gsap.globalTimeline.getChildren()` is empty, the registry holds nothing and no frame subscriber is left.

**Performance.** Research measured 0.69 ms per call for 100 elements with 4 properties and about 6 ms to build and revert 100 elements, in jsdom. A bench covers 100 bound tweens per frame and a rebuild of an overlapping group. Browser cost is a checklist item.

**Manual checklist** (`specs/010-gsap-integration/browser-checklist.md`, page `browser-check/index.html`, Chrome, Firefox, Safari)

- I1: scrubber against playback, percentage and matrix transforms, author-written inline transforms, `motionPath`, 100 tweened elements while playing, a video-driven timeline, an engine in an iframe.
- I2: a choreography with staggers and labels; a language change that alters text width.
- I5: menu click, Back/Forward, deep link on load, route on another timeline, rapid clicks, `absolute`, `scale`, `nested`, `fade`, swapped elements with one `data-flip-id`, a tween starting during a morph, slow end operations, a video route.
- I4: pin in block and flex layouts, wheel, touch with momentum, keyboard scrolling, mobile address-bar resize, zoom at 110 percent, snap after a user scroll and none after a navigation, Back/Forward with scroll restoration, `history.length` after snapping, stop and start, two timelines, leftovers after destroy.

### Phases

#### 1. Position-bound tweens

**Goal:** A `tween` in a timeline action is exact under playback, seek, pause, loop, stop, switch and deep link, and is reverted when the action ends. Releasable on its own.

**Estimate:** 5 days for one developer with an AI assistant

**Increments:** 

##### 1.1 GSAP as optional peer, with leak guards

**Idea:** shared

**Tier:** mechanical

**Description:** Add gsap to package.json: devDependencies 3.15.1 (exact), peerDependencies ^3.15.1, peerDependenciesMeta optional true. Add 'gsap' and /^gsap\// to `external` in tsdown.config.ts. Extend the four Node-environment specs with vi.mock factories that throw for 'gsap', 'gsap/Flip', 'gsap/ScrollTrigger' and 'gsap/MotionPathPlugin' (one mock per specifier). Add a published spec that imports 'eligius' and 'eligius/runtime' with those four throwing, and scans dist/*.mjs for static imports of gsap. Do not add a gsap mock to src/test/setup.ts.

**Files:** 

- package.json
- package-lock.json
- tsdown.config.ts
- src/test/unit/lint/node-environment.spec.ts
- src/test/published/lint-entry.spec.ts
- src/test/unit/configuration/api/node-environment.spec.ts
- src/test/unit/configuration-api.spec.ts
- src/test/published/optional-peers.spec.ts


**Tests:** 

- src/test/published/optional-peers.spec.ts: given gsap throws on import, when eligius and eligius/runtime are imported, then both load
- src/test/published/optional-peers.spec.ts: given the built files, when scanned, then gsap appears only in dynamic imports
- src/test/unit/lint/node-environment.spec.ts: given gsap throws on import, when the linter runs, then it reports diagnostics as before


**Exit criteria:** typecheck, lint, tests, test:published and check:types are green; npm ls shows gsap 3.15.1.

##### 1.2 Structural types and loader

**Idea:** shared

**Tier:** standard

**Description:** Create src/util/gsap/types.ts with the structural types listed in the API design (IGsapAnimation, IGsapTimeline, IGsapCore; Flip and ScrollTrigger types follow in their phases) and export them type-only from src/index.ts and src/runtime.ts. Create src/util/gsap/gsap-loader.ts: loadGsap(), getLoadedGsap(), loadGsapPlugin(name) with one literal import() per plugin and registerPlugin. Use the .then(ok, fail) form of loadLottie; a failed load is not cached and the error names `npm install gsap` and has the cause. Add a mirror spec in the mould of lottie-structural-types.spec.ts that assigns the real `typeof gsap` to IGsapCore. Add a smoke spec that proves the real package scrubs inside Vitest's vmThreads pool.

**Files:** 

- src/util/gsap/types.ts
- src/util/gsap/gsap-loader.ts
- src/index.ts
- src/runtime.ts
- src/test/unit/util/gsap/gsap-loader.spec.ts
- src/test/unit/util/gsap/gsap-structural-types.spec.ts


**Tests:** 

- gsap-loader.spec.ts: given gsap is installed, when loadGsap resolves, then getLoadedGsap returns the same instance synchronously
- gsap-loader.spec.ts: given the import fails, when loadGsap is called twice, then the first rejects with an install hint and the second tries again
- gsap-loader.spec.ts: given an unknown plugin name, when loadGsapPlugin is called, then it throws with a did-you-mean
- gsap-loader.spec.ts: given a paused tween on a jsdom element, when totalTime is set forwards and backwards, then the inline style is exact without a ticker frame
- gsap-structural-types.spec.ts: given the real gsap types, when assigned to the structural types, then typecheck passes


**Exit criteria:** Both specs green, check:types green without gsap in the consumers.

##### 1.3 Cleanup at the end of an action run

**Idea:** I1

**Tier:** hard

**Description:** Add addRunCleanup(runId, cleanup) to ITimelineAction (required) and TimelineAction. Store cleanups per run id. Give _sequence/_execute the phase, and run the cleanups of that run inside `finish` of an end: after the end operations settled (success or failure, and also when there are no end operations), before _waiting.shift() starts a queued run and before the promise settles. A cleanup added for a run that is already over runs at once; one added while the run's end is still queued runs with that end. Each cleanup runs once; the returned remover drops it; a throwing one is logged with console.error and the rest still run. Update createMockTimelineAction to the same rules.

**Files:** 

- src/action/types.ts
- src/action/timeline-action.ts
- src/test/fixtures/action-factory.ts
- src/test/unit/action/timeline-action.spec.ts
- src/test/unit/fixtures/action-factory.spec.ts


**Tests:** 

- timeline-action.spec.ts: given a cleanup, when the action ends with synchronous end operations, then it ran before end() returned
- timeline-action.spec.ts: given asynchronous end operations, when they settle, then the cleanup runs after them and before a queued restart
- timeline-action.spec.ts: given failing end operations, when the action ends, then the cleanup runs and end() rejects with the operation error
- timeline-action.spec.ts: given no end operations, when the action ends, then the cleanup runs
- timeline-action.spec.ts: given start operations still running, when end is called and a cleanup is added for that run, then it runs once after the end
- timeline-action.spec.ts: given a run that is over, when a cleanup is added for it, then it runs at once
- timeline-action.spec.ts: given one cleanup throws, when the action ends, then the others run and the error is logged
- timeline-action.spec.ts: given a removed cleanup, when the action ends, then it does not run


**Exit criteria:** All action and engine specs green; no change in start and end ordering for actions without cleanups.

##### 1.4 Scrub registry for position-bound animations

**Idea:** I1

**Tier:** hard

**Description:** Create src/util/scrub-registry.ts (internal, DOM-free, no gsap import) and the interfaces IScrubAnimation, IScrubBinding, IScrubRegistry in src/types.ts, with `bind` and `isAnimating` only. Options: onFrame, requestFrame, getPosition, getTimelineUri. bind() builds and renders at getPosition() at once, subscribes to phase update while it holds bindings, and returns an idempotent remover that reverts. Time is clamp(position - start, 0, end - start); a negative end means open-ended. A frame renders when its cause is not 'frame' or positionDelta is not 0, and only when frame.timelineUri is the binding's uri. A binding whose render throws is reverted, dropped and logged once. dispose() reverts everything and later calls do nothing. Add IEngineServices.getScrubRegistry (lazy, one per engine; EngineServices needs `position` in TServicesEngine), dispose it before the parameter registry, add the throwing version to createUnavailableServices and a real one to createMockServices with a `position` option.

**Files:** 

- src/util/scrub-registry.ts
- src/types.ts
- src/engine-services.ts
- src/test/fixtures/engine-services-factory.ts
- src/test/fixtures/gsap-factory.ts
- src/test/unit/util/scrub-registry.spec.ts
- src/test/unit/engine-services.spec.ts


**Tests:** 

- scrub-registry.spec.ts: given a position inside the action, when bound, then the animation is rendered at position minus start before bind returns
- scrub-registry.spec.ts: given a bound animation, when a frame moves past the action end before the end is dispatched, then the time is clamped to the action length
- scrub-registry.spec.ts: given a plain frame at an unchanged position, when delivered, then nothing is rendered
- scrub-registry.spec.ts: given a seek frame at an unchanged position, when delivered, then the animation is rendered
- scrub-registry.spec.ts: given a frame of another timeline, when delivered, then nothing is rendered
- scrub-registry.spec.ts: given the last binding is removed, when frames follow, then the registry is unsubscribed
- scrub-registry.spec.ts: given a render that throws, when a frame is delivered, then the animation is reverted, dropped and logged once
- engine-services.spec.ts: given bound animations, when the services are disposed, then every animation is reverted


**Exit criteria:** Specs green; node-environment spec proves the linter graph loads no gsap.

##### 1.5 Overlapping animations: unwind, rebuild, forced writes

**Idea:** I1

**Tier:** hard

**Description:** In ScrubRegistry: after a build, find the connected group of animations that share an element with the newcomer. If there is one, revert the newcomer and the whole group in reverse order, then rebuild in canonical order (action start, then creation). Before each build render the already rebuilt members, forced, at that member's start position, so start values do not depend on the path. Finally render all at the current position. Removing a member does the same without it. Members of a group render with force=true on every changed frame, in canonical order. A rebuild that throws drops only that member with one console.error. Warn once when two animations with the same start position share an element. The behaviour was checked against gsap 3.15.1: LIFO revert restored the exact style, and an unforced resting tween lost to an earlier moving one.

**Files:** 

- src/util/scrub-registry.ts
- src/test/unit/util/scrub-registry-overlap.spec.ts
- src/test/bench/scrub-registry.bench.ts


**Tests:** 

- scrub-registry-overlap.spec.ts: given A animates x and B animates y on one element, when A is removed, then B is rebuilt from the authored state and keeps its value
- scrub-registry-overlap.spec.ts: given A and B animate one property, when B is bound later by a seek or earlier by playback, then the result at the same position is equal
- scrub-registry-overlap.spec.ts: given B rests at its end, when A still moves the same property, then B's value stays
- scrub-registry-overlap.spec.ts: given A shares an element with B and B with C, when A is removed, then the whole group is rebuilt in order
- scrub-registry-overlap.spec.ts: given animations without shared elements, when one is removed, then the others are not rebuilt
- scrub-registry-overlap.spec.ts: given a rebuild that throws, when the group is rebuilt, then the other members stay correct


**Exit criteria:** Specs green with recording animations; the bench runs 100 independent bindings per frame without allocation in the registry.

##### 1.6 Tween vars checker

**Idea:** I1

**Tier:** standard

**Description:** Create src/util/gsap/tween-vars.ts, DOM-free. findTweenVarsProblems(vars, path) returns {path, message}[] for what is certainly refused (see section 4 of the API design): unsafe keys at any depth, callbacks, HTML and method-like properties, forbidden attr keys, control keys (overwrite, paused, immediateRender, lazy, scrollTrigger, id, data, defaults, startAt, runBackwards, modifiers), random( strings, non-finite or negative duration and delay. assertTweenVars(vars, element, path) adds the allowlist: timing keys, GSAP CSS aliases, --*, keys whose element.style[key] is a string except cssText, attr, plugin keys; anything else throws with a did-you-mean, also from kebab-case. Recurse into keyframes (array and percentage object), stagger and attr. cloneTweenVars returns a fresh deep copy.

**Files:** 

- src/util/gsap/tween-vars.ts
- src/test/unit/util/gsap/tween-vars.spec.ts


**Tests:** 

- tween-vars.spec.ts: given vars {remove: 1}, when asserted, then it throws and names the path
- tween-vars.spec.ts: given innerHTML inside a keyframe, when checked, then a problem with the keyframe path is returned
- tween-vars.spec.ts: given attr.onclick or attr.href, when checked, then it is refused
- tween-vars.spec.ts: given a __proto__, constructor or prototype key at any depth, when checked, then it is refused
- tween-vars.spec.ts: given a random( string, when checked, then it is refused with the reason
- tween-vars.spec.ts: given cssText or setProperty, when asserted, then it throws although element.style has the key
- tween-vars.spec.ts: given background-color, when asserted, then the message suggests backgroundColor
- tween-vars.spec.ts: given transforms, colours, CSS variables, staggers and keyframes, when asserted, then they pass


**Exit criteria:** Spec green; the module imports nothing with a DOM dependency.

##### 1.7 The tween operation

**Idea:** I1

**Tier:** standard

**Description:** Create src/util/gsap/scrub-layer.ts: createTweenLayer(gsap, {targets, to, from, fillDuration, root}) returns an IScrubAnimation. Inside gsap.context(fn, root) create gsap.timeline({paused: true}), add the to/from/fromTo tween with cloned vars and overwrite false, then force the first render (totalTime(1e-6, true), totalTime(0, true)) so start values are captured and lazy writes are flushed. render uses totalTime(time, true), or render(time, true, true) when forced. revert drops the timeline reference and calls context.revert(). Without duration the tween takes fillDuration. Then src/operation/tween.ts: require a timeline action, erase to and from, resolve chains with resolvePropertyValues called in this file, assert vars and ease (gsap.parseEase returns undefined for unknown names), warn and return on an empty selection. When GSAP is loaded do everything synchronously; otherwise await loadGsap and stop when action.runId changed or the action is inactive. Bind, and pass the remover to action.addRunCleanup. Export from the barrel, add RESOLVING_FIELDS.tween, run npm run metadata and generate-schema, regenerate the operations README.

**Files:** 

- src/util/gsap/scrub-layer.ts
- src/operation/tween.ts
- src/operation/index.ts
- src/operation/README.md
- src/lint/resolving-fields.ts
- src/test/unit/util/gsap/scrub-layer.spec.ts
- src/test/unit/operation/tween.spec.ts


**Tests:** 

- scrub-layer.spec.ts: given a from tween, when the layer is created, then the start state is written before the call returns
- scrub-layer.spec.ts: given delay and repeat -1, when rendered at a time, then the value matches timeline seconds
- scrub-layer.spec.ts: given a reverted layer, when render is called, then nothing is written
- scrub-layer.spec.ts: given selector text in vars, when built, then only elements inside the root match
- tween.spec.ts: given only to, only from, or both, when run, then to, from or fromTo is built
- tween.spec.ts: given no duration, when run in a 4 second action, then the tween lasts 4 seconds
- tween.spec.ts: given no duration in an open-ended action, when run, then it throws and asks for one
- tween.spec.ts: given GSAP is loaded, when run, then it returns synchronously
- tween.spec.ts: given the action ended while GSAP loaded, when loading finishes, then nothing is built
- tween.spec.ts: given an unknown ease, when run, then it throws with the name
- tween.spec.ts: given an event action, when run, then it throws and names GsapController as the alternative
- tween.spec.ts: given the operation data, when run, then to and from are erased and the configured vars are unchanged


**Exit criteria:** Specs, lint conformance spec and operations-readme spec green.

##### 1.8 revertTweens and loadGsap

**Idea:** I1

**Tier:** standard

**Description:** revertTweens reverts what tween (and later runChoreography) bound for this.action and this.runId, now. Keep the removers per action run in a WeakMap in src/util/gsap/run-tweens.ts that tween also uses, so the run cleanup and revertTweens share one idempotent remover. loadGsap awaits the core and the named plugins, checks the names against the loader's list, and erases plugins. Export, metadata, schema, README.

**Files:** 

- src/util/gsap/run-tweens.ts
- src/operation/revert-tweens.ts
- src/operation/load-gsap.ts
- src/operation/tween.ts
- src/operation/index.ts
- src/operation/README.md
- src/test/unit/operation/revert-tweens.spec.ts
- src/test/unit/operation/load-gsap.spec.ts


**Tests:** 

- revert-tweens.spec.ts: given a tween of this run, when run as an end operation, then the element is restored before the next operation
- revert-tweens.spec.ts: given another action's tween on the same element, when run, then that tween stays
- revert-tweens.spec.ts: given revertTweens ran, when the run cleanup follows, then nothing is reverted twice
- load-gsap.spec.ts: given an init action, when it resolves, then a following tween runs synchronously
- load-gsap.spec.ts: given an unknown plugin, when run, then it throws and lists the known names


**Exit criteria:** Specs green; both operations appear in metadata, schema and README.

##### 1.9 Engine integration and path independence

**Idea:** I1

**Tier:** hard

**Description:** Integration spec with a real engine from EngineFactory, a manual position source or the RAF set-up of frame-parameters.spec.ts, createManualFrameScheduler and the real gsap. Cover every row of the I1 semantics table that jsdom can show. Add a fast-check property: random overlapping actions and seek paths give the same inline styles as a fresh engine sent straight to the position. Fix what it finds in the registry or the run cleanup.

**Files:** 

- src/test/integration/gsap-tween.spec.ts
- src/test/integration/gsap-path-independence.spec.ts
- src/util/scrub-registry.ts
- src/action/timeline-action.ts


**Tests:** 

- gsap-tween.spec.ts: given back-to-back actions on one element, when playback crosses from one to the other, then the second starts from the authored state
- gsap-tween.spec.ts: given a paused engine, when seeking backwards inside the action, then the style matches the target position
- gsap-tween.spec.ts: given a loop, when it wraps, then the tween restarts and no tween accumulates over 100 wraps
- gsap-tween.spec.ts: given an active tween, when stop, switchTimeline or destroy runs, then the element is restored and gsap.globalTimeline has no children
- gsap-tween.spec.ts: given loadGsap in initActions and a deep link, when init resolves, then the tween state is right in the first frame
- gsap-tween.spec.ts: given gsap cannot be imported, when the action starts, then the engine emits error and playback goes on
- gsap-tween.spec.ts: given two engines on a page, when one is destroyed, then the other's tween stays
- gsap-path-independence.spec.ts: given any seek path, when it ends at a position, then the styles equal those of a fresh engine at that position


**Exit criteria:** Both specs green and stable over 20 runs.

##### 1.10 Lint rules for tween vars

**Idea:** I1

**Tier:** standard

**Description:** In src/lint/rules.ts report E341 for each problem of findTweenVarsProblems in to and from of tween (skip chain strings), with the full JSON path, and E342 when both are missing. Add seeded corpus cases and list the codes in the README lint section.

**Files:** 

- src/lint/rules.ts
- src/test/unit/lint/lint-configuration.spec.ts
- src/test/unit/lint/seeded-corpus.spec.ts
- README.md


**Tests:** 

- lint-configuration.spec.ts: given a tween with onComplete, when linted, then E341 names the path of the key
- lint-configuration.spec.ts: given a tween with neither to nor from, when linted, then E342 is reported
- lint-configuration.spec.ts: given a chain as the whole value of to, when linted, then neither code is reported
- seeded-corpus.spec.ts: given the seeded gsap mistakes, when linted, then each is found once


**Exit criteria:** Lint specs and the published lint entry spec green.

##### 1.11 Documentation and first browser checks

**Idea:** I1

**Tier:** mechanical

**Description:** README section 'GSAP animations': install, licence paragraph, loadGsap, the tween clock, 'the action covers the visible period', overlap rules, allowed vars, when to use animate instead. Update CLAUDE.md (peer dependency, src/util/gsap, scrub registry, run cleanup, new operations, lint codes), CHANGELOG with '### Breaking', TESTING-GUIDE. Create specs/010-gsap-integration/browser-checklist.md and browser-check/index.html with the I1 items, in the form of spec 009. Add a member of the new public types to mainConsumer and runtimeConsumer in check-dist-types.ts.

**Files:** 

- README.md
- CLAUDE.md
- CHANGELOG.md
- specs/TESTING-GUIDE.md
- specs/010-gsap-integration/browser-checklist.md
- specs/010-gsap-integration/browser-check/index.html
- src/tools/type-tools/check-dist-types.ts


**Tests:** 

- No new spec: check:types covers the declarations, operations-readme.spec.ts the README


**Exit criteria:** All gates green after npm run build; the owner has run the I1 items in Chrome.


#### 2. Host choreographies and GsapController

**Goal:** Host code registers GSAP timelines by name; configuration scrubs them through an action or a parameter target; the linter checks the names.

**Estimate:** 3 days for one developer with an AI assistant

**Increments:** 

##### 2.1 The choreographies registration

**Idea:** I2

**Tier:** standard

**Description:** Add IChoreography, IChoreographyContext and TChoreographyClass to src/util/gsap/types.ts, `choreographies` to IEligiusResourceRegistrations, 'choreography' to TRegisteredResourceKind, and getChoreographyNames to both importers (optional on IResourceImporter). checkShape 'choreography': a class whose prototype has build. Override never applies (extend the renderer check). In configuration-resolver.ts extend describeNonOperation and assertProviderOverride with messages that point to runChoreography.

**Files:** 

- src/util/gsap/types.ts
- src/types.ts
- src/importer/registration-shape.ts
- src/importer/eligius-resource-importer.ts
- src/importer/create-importer.ts
- src/configuration/configuration-resolver.ts
- src/test/unit/importer/eligius-resource-importer.spec.ts
- src/test/unit/importer/create-importer.spec.ts
- src/test/unit/configuration/configuration-resolver.spec.ts
- src/test/unit/util/gsap/gsap-structural-types.spec.ts


**Tests:** 

- eligius-resource-importer.spec.ts: given a plain function under choreographies, when constructed, then it throws and names the entry
- eligius-resource-importer.spec.ts: given a built-in name and override true, when constructed, then it still throws
- create-importer.spec.ts: given choreographies, when getChoreographyNames is called, then the names are listed
- configuration-resolver.spec.ts: given a choreography name as an operation systemName, when resolved, then the error points to runChoreography
- gsap-structural-types.spec.ts: given a class typed with the real gsap, when registered, then typecheck passes


**Exit criteria:** Importer and resolver specs green; no gsap type in dist declarations.

##### 2.2 The runChoreography operation

**Idea:** I2

**Tier:** standard

**Description:** Add createChoreographyLayer to scrub-layer.ts: look the class up with lookupNamedEntry and services.getImport, check the shape, construct it with the eventbus, call build inside the context, check that it returned an animation (totalTime and revert are functions), pause it off, nest it in the layer timeline, and collect targets through getChildren(true, true, false) and targets(). A failing build reverts the context and the error names the choreography. The operation mirrors tween (timeline action only, synchronous when loaded, run cleanup, shared run-tweens map); options are chain-resolved, checked for unsafe keys and passed as a frozen copy. RESOLVING_FIELDS, metadata, schema, README.

**Files:** 

- src/util/gsap/scrub-layer.ts
- src/operation/run-choreography.ts
- src/operation/index.ts
- src/operation/README.md
- src/lint/resolving-fields.ts
- src/test/unit/operation/run-choreography.spec.ts


**Tests:** 

- run-choreography.spec.ts: given a registered class, when run, then build gets gsap, element, root, options and the action length
- run-choreography.spec.ts: given selector text in build, when run, then elements outside the engine root are untouched
- run-choreography.spec.ts: given a timeline with a call(), when scrubbed both ways, then the callback never fires
- run-choreography.spec.ts: given an unknown name, when run, then it throws with a did-you-mean
- run-choreography.spec.ts: given build throws half-way, when run, then the element is restored and the error names the choreography
- run-choreography.spec.ts: given build returns undefined, when run, then it throws and explains the contract
- run-choreography.spec.ts: given revertTweens, when it runs in the end operations, then the choreography is reverted too


**Exit criteria:** Specs and conformance green.

##### 2.3 Manually driven animations in the scrub registry

**Idea:** I1

**Tier:** hard

**Description:** Add IScrubRegistry.add(build): IScrubHandle. Handles sort before every position-bound animation, take part in overlap groups, and keep their time across rebuilds. setTime clamps to [0, duration], renders at once and, in a group, renders the later members again with force. remove() reverts and rebuilds the rest. When a bound animation in the group is built, a handle is rendered at its current time, since it has no start position. Handles alone need no frame subscription.

**Files:** 

- src/util/scrub-registry.ts
- src/types.ts
- src/test/unit/util/scrub-registry-handles.spec.ts


**Tests:** 

- scrub-registry-handles.spec.ts: given a handle and a bound animation on one property, when the handle's time changes, then the bound animation's value stays
- scrub-registry-handles.spec.ts: given a handle at 0.5 seconds, when a bound animation on its element is removed, then the handle shows 0.5 seconds again
- scrub-registry-handles.spec.ts: given only handles, when added, then no frame subscription is made
- scrub-registry-handles.spec.ts: given a removed handle, when setTime is called, then nothing happens


**Exit criteria:** All scrub registry specs green, including phase 1's.

##### 2.4 GsapController

**Idea:** I1

**Tier:** standard

**Description:** src/controllers/gsap-controller.ts in the mould of LottieController: configurationKeys in interface order, copy data in init, validate that exactly one of to/from and choreography is given, register the target before loading, one pending value (the last wins), attach generation, self-detach on failure. Parameters: progress (times the total duration; refused for repeat -1) and time. A non-finite number throws. Detach unregisters first, then removes the handle. Register in the barrel, ctrls-metadata, controllers README.

**Files:** 

- src/controllers/gsap-controller.ts
- src/controllers/index.ts
- src/controllers/README.md
- src/test/unit/controllers/GsapController.spec.ts
- src/test/unit/controllers/configuration-keys.spec.ts


**Tests:** 

- GsapController.spec.ts: given animateParameter on progress, when frames move, then the style follows the ramp
- GsapController.spec.ts: given a value set while GSAP loads, when loading finishes, then it is applied
- GsapController.spec.ts: given detach while loading, when loading finishes, then nothing is built
- GsapController.spec.ts: given a failed load, when attach rejects, then the target name can be used again
- GsapController.spec.ts: given repeat -1, when progress is set, then it throws and names time as the alternative
- GsapController.spec.ts: given detach, when the release frame follows, then the element stays restored
- GsapController.spec.ts: given both to and choreography, when init runs, then it throws


**Exit criteria:** Specs, configuration-keys and conformance green.

##### 2.5 Lint for choreography names

**Idea:** I2

**Tier:** standard

**Description:** ILintOptions.customChoreographies, a stub class and set in lint-importer.ts, context in lint-configuration.ts, and rule E321 for a literal choreography in runChoreography and in addControllerToElement after a literal getControllerInstance of GsapController. Run the vars checks (E341) on GsapController's to and from as well. Only when the option is given; skip chains.

**Files:** 

- src/lint/types.ts
- src/lint/lint-importer.ts
- src/lint/lint-configuration.ts
- src/lint/rules.ts
- src/test/unit/lint/lint-configuration.spec.ts
- src/test/unit/lint/conformance.spec.ts
- src/test/unit/lint/resolver-parity.spec.ts
- src/test/unit/lint/seeded-corpus.spec.ts


**Tests:** 

- lint-configuration.spec.ts: given customChoreographies without the used name, when linted, then E321 has a did-you-mean
- lint-configuration.spec.ts: given no customChoreographies option, when linted, then no E321 is reported
- lint-configuration.spec.ts: given a GsapController with innerHTML in to, when linted, then E341 is reported
- resolver-parity.spec.ts: given a choreography name as a systemName, when linted, then E001 carries the resolver's message


**Exit criteria:** Lint specs and test:published green.

##### 2.6 Integration spec and documentation

**Idea:** I2

**Tier:** standard

**Description:** Integration spec with both importers, a choreography in an action and a GsapController with animateParameter, overlapping on one element, under seek, loop and destroy. README: 'Extending Eligius' table, choreographies, the build contract (may run again, no side effects, callbacks do not fire), GsapController against tween, the TypeScript alias for typeof gsap. CHANGELOG, CLAUDE.md, checklist items for I2.

**Files:** 

- src/test/integration/gsap-choreography.spec.ts
- README.md
- CLAUDE.md
- CHANGELOG.md
- specs/010-gsap-integration/browser-checklist.md
- specs/010-gsap-integration/browser-check/index.html


**Tests:** 

- gsap-choreography.spec.ts: given a choreography and a tween on one element, when seeking anywhere, then the result equals a fresh engine at that position
- gsap-choreography.spec.ts: given createImporter with choreographies, when the engine runs, then the choreography is scrubbed
- gsap-choreography.spec.ts: given destroy, when it resolves, then no GSAP animation is left


**Exit criteria:** All gates green; phase releasable.


#### 3. Flip-animated jumps

**Goal:** Navigations, timeline switches and, on request, seeks morph the layout. A tween always wins over a morph on the same element.

**Estimate:** 5 days for one developer with an AI assistant

**Increments:** 

##### 3.1 Jump bracket in the engine

**Idea:** I5

**Tier:** hard

**Description:** Add IJump and the events jumpStart and jumpEnd. seek() (after its early returns), navigate() and switchTimeline() increase _jumpDepth when called and decrease it in the finally of the scheduled command. _beginJump(jump) returns a serial: it emits jumpStart when no bracket is open, else it updates the open jump and keeps its `from`; it resets completed. Call it just before seekStart in _seekSourceAndReconcile, and in _switchTimeline after the reachability check, before previousSource.deactivate(). _completeJump(serial) marks success only for the latest serial: in _finishSeek where seekComplete is emitted, and after _reconcileActions in the switch. When the depth reaches 0 and a bracket is open, emit jumpEnd(jump, completed), after _releaseFrameHold. destroy() drops an open bracket silently. No jump code runs for loop wraps, playback, stop or pause. Do not forward to the eventbus.

**Files:** 

- src/types.ts
- src/eligius-engine.ts
- src/test/unit/eligius-engine-jump.spec.ts


**Tests:** 

- eligius-engine-jump.spec.ts: given a seek, when it settles, then the order is jumpStart, seekStart, routeChange, seekComplete, time, jumpEnd(true)
- eligius-engine-jump.spec.ts: given a route on another timeline, when navigating, then jumpStart comes before the old actions end and jumpEnd after the new starts began
- eligius-engine-jump.spec.ts: given a second seek during slow end operations, when both settle, then there is one jumpStart and one jumpEnd(true) with the first `from` and the last `to`
- eligius-engine-jump.spec.ts: given stop during a seek, when it settles, then jumpEnd reports false
- eligius-engine-jump.spec.ts: given an unreachable route, when navigate rejects, then no jumpStart is emitted
- eligius-engine-jump.spec.ts: given a source whose seek rejects, when it settles, then jumpEnd reports false
- eligius-engine-jump.spec.ts: given switchTimeline to the current timeline, when it resolves, then no bracket is opened
- eligius-engine-jump.spec.ts: given a loop wrap, when it happens, then no jump event is emitted
- eligius-engine-jump.spec.ts: given destroy during a jump, when it completes, then nothing is emitted afterwards


**Exit criteria:** New spec and all existing engine, navigate, frame and route specs green without edits to them.

##### 3.2 Jumps in the engine services

**Idea:** I5

**Tier:** standard

**Description:** IEngineServices.onJump(observer) and getCurrentJump(). EngineServices subscribes to the engine's two events in setEngine, tracks the current jump (set before observers run, cleared before the end observers run), isolates throwing observers with console.error, and removes everything on dispose. A custom engine that never emits them just never jumps. Add throwing versions to createUnavailableServices, and emitJumpStart/emitJumpEnd to createMockServices.

**Files:** 

- src/engine-services.ts
- src/test/fixtures/engine-services-factory.ts
- src/test/unit/engine-services.spec.ts
- src/test/unit/fixtures/engine-services-factory.spec.ts


**Tests:** 

- engine-services.spec.ts: given an observer, when the engine jumps, then start and end are called with the jump
- engine-services.spec.ts: given a throwing observer, when the engine jumps, then the others are still called
- engine-services.spec.ts: given a jump in progress, when getCurrentJump is called, then it returns the jump and undefined afterwards
- engine-services.spec.ts: given dispose, when the engine jumps, then no observer is called


**Exit criteria:** Services specs green.

##### 3.3 External writers in the scrub registry

**Idea:** I5

**Tier:** hard

**Description:** Add IScrubRegistry.addWriter({targets, finish}). When a build targets an element of a writer, revert the new build, remove and finish that writer, and build again, so start values are never read from a half-finished morph. dispose() finishes all writers. finish() runs once and its errors are logged. Writers never take part in overlap groups.

**Files:** 

- src/util/scrub-registry.ts
- src/types.ts
- src/test/unit/util/scrub-registry-writers.spec.ts


**Tests:** 

- scrub-registry-writers.spec.ts: given a writer on an element, when an animation is bound to it, then the writer is finished before the final build
- scrub-registry-writers.spec.ts: given a writer on other elements, when an animation is bound, then the writer goes on
- scrub-registry-writers.spec.ts: given dispose, when writers are active, then each is finished once
- scrub-registry-writers.spec.ts: given a removed writer, when an animation is bound, then finish is not called


**Exit criteria:** All scrub registry specs green.

##### 3.4 Flip runner and fake Flip

**Idea:** I5

**Tier:** hard

**Description:** src/util/gsap/flip-runner.ts: captureFlip(Flip, elements) and runFlip(services, Flip, capture, queryTargets, options). runFlip queries the targets again, leaves out elements for which isAnimating is true, does nothing when none are left, calls Flip.from with the explicit targets (without them GSAP animates the detached old nodes), registers a writer whose finish sets progress(1) and kills, and removes the writer on completion. Returns a handle with finish(). Add IFlipStatic, IFlipState and IFlipCapture (opaque) to the types and the mirror spec. createFakeFlip in gsap-factory.ts records calls and can complete a Flip.

**Files:** 

- src/util/gsap/flip-runner.ts
- src/util/gsap/types.ts
- src/test/fixtures/gsap-factory.ts
- src/test/unit/util/gsap/flip-runner.spec.ts
- src/test/unit/util/gsap/gsap-structural-types.spec.ts


**Tests:** 

- flip-runner.spec.ts: given an element replaced by one with the same data-flip-id, when run, then the new element is passed as a target
- flip-runner.spec.ts: given an element driven by a tween, when run, then it is left out
- flip-runner.spec.ts: given a running Flip, when a tween is bound to one of its elements, then the Flip is finished first
- flip-runner.spec.ts: given the Flip completes, when a tween is bound later, then finish is not called
- flip-runner.spec.ts: given finish is called twice, when run, then the second call does nothing


**Exit criteria:** Specs green; check:types green.

##### 3.5 FlipController

**Idea:** I5

**Tier:** hard

**Description:** Attach loads the core and Flip (attach generation, self-detach on failure), then observes jumps. On start: ignore kind 'seek' unless seeks is true, capture the elements matching selector inside the selected element, drop any older capture; the capture completes a running Flip, so drop that handle. On end with completed false: drop the capture. With true: mark it ready and call services.requestFrame(). In the next frame, phase overlay, run the Flip and drop the capture. Detach removes observer and listener, finishes a running Flip and drops the capture. Never key on the frame's cause: a navigation that starts playback reports 'start'. Validate duration (finite, 0 or more) and ease. configurationKeys, barrel, ctrls-metadata, controllers README.

**Files:** 

- src/controllers/flip-controller.ts
- src/controllers/index.ts
- src/controllers/README.md
- src/test/unit/controllers/FlipController.spec.ts


**Tests:** 

- FlipController.spec.ts: given a navigation, when it completes, then getState ran at jumpStart and Flip.from in the overlay phase of the next frame
- FlipController.spec.ts: given a plain seek, when seeks is not set, then nothing is captured
- FlipController.spec.ts: given a jump that does not complete, when it ends, then the capture is dropped and Flip.from is not called
- FlipController.spec.ts: given a jump during a running Flip, when it starts, then one new capture replaces the old Flip
- FlipController.spec.ts: given no matching elements, when the engine jumps, then nothing is captured
- FlipController.spec.ts: given detach between jumpEnd and the frame, when the frame runs, then no Flip starts
- FlipController.spec.ts: given detach while Flip loads, when loading finishes, then no observer is registered


**Exit criteria:** Specs, configuration-keys and conformance green.

##### 3.6 captureFlipState and playFlip

**Idea:** I5

**Tier:** standard

**Description:** captureFlipState adds flipState (null when services.getCurrentJump() is set, or when nothing matches); playFlip erases flipState and its options, does nothing for null, and otherwise runs the Flip at once through runFlip. captureFlipState loads Flip when needed (then asynchronous; the documentation asks for loadGsap with plugins ['Flip']). An element that a tween started earlier in the same list drives is left out. Keep flipState opaque so no gsap type reaches the data interface. Barrel, metadata, schema, README.

**Files:** 

- src/operation/capture-flip-state.ts
- src/operation/play-flip.ts
- src/operation/index.ts
- src/operation/README.md
- src/test/unit/operation/capture-flip-state.spec.ts
- src/test/unit/operation/play-flip.spec.ts


**Tests:** 

- capture-flip-state.spec.ts: given a jump in progress, when run, then flipState is null
- capture-flip-state.spec.ts: given Flip is loaded, when run, then it returns synchronously with a state
- play-flip.spec.ts: given a null flipState, when run, then no Flip starts and the keys are erased
- play-flip.spec.ts: given a class change between the pair, when run, then Flip.from gets the captured state and the current targets
- play-flip.spec.ts: given no captureFlipState before it, when run, then it throws and names the missing operation


**Exit criteria:** Specs green; W110 reports playFlip without its partner.

##### 3.7 Flip against real jumps and tweens

**Idea:** I5

**Tier:** hard

**Description:** Integration spec with a real engine, routes, a manual frame scheduler, the fake Flip and the real gsap core. Cover the I5 rows jsdom can show, above all the order of tween writes and Flip in one frame, and two engines sharing an eventbus.

**Files:** 

- src/test/integration/gsap-flip.spec.ts


**Tests:** 

- gsap-flip.spec.ts: given a route whose action starts a tween, when navigating, then the tween is rendered before Flip.from and its element is left out
- gsap-flip.spec.ts: given a route on another timeline, when navigating, then the capture sees the old timeline's elements
- gsap-flip.spec.ts: given slow end operations, when navigating, then Flip.from runs after the new starts began
- gsap-flip.spec.ts: given three quick navigations, when they settle, then there is one Flip from the first picture
- gsap-flip.spec.ts: given two engines on one eventbus, when one navigates, then only its FlipController captures
- gsap-flip.spec.ts: given destroy during a Flip, when it resolves, then the Flip is finished and nothing is held


**Exit criteria:** Spec green and stable over 20 runs; all routing specs green.

##### 3.8 Documentation and browser checks for Flip

**Idea:** I5

**Tier:** mechanical

**Description:** README: 'Animated jumps' with data-flip-id rules, seeks, what is not animated, 'tween wins', synchronous operations between the pair, late asynchronous starts, the video caveat. Jump events in the engine event table. CHANGELOG, CLAUDE.md, TESTING-GUIDE (fake Flip, emitJump helpers), checklist items and page variants.

**Files:** 

- README.md
- CLAUDE.md
- CHANGELOG.md
- specs/TESTING-GUIDE.md
- specs/010-gsap-integration/browser-checklist.md
- specs/010-gsap-integration/browser-check/index.html


**Tests:** 

- No new spec: documentation only


**Exit criteria:** The owner has run the I5 items in Chrome; failures are fixed or documented.


#### 4. ScrollTrigger position source

**Goal:** A pinned, smoothed, route-snapping scroll source with exact seeks. Starts with a browser gate, because jsdom cannot prove the base assumptions.

**Estimate:** 4 days for one developer with an AI assistant; half a day if the gate fails

**Increments:** 

##### 4.1 Browser gate

**Idea:** I4

**Tier:** standard

**Description:** A standalone page (no Eligius) with gsap and ScrollTrigger from node_modules, a pinned section and buttons. Record in browser-gate.md, for Chrome, Firefox and Safari: (a) an instant programmatic scroll does not start a snap when snapTo returns the current progress for that offset; (b) a user scroll still snaps, touch included; (c) disable(true) and enable restore pin and spacer without a jump; (d) killing a running snap tween holds the offset; (e) refresh after a content height change keeps the offset. (a) and a user snap worked in jsdom with stubbed metrics. If (a) or (d) fails, drop `snap`. If (c) fails, drop `pin`. If both go, stop the phase: ScrollPositionSource already covers the rest.

**Files:** 

- specs/010-gsap-integration/browser-check/scroll-gate.html
- specs/010-gsap-integration/browser-gate.md


**Tests:** 

- No spec: jsdom has no layout. The recorded browser results are the test


**Exit criteria:** Every item has a pass or fail per browser, and the owner has confirmed which options stay.

##### 4.2 Route positions for position sources

**Idea:** I4

**Tier:** hard

**Description:** Duck-typed capability like setEngineRoot: a source with setRoutePositions(positions) gets the sorted positions of the current timeline's routes, frozen, or an empty array. Call it right after the active source and _currentTimelineUri are set: in _initializeTimelineProvider and in _switchTimeline before the source is seeked. A shared source is told again for each timeline.

**Files:** 

- src/eligius-engine.ts
- src/timelineproviders/types.ts
- src/test/unit/eligius-engine-routes.spec.ts


**Tests:** 

- eligius-engine-routes.spec.ts: given a source with setRoutePositions, when init runs, then it gets the first timeline's sorted route positions
- eligius-engine-routes.spec.ts: given a switch, when the new source is seeked, then it already has its route positions
- eligius-engine-routes.spec.ts: given a timeline without routes, when it becomes active, then its source gets an empty list
- eligius-engine-routes.spec.ts: given a source without the method, when init runs, then nothing changes


**Exit criteria:** Engine specs green.

##### 4.3 Source core: lifecycle, seek, boundaries, pin

**Idea:** I4

**Tier:** hard

**Description:** src/timelineproviders/position-sources/scroll-trigger-position-source.ts extends BasePositionSource and implements ISeekable, not exported from the barrel yet. doInit loads core and ScrollTrigger, resolves selector and scroller, rejects when missing or when the element's document is not the page's document, and creates one disabled trigger. startTicking enables and updates it, applies a position sought while inactive, and reports the offset synchronously. suspend keeps the pin and ignores scrolls. Deactivate disables with revert. seek clamps, scrolls the scroller itself with behavior 'instant' (not trigger.scroll, which follows CSS smooth scrolling), remembers {offset, exact position} and calls setPosition synchronously in every state. Port the boundary, loop, end tolerance and exact-position rules of ScrollPositionSource, using trigger.start and trigger.end. onRefresh scrolls again to a remembered exact position. destroy kills only its own trigger. Never call page-global ScrollTrigger methods.

**Files:** 

- src/timelineproviders/position-sources/scroll-trigger-position-source.ts
- src/util/gsap/types.ts
- src/test/fixtures/gsap-factory.ts
- src/test/unit/timelineproviders/position-sources/scroll-trigger-position-source.spec.ts


**Tests:** 

- scroll-trigger-position-source.spec.ts: given a seek to a position between pixels, when the scroll event follows, then the exact position is still reported
- scroll-trigger-position-source.spec.ts: given a seek while inactive, when activated, then the first position is the sought one
- scroll-trigger-position-source.spec.ts: given the same seek twice, when done, then nothing further changes
- scroll-trigger-position-source.spec.ts: given suspend, when the user scrolls, then no position is emitted and the pin stays
- scroll-trigger-position-source.spec.ts: given deactivate, when done, then the trigger is disabled with revert and the position is 0
- scroll-trigger-position-source.spec.ts: given loop, when the end is reached, then the order is end, 0, start, instant scroll
- scroll-trigger-position-source.spec.ts: given destroy while loading, when loading finishes, then no trigger is created
- scroll-trigger-position-source.spec.ts: given an element of another document, when init runs, then it rejects and names the iframe limit
- scroll-trigger-position-source.spec.ts: given gsap is missing, when init runs, then it rejects with the install hint


**Exit criteria:** Spec green; every behaviour listed for ScrollPositionSource in its own spec has a counterpart.

##### 4.4 Snap to routes

**Idea:** I4

**Tier:** hard

**Description:** snap 'routes' or seconds, always with 0 and the duration, deduplicated and clamped. Pass ScrollTrigger one snapTo function that returns the given progress unchanged while the source is not active or the scroller is still at the last programmatic offset, else the nearest snap point; inertia off. seek, suspend and deactivate kill a running snap tween (getTween(true) returns a number when there is none). When the offset is within 1 px of a snap point's offset, report the snap point's exact position: otherwise pixel rounding leaves the engine just before the route, with the previous route current. setRoutePositions updates the points without a new trigger.

**Files:** 

- src/timelineproviders/position-sources/scroll-trigger-position-source.ts
- src/test/unit/timelineproviders/position-sources/scroll-trigger-position-source-snap.spec.ts


**Tests:** 

- scroll-trigger-position-source-snap.spec.ts: given a programmatic offset, when snapTo is asked, then it returns the same progress
- scroll-trigger-position-source-snap.spec.ts: given a user scroll, when snapTo is asked, then it returns the nearest route
- scroll-trigger-position-source-snap.spec.ts: given a snapped offset rounded down, when reported, then the position is exactly the route's
- scroll-trigger-position-source-snap.spec.ts: given a running snap, when seek is called, then the snap tween is killed
- scroll-trigger-position-source-snap.spec.ts: given a paused source, when snapTo is asked, then the scroll is left alone
- scroll-trigger-position-source-snap.spec.ts: given no routes, when activated, then snapping uses only 0 and the duration


**Exit criteria:** Spec green; scroll-gate items (a) and (d) hold with the real source.

##### 4.5 Smoothing

**Idea:** I4

**Tier:** hard

**Description:** smoothing > 0: an update starts one gsap.to on a private proxy towards the target position (overwrite: true on the proxy only), whose onUpdate calls setPosition and the boundary check. The last step reports the exact target. seek, suspend, deactivate, loop and destroy kill it synchronously, so no late position follows. Activation reports the current offset without smoothing. ScrollTrigger's own scrub is not used, because its tween cannot be replaced synchronously.

**Files:** 

- src/timelineproviders/position-sources/scroll-trigger-position-source.ts
- src/test/unit/timelineproviders/position-sources/scroll-trigger-position-source-smoothing.spec.ts


**Tests:** 

- scroll-trigger-position-source-smoothing.spec.ts: given smoothing, when the user scrolls, then positions rise to exactly the target
- scroll-trigger-position-source-smoothing.spec.ts: given a running smoothing, when seek is called, then only the sought position is reported afterwards
- scroll-trigger-position-source-smoothing.spec.ts: given a running smoothing, when suspended, then the position stays where it is
- scroll-trigger-position-source-smoothing.spec.ts: given smoothing reaches the duration, when it lands, then end is emitted once
- scroll-trigger-position-source-smoothing.spec.ts: given destroy, when the ticker runs on, then no position is reported and no proxy tween is left


**Exit criteria:** Spec green.

##### 4.6 Register the source

**Idea:** I4

**Tier:** standard

**Description:** Export class and config type from src/timelineproviders/index.ts, add the name to builtInProviderNames in the same order, add ScrollTriggerPositionSource: ['selector'] to REQUIRED_PROVIDER_SETTINGS, document the keys on IPositionSourceConfig, regenerate the schema.

**Files:** 

- src/timelineproviders/index.ts
- src/lint/built-in-names.ts
- src/configuration/configuration-resolver.ts
- src/configuration/types.ts
- src/test/unit/lint/conformance.spec.ts
- src/test/unit/configuration/configuration-resolver.spec.ts
- src/test/unit/engine-factory-position-source.spec.ts


**Tests:** 

- configuration-resolver.spec.ts: given a timeline override without selector, when resolved, then the error names the path
- engine-factory-position-source.spec.ts: given the system name, when providers are created, then the source gets the options and the duration
- conformance.spec.ts: given the runtime importer, when names are compared, then the lint list is equal


**Exit criteria:** All gates, test:published and check:types green.

##### 4.7 Scroll source with routes and history

**Idea:** I4

**Tier:** hard

**Description:** Integration spec with a real engine, routes, routeHistory, the fake ScrollTrigger and stubbed metrics: navigation, snapping and URL writes together, and a second timeline on another source.

**Files:** 

- src/test/integration/scroll-trigger-source.spec.ts


**Tests:** 

- scroll-trigger-source.spec.ts: given smoothing and snap, when navigating to a route, then the actions in between never start and the URL is pushed once
- scroll-trigger-source.spec.ts: given a user scroll that snaps to a route, when it lands, then that route is current and history is replaced, not pushed
- scroll-trigger-source.spec.ts: given Back, when the hash changes, then the engine is exactly at the route
- scroll-trigger-source.spec.ts: given a switch to another timeline, when it completes, then the trigger is disabled
- scroll-trigger-source.spec.ts: given a tween in a scrolled action, when scrolling back, then the style matches the position


**Exit criteria:** Spec green; route-navigation-sources and route-history specs green.

##### 4.8 Documentation and browser checks for scrolling

**Idea:** I4

**Tier:** mechanical

**Description:** README: position source table, options, choosing between the two scroll sources, one pin element per timeline, unpinning on stop, the iframe limit, GSAP's page-wide listeners, content height changes. CHANGELOG, CLAUDE.md, checklist items and page variant.

**Files:** 

- README.md
- CLAUDE.md
- CHANGELOG.md
- specs/010-gsap-integration/browser-checklist.md
- specs/010-gsap-integration/browser-check/index.html


**Tests:** 

- No new spec: documentation only


**Exit criteria:** The owner has run the I4 items in Chrome, Firefox and Safari, one of them on a touch device.


#### 5. Hand-off and release

**Goal:** Eligian can adopt the pack from one document, and the release is checked as a whole.

**Estimate:** 1.5 days for one developer with an AI assistant

**Increments:** 

##### 5.1 Eligian hand-off

**Idea:** shared

**Tier:** mechanical

**Description:** specs/010-gsap-integration/eligian-handoff.md, self-contained, in the form of the spec 009 hand-off: new names with positional parameter order, the choreography resource kind (extensions import, bundler map, lint option), timeline syntax needs for ScrollTriggerPositionSource, the gsap-not-installed check, codes E321, E341, E342, the CHANGELOG migration table, example JSON output, and the licence and standalone-bundle notes. No change in the Eligian repository.

**Files:** 

- specs/010-gsap-integration/eligian-handoff.md


**Tests:** 

- No new spec: documentation only


**Exit criteria:** Every name, order and code in it matches the generated metadata and the source.

##### 5.2 Whole-pack example and published checks

**Idea:** shared

**Tier:** standard

**Description:** Add one configuration that uses every new name to the lint fixtures: it must lint clean and validate against the JSON schema. Extend the published spec with a runtime import of every new export, and the type consumers with a choreography class and the new source config.

**Files:** 

- src/test/fixtures/lint-configuration-factory.ts
- src/test/unit/lint/gsap-pack.spec.ts
- src/test/published/gsap-exports.spec.ts
- src/tools/type-tools/check-dist-types.ts


**Tests:** 

- gsap-pack.spec.ts: given a configuration with every new operation, controller and source, when linted, then there are no diagnostics
- gsap-pack.spec.ts: given the same configuration, when validated against the schema, then it is valid
- gsap-exports.spec.ts: given eligius and eligius/runtime, when compared, then both export the same new names


**Exit criteria:** npm run build, test:published and check:types green.

##### 5.3 Release checklist run

**Idea:** shared

**Tier:** mechanical

**Description:** The owner runs the full checklist in Chrome, Firefox and Safari. Record results and turn each failure into a fix or a documented limit. Write the spec 010 README with the verdict, set the version, and make the CHANGELOG entry final.

**Files:** 

- specs/010-gsap-integration/browser-checklist.md
- specs/010-gsap-integration/README.md
- CHANGELOG.md
- package.json
- package-lock.json


**Tests:** 

- No new spec: manual browser results


**Exit criteria:** Every checklist item has a result per browser; all gates green.


### Risks

- Start values: a tween captures the element's state when it is built. Code that changes the same property during the action (`setStyle`, jQuery `animate`, CSS transitions on that property) is overwritten and then discarded by the revert. Documented, not detected.
- Rebuild cost: an overlapping group is rebuilt whenever a member comes or goes. Research measured about 6 ms per 100 elements in jsdom for one build and revert, so a large overlapping group can miss a frame. Independent tweens are not affected.
- A choreography's `build` can run more than once. A host that adds listeners or DOM in it will leak or duplicate them.
- The jump bracket touches the transport code of `src/eligius-engine.ts`. Existing specs must stay green unedited, and the depth and serial rules need careful review.
- Flip measures layout, which jsdom lacks. Correct order is proven by specs, correct geometry only by the browser checklist.
- Asynchronous end operations show a half-changed layout before the morph, and a video route can show one frame of the new layout first. Neither can be fixed without delaying the jump.
- ScrollTrigger is the least proven part. Snap, pin and touch momentum depend on real scrolling. The gate in 4.1 decides, and the phase can shrink or stop without affecting the others.
- ScrollTrigger keeps window and document listeners after its last trigger is killed. Only a page-global call removes them, which a library must not make.
- GSAP is not open source. A licence change, or a stricter reading of the clause on no-code animation tools, would affect hosts and Eligian. It stays an optional peer for that reason.
- Forced rendering uses `Animation.render(time, suppressEvents, force)`. It is in the 3.15.1 type declarations, but a minor GSAP release could change it. The mirror spec and the overlap specs would catch that.
- A host bundle that ends up with two copies of gsap would tween with one and register plugins on the other. Choreographies get the loaded instance to avoid it, and the documentation says so.
- Without `loadGsap` in `initActions`, the first tween of a deep link shows the untweened state until GSAP has loaded.

### Open decisions

- LOUD, changes the I1 sketch: `tween` does not go through `animateParameter`, and its clock is seconds since the action started, not progress. Evidence: the parameter registry writes once more after the end operations (`src/util/parameter-registry.ts:374-387`), and GSAP's `progress()` covers one repeat only. Does the owner agree?
- LOUD, changes the I1 sketch: the revert is automatic at the end of the action run, and `revertTweens` is only for ordering inside the end operations. Recommended, because a forgotten end operation would otherwise leave a tween behind.
- No option to keep the end state after the action. Recommended: leave it out and document 'the action covers the visible period'. Eligian authors may ask for it.
- The name `choreographies` for the I2 registration. `timelines`, `effects` and `animations` already mean something else in Eligius or GSAP.
- `FlipController` ignores plain `seek()` calls unless `seeks` is true, because a scrubber sends a stream of them. Is that the right default for the owner's 'a seek or route change' wording?
- Release rhythm: one minor version per phase (recommended, each phase is releasable) or one release after phase 5.
- `IFrame` support for tweens and Flip: supported if the checklist passes, or documented as untested? ScrollTrigger is refused there in any case.
- Peer range `^3.15.1` against the exact pins used for jquery and lottie-web. The caret is recommended, since hosts often use GSAP themselves and an exact pin would block their updates.
- Should content height changes refresh the scroll source by themselves (a `ResizeObserver`)? Left out: GSAP refreshes on load and window resize, and the source on activation.
- Not verified here: how webpack and Vite treat the dynamic import when gsap is not installed (only esbuild was tested), and prototype pollution inside GSAP's plugin parsers beyond the shapes the research probed. The vars checker refuses unsafe keys regardless.
- The licence position of standalone bundles that contain GSAP, for Eligian's bundler, needs the owner's own reading or advice from Webflow.
