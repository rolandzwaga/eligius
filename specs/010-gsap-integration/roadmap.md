# Spec 010: GSAP integration roadmap

Date: 2026-12-23. Baseline: eligius 4.6.1, gsap 3.15.1.

## Summary

Eligius stays the master clock. GSAP becomes an optional peer that renders what the engine position says.

| Idea | Verdict | What ships |
|---|---|---|
| I1 position-bound tweens | Engine code, phase 1 | Operations `tween` and `loadGsap`, a run cleanup on timeline actions, an internal tween registry |
| I2 host timelines | Engine code, phase 2 | Importer map `choreographies`, operation `runChoreography`, lint code E321 |
| I5 Flip-animated jumps | Engine events plus recipe, phase 3 | Events `jumpStart` and `jumpEnd`, recipe `src/recipes/gsap/flip-jumps.ts` |
| I4 ScrollTrigger source | Browser gate, phase 4; **dropped by the owner on 2026-12-24** | A gate page and the measurements; no source code. Phase 5 is not run |

Size: 25 increments (7 hard) for phases 1 to 4, 30 (9 hard) with phase 5, and four owner browser sessions.

## Decision record

### Scope and assumptions

- Scope: I1, I2, I4, I5. Out of scope, with what a later version would need: I3 (a clocked `IFramePositionSource` around a GSAP timeline), SplitText, an easing bridge, Observer and Draggable input, a reduced-motion policy.
- W1 to W4 stand. None was overturned.
- Hypotheses: H1 holds in jsdom (browser cost is a checklist item). H2 is overturned. H3 holds. H4 holds only with an allowlist and without plugin keys. H5 holds. H6 is unproven and gated. H7 is false as stated. H8 holds for tweens; Flip and ScrollTrigger need fakes. H9: limits are documented.

### Packaging decision

Built-in names in the core, GSAP loaded on demand.

- The dynamic import already keeps GSAP out of every bundle that does not use it.
- Metadata, JSON schema, lint built-ins, the fluent API and Eligian's registry are generated from `src/operation/*.ts` and `src/controllers/*.ts`. A separate entry needs a second channel for each.
- Eligian's bundler imports every non-host name from `eligius/runtime`.
- The engine changes (run cleanup, jump events) have to land in the core in any case.
- Cost: every new name is a Breaking registration. This roadmap adds three operation names (`tween`, `loadGsap`, `runChoreography`) and no controller or provider name.

### What changed against the owner's sketch

1. **No `GsapController`, no `animateParameter`.** The registry releases a binding in the next frame and then writes once more (`src/util/parameter-registry.ts:369-387`), after the end operations. A revert in the end operations is undone. A controller also starts at time 0 and waits for a frame; frames are held while a navigation is pending (`src/eligius-engine.ts:988-990`, `:1304`).
2. **Time, not progress.** The tween's time is `position - action.start` in seconds, clamped to the action length. `delay`, `repeat`, `repeat: -1` and `stagger` then behave; GSAP's `progress()` covers one iteration only.
3. **Automatic revert.** The tween is reverted inside `end()`, before the end operations run. No end operation is needed.

### What the critics changed

| Finding | Answer in this roadmap |
|---|---|
| Timing, plan A: attach renders time 0 and waits for a held frame | `bind` renders at `services.getPosition()` in the same call. No frame is needed for the first picture. |
| Timing, plans A and B: "same position, same picture" is false for overlapping writers | Two tweens that claim the same property of the same element are never built together. Order is by action start, then name, never by path. A choreography claims its whole element subtree. |
| Timing, plan B: group rebuild makes elements jump and costs a quadratic number of builds | Overlap groups, forced writes, handles and writers are cut. |
| Timing: host timelines differ between playback and deep link; fix by priming | Re-measured for this roadmap: priming makes playback and a direct jump agree (0.3125), but a backward render gives 0.875, and a resting inner tween gives 0.75 after playback against 0.5 after a jump. This is GSAP's own behaviour for tweens that overlap in time on one property. Priming is not built. The contract forbids such overlaps inside one choreography; sequential and staggered steps were measured exact on all three paths. |
| API, plan A: the vars denylist lets `{"remove": 1}` and `{"click": 1}` through | Allowlist. A key that is a member of the element throws. Re-run today: `{"remove": 1}` removed the element at `totalTime(0.3)`. |
| API, plan A: E320 is filtered by Eligian | New codes only: E321, E340, E341, E342. |
| API, plan B: a missing peer in an init action rejects `engine.init()` (`src/eligius-engine.ts:1812`) | `loadGsap` never rejects. `tween` never returns the loading promise. |
| API, plan B: `captureFlipState` breaks the metadata rules | The pair is host code in the recipe, without metadata. |
| API, plan B: a browser-dependent allowlist fails a whole operation list | Unsafe names throw. An unknown CSS name warns and is skipped. |
| Value, plan A: the `tween` shorthand was dropped | `tween` is the product. |
| Value, plan B: 36 increments, 15 hard; hand-off in the last phase | 25 increments, 7 hard, for phases 1 to 4. Hand-off, CHANGELOG and version in every releasing phase. |
| Value, both: a superseded seek does not wait for an action that is already ending (`_cancelPendingStarts`, `src/eligius-engine.ts:1462`, `:2720-2724`) | The cleanup runs when `active` becomes false, not when the end operations settle. A tween cannot outlive `end()`. |
| Value and timing: I5 misses a navigation to the current route (`_updateRoute` returns early, `src/eligius-engine.ts:2562-2566`) | `jumpStart` is emitted next to `seekStart`, independent of `routeChange`. |
| Timing, plan B: one bracket per chain of commands can stay open for seconds | One bracket per command, with an id. The recipe keeps the first capture across superseding jumps. |

## Goals and non-goals

**Goals**

- Inside an active action a tween's picture depends only on the timeline position and the configuration.
- Outside its action a tween leaves no trace: the element has its authored style.
- Nothing GSAP creates outlives its action run, and nothing outlives the engine.
- Hosts without GSAP build, type-check, lint and run unchanged.
- JSON vars cannot call code or write HTML.

**Non-goals**

- Keeping a tween's end state after its action. A seek past the action never runs it, so the picture would depend on the path. Let the action cover the whole visible period.
- Two tweens writing one property of one element at the same time.
- Plugin keys in JSON vars (`motionPath`, `drawSVG`, `morphSVG`, `text`). A choreography can use any plugin the host registered.
- `GsapController`, `FlipController`, a built-in ScrollTrigger source.
- Flip on loop wraps, stop, keyboard steps and scroll jumps. Exit animations for removed elements.
- ScrollTrigger in an iframe window.
- Changes to `animate`, `animateWithClass`, `animateParameter` or the parameter registry.

## Packaging and licence

**package.json**

```json
"peerDependencies": {"gsap": "^3.15.1"},
"peerDependenciesMeta": {"gsap": {"optional": true}},
"devDependencies": {"gsap": "3.15.1"}
```

The peer entry is required: tsdown bundles an imported package that is only a devDependency. `tsdown.config.ts:31` becomes `external: ['lottie-web', 'jquery', 'gsap', /^gsap\//]`. `exports`, `typesVersions` and `sideEffects` do not change. Phase 3 adds `src/recipes` to `files`.

**Where the code lives**

| Part | File | Exported |
|---|---|---|
| Loader | `src/util/gsap/gsap-loader.ts` | internal; the only file with `import('gsap')` |
| Structural types | `src/util/gsap/types.ts` | internal in phase 1; choreography types public from phase 2 (type-only, `eligius` and `eligius/runtime`) |
| Vars check | `src/util/gsap/tween-vars.ts` | internal, DOM-free, shared with `eligius/lint` |
| Tween registry | `src/util/gsap/tween-registry.ts` | internal, no gsap import |
| Layers | `src/util/gsap/tween-layer.ts` | internal |
| Operations | `src/operation/{tween,load-gsap,run-choreography}.ts` | `src/operation/index.ts` |
| Recipes | `src/recipes/gsap/*.ts` | npm `files`, not built into `dist` |

Rules: never export a helper from the operation, controller or provider barrels. Nothing reachable from `src/configuration/configuration-resolver.ts` or `src/engine-services.ts` imports the loader. Data interfaces type vars as `Record<string, unknown>` and never name a GSAP type.

**Loader**

```ts
let core: IGsapCore | undefined;
let loading: Promise<IGsapCore> | null = null;
export const getImportedGsap = (): IGsapCore | undefined => core;
export function importGsap(): Promise<IGsapCore> {
  loading ??= import('gsap').then(
    module => (core = (module.gsap ?? module.default) as IGsapCore),
    (error: unknown) => {
      loading = null;
      throw new Error(
        'GSAP is an optional peer dependency of Eligius. Install it with: npm install gsap',
        {cause: error}
      );
    }
  );
  return loading;
}
```

(Changed 2026-12-24: the import is inside a `try` block, because webpack fails a build on `.then(ok, fail)` when the package is missing; esbuild accepts both.) Eligius registers no plugin. A host that uses plugins in a choreography calls `gsap.registerPlugin` on the instance the choreography receives.

**Licence text for the README and the hand-off** (a reading of the text, not legal advice)

- GSAP is not part of Eligius and is not open source. The application installs it under Webflow's "Standard no charge" licence, which allows commercial use including all plugins.
- That licence prohibits use, without written consent, in tools that let users build visual animations without code. A visual editor built on Eligius metadata that authors GSAP animations needs its own licence check.
- A standalone bundle (a host's, or one made by Eligian's bundler) is part of a website, which the licence permits. It needs no warning in the documentation.

## API design

### Run cleanup (`src/action/types.ts`, `src/action/timeline-action.ts`)

```ts
interface ITimelineAction {
  /**
   * Calls `cleanup` once, synchronously, the moment run `runId` ends: inside
   * `end()`, right after `active` becomes false and before the end operations.
   * When that run is already over, `cleanup` runs at once.
   * @returns A function that removes a cleanup that has not run
   */
  addRunCleanup(runId: number, cleanup: () => void): () => void;
}
```

Cleanups of one run are called in reverse registration order. A throwing cleanup is logged and the others still run.

### Engine services (`src/engine-services.ts`)

```ts
interface IEngineServices {
  /** `engine.position` at call time; 0 without an active source */
  getPosition(): number;
  /** Runs `callback` once when the engine's services are disposed; returns a remover */
  onDispose(callback: () => void): () => void;
}
```

Both are required members (Breaking for hand-written doubles).

### Operations (`@category Animation`)

```ts
export interface ITweenOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** GSAP vars to animate from. @type=ParameterType:object @erased */
  from?: Record<string, unknown>;
  /** GSAP vars to animate to. @type=ParameterType:object @erased */
  to?: Record<string, unknown>;
}
export const tween: TOperation<ITweenOperationData, Omit<ITweenOperationData, 'from' | 'to'>>;

/** For initActions: waits until GSAP is imported. Never rejects. */
export const loadGsap: TOperation<TOperationData>;

export interface IRunChoreographyOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** @required @erased */
  choreography: string;
  /** @type=ParameterType:object @erased */
  options?: Record<string, unknown>;
}
export const runChoreography: TOperation<IRunChoreographyOperationData, Omit<IRunChoreographyOperationData, 'choreography' | 'options'>>;
```

Positional order for Eligian (public API): `tween(from, to)`, matching `animateParameter(target, parameter, from, to)`; `runChoreography(choreography, options)`.

`tween` rules:

- `from` only is `gsap.from` (towards the authored state), `to` only is `gsap.to`, both is `gsap.fromTo` with the timing keys in `to`. Neither throws.
- Without `duration` the tween fills its action. An open-ended action requires `duration`.
- Only in the start operations of a timeline action. An empty selection warns and does nothing.
- Chains in `from` and `to` are resolved with `resolvePropertyValues`, then checked.
- It always returns synchronously.

### Tween vars (`src/util/gsap/tween-vars.ts`)

| Class | Keys | Result |
|---|---|---|
| Timing | `duration`, `delay`, `ease`, `repeat`, `repeatDelay`, `yoyo`, `easeReverse`, `yoyoEase`, `stagger`, `keyframes`, `easeEach` | allowed |
| GSAP CSS aliases | `x`, `y`, `z`, `xPercent`, `yPercent`, `scale`, `scaleX`, `scaleY`, `rotation`, `rotationX`, `rotationY`, `rotationZ`, `rotate`, `rotateX`, `rotateY`, `rotateZ`, `skew`, `skewX`, `skewY`, `translateX`, `translateY`, `translateZ`, `transformOrigin`, `svgOrigin`, `smoothOrigin`, `transformPerspective`, `force3D`, `autoAlpha`, `alpha` (gsap `CSSPlugin.js:33`, `:1592`) | allowed |
| CSS | `--*`, and a key for which `typeof element.style[key] === 'string'`, except `cssText` | allowed |
| `attr` | an object without `on*`, `style`, `src`, `srcdoc`, `href`, `xlink:href`, `srcset`, `poster`, `data`, `action`, `formaction` | allowed |
| Unsafe | `__proto__`, `constructor`, `prototype`, `on*`, `cssText`, non-JSON values | throws, lint E341 |
| Control | `paused`, `lazy`, `overwrite`, `immediateRender`, `runBackwards`, `startAt`, `inherit`, `id`, `data`, `callbackScope`, `repeatRefresh`, `reversed`, `scrollTrigger`, `modifiers`, `endArray` | throws, lint E341 |
| Not reproducible | a string containing `random(`, `stagger.from: 'random'` | throws, lint E341 |
| Element member | `key in element`: `remove`, `click`, `innerHTML`, `textContent`, `className`, `scrollTop`, `value` | throws at run time |
| Unknown | anything else | one warning with a did-you-mean, key skipped |
| Ease | a name for which `gsap.parseEase` returns `undefined` (measured for `'nope'`) | throws when GSAP is loaded, else reported |

Relative values (`+=100`) are allowed: every run starts from the reverted element. GSAP mutates vars, so every build gets a deep copy; `overwrite: false` and `lazy: false` are always set.

### Tween registry (internal)

```ts
interface ITweenLayer { render(time: number): void; revert(): void }
interface ITweenClaim { element: Element; subtree: boolean; properties: ReadonlySet<string> | 'all' }
interface ITweenBinding {
  action: ITimelineAction;
  runId: number;
  claims: readonly ITweenClaim[];
  build(): ITweenLayer;
  onError(error: Error): void;
}
function getTweenRegistry(services: IEngineServices): { bind(binding: ITweenBinding): () => void };
```

- One registry per `IEngineServices` (WeakMap), disposed through `services.onDispose`.
- `bind` builds, renders at `clamp(services.getPosition() - start, 0, length)` at once, and registers its remover with `action.addRunCleanup`.
- Frames: phase `update`, only when `frame.cause !== 'frame' || frame.positionDelta !== 0`, only for the binding's timeline.
- Property groups: every transform alias is `transform`; `autoAlpha` is `opacity` and `visibility`; `attr` keys are `attr:<name>`.
- Conflict: claims meet on an element and share a property group. The binding with the lower `action.duration.start` wins, then the lower action name, then id. The other waits unbuilt until the winner is removed. Each pair is reported once.

### Choreographies (phase 2)

```ts
export interface IChoreographyContext<TGsap = IGsapCore> {
  readonly gsap: TGsap;                              // the instance Eligius imported
  readonly element: HTMLElement;                     // first selected element; selector text resolves inside it
  readonly elements: readonly HTMLElement[];
  readonly options: Readonly<Record<string, unknown>>;
  readonly duration: number | undefined;             // action length in seconds; undefined when open-ended
}
export interface IChoreography<TGsap = IGsapCore> {
  build(context: IChoreographyContext<TGsap>): IGsapAnimation;
}
export type TChoreographyClass = new () => IChoreography<any>;
```

- `IEligiusResourceRegistrations.choreographies`, kind `'choreography'`, shape: a class with `build` on its prototype. `getChoreographyNames()` on both importers, optional on `IResourceImporter`. `override` never applies.
- Contract for `build`: no side effects (it may run more than once); animate only `element` and what is inside it; callbacks and `.call()` never fire; do not let two tweens overlap in time on one property of one element.
- The choreography's time is seconds since the action start. A shorter one rests at its end; a longer one is cut off.

### Jump events (phase 3, `src/types.ts`)

```ts
export interface IJump {
  readonly id: number;
  readonly kind: 'seek' | 'navigate' | 'switch';
  readonly fromTimelineUri: string;
  readonly fromPosition: number;
  readonly toTimelineUri: string;
  readonly toPosition: number;
  readonly routeName?: string;
}
// EngineEvents
jumpStart: [jump: IJump];                    // the DOM is still as it was
jumpEnd: [jump: IJump, completed: boolean];  // ends settled and starts begun, or the jump gave up
```

Every `jumpStart` is followed by exactly one `jumpEnd` with the same jump, unless the engine is destroyed first. A superseding jump may start before the superseded one ends. Not forwarded to the eventbus.

### Flip recipe (phase 3)

```ts
export function createFlipJumps(options: {
  Flip: IFlipLike;
  selector?: string;                              // default '[data-flip-id]'
  kinds?: readonly IJumpLike['kind'][];           // default ['navigate', 'switch']
  vars?: Record<string, unknown>;                 // Flip.from vars
}): {
  connect(engine: IJumpEngineLike): () => void;
  operations: {captureFlipState: THostOperation; playFlip: THostOperation};
};
```

### Lint codes

| Code | Meaning | Phase |
|---|---|---|
| E340 | `tween` or `runChoreography` outside the start operations of a timeline action | 1, 2 |
| E341 | a var in `from` or `to` that is certainly refused | 1 |
| E342 | `tween` with neither `from` nor `to` | 1 |
| E321 | `choreography` not in `customChoreographies` (only when the option is given) | 2 |

E111, E120 and W110 come from metadata. W150 follows `RESOLVING_FIELDS`, which gains `tween: ['from', 'to']` and `runChoreography: ['options']`.

## Semantics tables

`t` is `clamp(position - action.start, 0, action.end - action.start)`.

### I1: `tween`

| Situation | Engine | GSAP is told | On screen | Released |
|---|---|---|---|---|
| Before the action | nothing | nothing | authored style | - |
| Action start | start operations run; `tween` binds | build a paused timeline in a context, flush, `totalTime(t, true)` | state for the current position, in the same task | nothing |
| Each frame while playing | `update` phase | `totalTime(t, true)` | exact at display rate; the start is up to one source tick late, never replayed | nothing |
| A navigation waits for a slow source or a video `play()` | frames go on (increment 1.0) | `totalTime(t, true)` | tweens follow the timeline that is on screen | nothing |
| Frames held (a seek or switch is moving the position) | no frames | nothing | bound tweens keep their last picture; a tween bound meanwhile is right when bound | nothing |
| Pause | dispatches to the exact position, `pause` frame | one write | exact paused state | nothing |
| Resume | `start` frame | one write | continues | nothing |
| Seek inside the action | `seek` frame | one write, forwards or backwards | state at the target | nothing |
| Seek into the action | ends others, then starts it | build, render at the target | same as playback at that position | nothing |
| Seek or jump over the action | a seek does not start it; a skipped playback range starts and ends it back to back | nothing, or build then revert | no trace | the layer |
| Action end (crossing, seek out) | `end()` runs the cleanup, then the end operations | `context.revert()` | authored style; end operations see the authored element | the layer |
| Loop wrap | covered actions end and restart; an open-ended action from 0 stays active | revert and rebuild, or `totalTime(0)` | state at 0 | the old run's layer |
| Natural end | actions ending at or before the duration end; later ones stay active | revert, or rest | authored style, or the last state | ended layers |
| Stop | ends active actions one after another (`src/eligius-engine.ts:2422-2429`) | revert as each ends | authored style; an action waiting behind a slow end shows its `t = 0` state until its turn | all layers |
| `switchTimeline`, route on another timeline | ends the old timeline's actions first | revert | authored style, then the new timeline | old layers |
| Deep link | a navigation right after `init()` | as a seek | with `loadGsap` in `initActions`, right before the first frame | as a seek |
| Conflict | the later-starting tween waits | not built | the earlier action's tween; the other from the moment the first ends | nothing; reported once |
| Element removed mid-action | nothing | keeps writing to the detached element | nothing | at action end |
| Destroy | actions ended (no frame needed), then services disposed | revert; dispose reverts leftovers | container emptied | everything |
| GSAP missing | `tween` returns; the import fails | nothing | authored style | nothing; reported per attempt, the next tween retries |
| GSAP still loading | `tween` returns at once; binds when loaded if the run is current | build then | authored style until then | nothing |
| Two engines | one registry each | shared GSAP, contexts scoped to each root | independent | per engine |
| Iframe window | frames from the factory window | tween on an element of another document (worked in jsdom) | checklist item 6 | as above |

Authoring rule that follows: a tween is in effect only while its action is active. An entrance needs an element that the action creates, or an authored hidden state. A `from` on an element that is visible before the action blinks.

### I2: `runChoreography`

As I1, with these differences.

| Situation | Difference |
|---|---|
| Build | host code inside `gsap.context(fn, element)`; a throwing build reverts the context and the operation throws, naming the choreography |
| Claim | every selected element and everything inside it, all properties |
| Callbacks | never fire (`suppressEvents` is always true) |
| Sequential and staggered steps | exact on playback, direct seek and backward seek (measured) |
| Two tweens overlapping in time on one property | not supported: GSAP gives 0.75 after playback and 0.5 after a direct jump for the same time |
| Unknown name, wrong shape | throws synchronously, with a did-you-mean |

### I5: jump events and the Flip recipe

| Situation | Engine | GSAP is told | On screen | Released |
|---|---|---|---|---|
| Action start, frames, pause, resume | no jump | nothing; a running flip plays on the wall clock | normal | nothing |
| Navigate on the same timeline (also to the current route), Back, Forward, menu | `jumpStart`, `seekStart`, reconcile, `seekComplete`, `time`, `jumpEnd(true)`, one frame | `Flip.getState` at `jumpStart`; `Flip.from` with newly queried targets in the first `overlay` frame | layout morphs | the state, in that frame |
| Route on another timeline, `switchTimeline` | `jumpStart` before the old source is deactivated; `jumpEnd(true)` after the new starts began | as above | morph between elements that share a `data-flip-id` | the state |
| Plain `seek()` | `jumpStart` and `jumpEnd` with kind `seek` | nothing with the default `kinds` | snaps | nothing |
| Superseding jumps | one `jumpEnd(false)` per superseded jump | first capture kept | one morph from the first picture | the state |
| Failed or stopped jump | `jumpEnd(false)` | nothing | no morph | the state |
| Jump during a running flip | new bracket | the old flip is finished first, then `getState` | next morph starts from the finished layout | the old flip |
| Loop wrap, stop, keyboard and scroll jumps | no bracket | nothing | snaps | nothing |
| Tween on a flipped element | not detected | both write one transform | undefined; documented: flip a wrapper, tween a child | - |
| Asynchronous end operations | `jumpEnd` waits for them | capture was taken before | a half-changed layout can paint first | the state |
| Asynchronous start operations | not awaited | flip measures before they finish | late elements appear without a morph | the state |
| Video source that must start | frames run from `timelineChange`, before `play()` resolves (increment 1.0) | `Flip.from` in the first frame after `jumpEnd(true)` | morphs without waiting for `play()`; a slow `seeked` still delays it | the state |
| Disconnect, destroy | listeners removed | running flip finished and killed | final layout | everything |
| Two engines | one `connect` each | selector queried inside each `engineRoot` | independent | per engine |

### I4: ScrollTrigger source (only if phase 5 runs)

| Situation | Source | ScrollTrigger is told | On screen |
|---|---|---|---|
| Activate | reports the current offset synchronously | enable, update | actions at that offset |
| Scroll while active | `setPosition` from the offset, or from its own smoothing tween | reads only | follows |
| Pause | ignores updates | snap returns its input; own tweens killed | holds |
| Seek, navigate | instant scroll, exact position remembered, `setPosition(p)` synchronously | own tweens killed; snap returns its input at the programmatic offset | exactly `p` |
| End, loop | `end`; with loop: 0, `start`, instant scroll to 0 | - | restarts |
| Content height changes | refreshes its range | `refresh()` | position kept |
| Stop, switch away | inactive, position 0 | disabled | as `ScrollPositionSource` |
| Destroy | - | `kill(true)` on its own trigger only | GSAP's page-wide listeners stay (documented) |
| Iframe window | `init()` rejects | - | clear error |

## Configuration examples

Fragments of one `IEngineConfiguration`. The operations do not exist yet, so these are not validated against a build; phase 1 turns them into fixtures.

### Making GSAP available

`npm install gsap`. Eligius imports it on first use. A page without a bundler needs an import map for `gsap`. Preload it in an init action:

```json
{
  "initActions": [
    {
      "id": "init-gsap", "name": "LoadGsap",
      "startOperations": [{"id": "i1", "systemName": "loadGsap", "operationData": {}}],
      "endOperations": []
    }
  ]
}
```

### I1: an entrance on an element the action creates

```json
{
  "id": "ta-title", "name": "ShowTitle", "duration": {"start": 2, "end": 10},
  "startOperations": [
    {"id": "s1", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
    {"id": "s2", "systemName": "setElementContent", "operationData": {"template": "<h1 id='title'>Hello</h1>", "insertionType": "append"}},
    {"id": "s3", "systemName": "selectElement", "operationData": {"selector": "#title"}},
    {"id": "s4", "systemName": "tween", "operationData": {
      "from": {"autoAlpha": 0, "y": 40, "duration": 0.6, "ease": "power2.out"}}}
  ],
  "endOperations": [
    {"id": "e1", "systemName": "selectElement", "operationData": {"selector": "#title"}},
    {"id": "e2", "systemName": "removeElement", "operationData": {}}
  ]
}
```

### I1: entrance and exit on an element of the layout

The stylesheet hides the element (`#badge {opacity: 0; visibility: hidden}`). Without `duration` the keyframes fill the action.

```json
{
  "id": "ta-badge", "name": "Badge", "duration": {"start": 12, "end": 20},
  "startOperations": [
    {"id": "b1", "systemName": "selectElement", "operationData": {"selector": "#badge"}},
    {"id": "b2", "systemName": "tween", "operationData": {
      "to": {"ease": "none", "keyframes": {
        "0%": {"autoAlpha": 0, "scale": 0.8},
        "10%": {"autoAlpha": 1, "scale": 1},
        "90%": {"autoAlpha": 1, "scale": 1},
        "100%": {"autoAlpha": 0, "scale": 0.8}}}}}
  ],
  "endOperations": []
}
```

### I2: a host choreography

```ts
import {EligiusResourceImporter, EngineFactory} from 'eligius';
import type {IChoreography, IChoreographyContext} from 'eligius';
import type {gsap} from 'gsap';

type TGsap = typeof gsap;

class ChartIntro implements IChoreography<TGsap> {
  build({gsap, element, options}: IChoreographyContext<TGsap>) {
    return gsap
      .timeline()
      .from('.bar', {scaleY: 0, transformOrigin: 'bottom', stagger: 0.1, duration: 0.8})
      .to(element, {backgroundColor: String(options.color), duration: 0.4});
  }
}

const importer = new EligiusResourceImporter({choreographies: {ChartIntro}});
const {engine} = new EngineFactory(importer, window, {routeHistory: true}).createEngine(configuration);
```

```json
{"id": "c2", "systemName": "runChoreography", "operationData": {
  "choreography": "ChartIntro", "options": {"color": "#224466"}}}
```

Lint: `lintConfiguration(configuration, {customChoreographies: ['ChartIntro']})`.

### I5: Flip around route changes

```html
<figure data-flip-id="photo" class="hero"></figure>
```

```ts
import {gsap} from 'gsap';
import {Flip} from 'gsap/Flip';
import {createFlipJumps} from './flip-jumps'; // copied from node_modules/eligius/src/recipes/gsap

gsap.registerPlugin(Flip);
const flip = createFlipJumps({Flip, vars: {duration: 0.5, ease: 'power2.inOut', absolute: true}});
const importer = new EligiusResourceImporter({operations: flip.operations});
const {engine} = new EngineFactory(importer, window, {routeHistory: true}).createEngine(configuration);
const disconnect = flip.connect(engine);
```

Inside one operation list (every operation between the pair must be synchronous):

```json
[
  {"id": "o1", "systemName": "selectElement", "operationData": {"selector": "#cards"}},
  {"id": "o2", "systemName": "captureFlipState", "operationData": {}},
  {"id": "o3", "systemName": "toggleClass", "operationData": {"className": "grid"}},
  {"id": "o4", "systemName": "playFlip", "operationData": {"duration": 0.5}}
]
```

### I4: only after the gate

A host class registered under `providers`, named by the host. The type-level key for the container is `container` (`src/configuration/types.ts:441`), not `containerProvider`.

```json
{
  "timelineProviderSettings": {
    "animation": {
      "positionSource": {"systemName": "ScrollTriggerPositionSource", "scroller": "#story", "timelineUri": "main", "snap": true, "smoothing": 0.4},
      "container": {"systemName": "DomContainerProvider", "selector": "#stage"}
    }
  }
}
```

## Migration

Existing configurations keep working. `animate` and `animateWithClass` stay as they are: use them for wall-clock effects such as a reaction to a click, and `tween` for motion that must follow pause, seek and scroll. Do not run either on an element while a tween writes the same property.

**CHANGELOG "### Breaking"** (minor versions, no shims)

| Version | Change | Migration |
|---|---|---|
| 4.7.0 | New built-in operation names `tween`, `loadGsap` | rename a host operation, or `override: true` |
| 4.7.0 | `ITimelineAction.addRunCleanup` is required | implement it in hand-written timeline actions and doubles |
| 4.7.0 | `IEngineServices.getPosition` and `onDispose` are required | add them to hand-written services doubles |
| 4.7.0 | New built-in operation name `runChoreography` | as above |

Additive: the optional `gsap` peer, `choreographies`, `getChoreographyNames?()`, `customChoreographies`, the lint codes, `jumpStart` and `jumpEnd`, `src/recipes` in the package, and (phase 5) `providers` on `EligiusResourceImporter`.

**Eligian hand-off** (`specs/010-gsap-integration/eligian-handoff.md`, self-contained, updated in the last increment of every releasing phase; the Eligian repository is never changed)

- Phase 1: regenerate metadata; `tween(from, to)` and `loadGsap()` with their positional order; add the two services members to the hand-written doubles (`else-if.spec.ts`, `runtime-concatenation.spec.ts`); a `gsap-not-installed` check for every name that loads GSAP, next to `lottie-web-not-installed`; codes E340 to E342 are not to be filtered; emit `loadGsap` in an init action when a program uses `tween`; the licence text.
- Phase 2: a host resource kind `choreography` in the extensions import, the bundler's importer map and the lint call (`customChoreographies`), following the `renderer` kind; E321.
- Phase 3: the jump events; the recipe needs host access to the engine, which Eligian has to offer before Eligian users can flip; `captureFlipState` and `playFlip` are host operations (`customOperations`).
- Phase 5: timeline syntax for a host position source (Eligian hard-codes source names today) and `customProviders`.

## Testing strategy

**Principle.** Tweens and choreographies run against the real gsap package under jsdom (no ticker needed). Flip and ScrollTrigger need layout, so they get fakes plus the manual checklist. No gsap mock in `src/test/setup.ts`.

| Idea | Real gsap under jsdom | Faked | Integration |
|---|---|---|---|
| I1 | layers, vars, `tween`, revert, leak checks | the loader's import, in its own spec files, for the missing and loading cases | `gsap-tween.spec.ts`, `gsap-tween-path-independence.spec.ts` (fast-check) |
| I2 | choreography builds | nothing | `gsap-choreography.spec.ts` |
| I5 | nothing | `createFakeFlip()` | `eligius-engine-jump.spec.ts`, `gsap-flip-jumps.spec.ts` |
| I4 | nothing | `createFakeScrollTrigger()`, stubbed scroll metrics that round to whole pixels | `gsap-scroll-trigger.spec.ts` |

**Guards.** Throwing mocks for `gsap`, `gsap/Flip` and `gsap/ScrollTrigger` in the four DOM-free specs; a published spec that imports every entry with those mocks and scans `dist`; a structural type mirror spec; `check:types` unchanged.

**jsdom limits.** Computed transforms are not matrices, so a tween on an element with an authored inline transform can do nothing: specs avoid it, the checklist covers it. A reverted element can keep an empty `style=""`.

**Leak check.** `gsap.globalTimeline.getChildren()` is empty after action end, after 100 loop wraps and after destroy.

**GSAP API facts** come from `node_modules/gsap/types` or Context7 (`/websites/gsap`), never from memory.

**Manual browser checklist** (`specs/010-gsap-integration/browser-checklist.md`, page `browser-check/index.html`; Chrome, Firefox, Safari)

1. Tween on transform and opacity: play, pause, drag the scrubber both ways, deep link; same style as a fresh engine at that position.
2. An element with an authored inline transform, and a `width: auto` tween.
3. 100 tweened elements while playing: scripting plus rendering per frame under 16 ms. One seek that ends and starts 4 tweens on 100 elements: record the task length.
4. A video-driven timeline: the tween follows pause and seek.
5. A navigation to a route whose source loads slowly: tweens on the old timeline keep moving until the switch, and are right afterwards.
6. An engine created with an iframe window: tween and revert.
7. GSAP missing: the presentation starts, one error is reported.
8. A deep link with and without `loadGsap` in `initActions`.
9. (Phase 2) A choreography with staggers and sequential steps under the scrubber.
10. (Phase 2) A language change that alters text width during a choreography: it is built again in the next frame.
11. (Phase 3) Menu click, Back, Forward and a deep link on one timeline; a click on the current route.
12. (Phase 3) A route on another timeline with a shared `data-flip-id`.
13. (Phase 3) A replaced element with the same `data-flip-id`; `absolute`, `scale`, `nested`.
14. (Phase 3) Rapid clicks, and a jump during a running flip.
15. (Phase 3) A flipped wrapper with a tweened child; the documented failure when both hit one element.
16. (Phase 3) A slow end operation and a video route (documented flash); no flash with a RAF source.
17. (Phase 4) The gate questions (a) to (h) in `browser-gate.md`.
18. (Phase 5) `seek()` and `navigate()` to a non-route position stay there for two seconds with snap on; the URL is not rewritten by a sweep.
19. (Phase 5) Touch momentum, browser scroll restoration on Back, a hidden tab, a content height change.

## Phased plan

### Phase 1: Position-bound tweens

Goal: A `tween` in the start operations of a timeline action shows the picture that belongs to the timeline position under playback, pause, seek, loop, stop, switch and deep link, and is reverted the moment the action ends. Releasable on its own as 4.7.0, with the Eligian hand-off.

Estimate: 5.5 days for one developer with an AI assistant (14 increments, 5 of them hard), plus one owner browser session of about one hour

#### 1.0 Hold frames only while the position moves

- Idea: shared. Tier: hard.
- Description: Owner decision 9 (2026-12-23): fix the freeze instead of documenting it. Today seek() and navigate() raise _pendingSeeks when they are CALLED and lower it when they settle (src/eligius-engine.ts:1161, :1304), and _isHoldingFrames (:988-990) holds every display frame meanwhile. So while a navigation waits for a route's slow source to initialise (_prepareProvider in _switchTimeline), or for a video play() after the route was reached, the timeline on screen keeps its picture frozen: tweens, animateParameter and CanvasController stop although the old timeline still plays.
  New rule: frames are held only while the position the source reports does not match the actions that were dispatched or reconciled for it.
  1. The hold of a seek (or same-timeline navigation) starts when its task starts moving the position, directly before seekStart in _seekSourceAndReconcile, not at the call. A command that is still queued, or that returns before seekStart, holds nothing.
  2. It ends when _finishSeek has settled, before a navigation activates the source (step.source.activate() in _navigate). In a cross-timeline navigation only _switching holds: from the deactivation of the old source to timelineChange, exactly as the public switchTimeline does, so neither _prepareProvider nor source.activate() holds frames. The 'seek' and 'switch' frames are still delivered once, before 'start'.
  3. A seek that is superseded after it moved the source but before it committed the position (the _isSuperseded return after _seekSource) leaves the source at a position nothing was reconciled for. Keep holding until the superseding command has committed a position, stopped the source or settled. The hold must always end: also when that command rejects (unreachable route, a source that fails to initialise), when it was a stop(), and on destroy.
  4. _endedAt must no longer be cleared at the call in seek() and navigate(), but when the hold starts. Otherwise a navigation called after a natural end shows position 0 (or an 'invalidate' frame at 0) while the next source loads, instead of the duration.
  5. A hold that ends must call _releaseFrameHold(), so an idle clock delivers a cause kept pending.
  Do not change the order of any engine event, the position token, _cancelPendingStarts, navigationPending or pushNavigationPending (RouteHistoryAdapter depends on them), the transport queue, or the public API. Still held on purpose: a seek within one timeline whose source needs time to seek (a video until 'seeked') or whose end operations are slow, and a switch after the old source was deactivated, because no correct picture exists then.
  Update the TypeDoc of seek(), navigate(), _pendingSeeks and _isHoldingFrames, the seek and switch rows of the frame table in README 'Frame clock and action progress' (add a row for a navigation to another timeline), the frame paragraph in CLAUDE.md, and add a '### Fixed' entry to CHANGELOG.md under the unreleased 4.7.0.
- Files: `src/eligius-engine.ts`, `src/test/unit/eligius-engine-frame.spec.ts`, `src/test/integration/frame-parameters.spec.ts`, `README.md`, `CLAUDE.md`, `CHANGELOG.md`
- Tests first:
  - src/test/unit/eligius-engine-frame.spec.ts: given a playing timeline and a navigate() to a route whose source has not finished init(), when frames are flushed, then 'frame' frames of the old timeline keep arriving with advancing positions
  - given that source then initialises, when the switch runs, then no frame arrives between the old source's deactivation and timelineChange and the next frame has cause 'switch' at the route
  - given a navigate() on a playing engine whose new source's activate() does not resolve yet, when frames are flushed, then one 'switch' frame at the route has been delivered before the activation resolves
  - given a same-timeline navigate() with play from a paused engine whose activate() does not resolve yet, then the 'seek' frame at the route has been delivered
  - given a seek() queued behind a slow transport command, when frames are flushed before its seekStart, then they are delivered
  - given a source that ended naturally, when navigate() waits for a slow source and requestFrame() is called, then the frame shows the duration, not 0
  - given a seek superseded after its source moved, by a navigation that waits for a slow source, when frames are flushed, then none shows the uncommitted position
  - given that superseding navigation rejects, when it has settled, then frames are delivered again
  - given destroy() during any of these holds, then no handler runs afterwards
  - src/test/integration/frame-parameters.spec.ts: given an animateParameter binding on the old timeline, when a navigation waits for a slow source, then the target keeps receiving new values
- Exit criteria: The new tests fail before the change and pass after it. All existing engine, frame, navigate, route and route-history specs are green without edits to existing tests; an existing test that asserts the old call-time hold may change only if it contradicts the new rule, and then the deviation names it. All gates green.

#### 1.1 GSAP as optional peer, with leak guards

- Idea: shared. Tier: mechanical.
- Description: Add gsap to package.json: devDependencies '3.15.1' (exact), peerDependencies '^3.15.1' (or the exact pin, see open decision 4), peerDependenciesMeta {gsap: {optional: true}}; update package-lock.json with the pinned npm (npm.cmd install). The peer entry is required: tsdown bundles an imported package that is only a devDependency. In tsdown.config.ts change `external` to ['lottie-web', 'jquery', 'gsap', /^gsap\//] wherever it is set. In .github/dependabot.yml add gsap next to jquery and lottie-web (major updates by hand). In the four DOM-free specs add one vi.mock per specifier ('gsap', 'gsap/Flip', 'gsap/ScrollTrigger') whose factory throws, copying the lottie-web mock next to it. Add a published spec that mocks the same three to throw, imports every package entry and scans dist/*.mjs. Do not add a gsap mock to src/test/setup.ts: later specs use the real package. No source file imports gsap yet.
- Files: `package.json`, `package-lock.json`, `tsdown.config.ts`, `.github/dependabot.yml`, `src/test/unit/lint/node-environment.spec.ts`, `src/test/published/lint-entry.spec.ts`, `src/test/unit/configuration/api/node-environment.spec.ts`, `src/test/unit/configuration-api.spec.ts`, `src/test/published/optional-gsap.spec.ts`
- Tests first:
  - src/test/published/optional-gsap.spec.ts: given gsap, gsap/Flip and gsap/ScrollTrigger throw on import, when eligius, eligius/runtime, eligius/metadata, eligius/lint and eligius/configuration-api are imported, then all load
  - src/test/published/optional-gsap.spec.ts: given the built files, when dist/*.mjs is scanned, then no file has a static import of gsap and none contains GSAP source
  - src/test/unit/lint/node-environment.spec.ts: given gsap throws on import, when a valid configuration is linted, then the diagnostics are unchanged
- Exit criteria: npm run typecheck, npm run lint, npm test -- --run, npm run test:published and npm run check:types are green; npm.cmd ls gsap shows 3.15.1.

#### 1.2 Structural GSAP types and loader

- Idea: I1. Tier: standard.
- Description: Create src/util/gsap/types.ts (internal in this phase, no gsap import): IGsapAnimation {totalTime(value: number, suppressEvents?: boolean): unknown; totalDuration(): number; paused(value: boolean): unknown; revert(): unknown; kill(): unknown}, IGsapTimeline (IGsapAnimation plus to, from, fromTo and add), IGsapContext {add, revert}, IGsapCore {timeline(vars?), context(func, scope?), parseEase(ease)}. Take every signature from node_modules/gsap/types, never from memory. Create src/util/gsap/gsap-loader.ts (internal) exactly as the Loader snippet in the roadmap: importGsap() caches the promise, uses the .then(ok, fail) form of loadLottie in src/controllers/lottie-controller.ts, clears the cache on failure and throws the install hint with the cause; getImportedGsap() returns the instance synchronously once a load resolved. This is the only file that may contain import('gsap'). Add a mirror spec in the mould of src/test/unit/controllers/lottie-structural-types.spec.ts: the real typeof gsap, Tween and Timeline types are assignable to the structural ones (one direction; the copies are subsets). Add a smoke spec against the real package. The missing-peer cases use vi.mock('gsap') with a throwing factory in their own spec file.
- Files: `src/util/gsap/types.ts`, `src/util/gsap/gsap-loader.ts`, `src/test/unit/util/gsap/gsap-loader.spec.ts`, `src/test/unit/util/gsap/gsap-loader-missing.spec.ts`, `src/test/unit/util/gsap/gsap-structural-types.spec.ts`
- Tests first:
  - src/test/unit/util/gsap/gsap-loader.spec.ts: given gsap is installed, when importGsap resolves, then getImportedGsap returns the same instance synchronously
  - gsap-loader.spec.ts: given two calls, when both resolve, then gsap was imported once
  - gsap-loader.spec.ts: given a paused timeline on a jsdom element inside the vmThreads pool, when totalTime is set forwards and backwards, then the inline style is exact without a ticker frame
  - src/test/unit/util/gsap/gsap-loader-missing.spec.ts: given the import fails, when importGsap is called, then it rejects with the install hint and the cause
  - gsap-loader-missing.spec.ts: given a failed load, when importGsap is called again, then it tries again
  - src/test/unit/util/gsap/gsap-structural-types.spec.ts: given the real gsap types, when assigned to the structural types, then typecheck passes
- Exit criteria: All gates green; npm run build then npm run check:types green with no gsap in the type consumers; import('gsap') occurs in gsap-loader.ts only.

#### 1.3 Run cleanup on timeline actions

- Idea: I1. Tier: hard.
- Description: Add to ITimelineAction (src/action/types.ts, required member) and TimelineAction: addRunCleanup(runId: number, cleanup: () => void): () => void. The cleanups of a run are called synchronously, once, in reverse registration order, inside end() directly after `this._active = false` and before the end operations are sequenced (src/action/timeline-action.ts:124-125), so they have run before end() returns, whatever the end operations do and also when the end is queued behind running start operations. When `runId !== this.runId || !this.active` at registration, the cleanup runs at once and a no-op remover is returned. The returned remover drops a cleanup that has not run. A throwing cleanup is logged with console.error and the others still run. Keep the list undefined until the first registration, so an action without cleanups allocates nothing and the order of start and end operations is untouched. Give createMockTimelineAction the same rules. TypeDoc on the interface member.
- Files: `src/action/types.ts`, `src/action/timeline-action.ts`, `src/test/fixtures/action-factory.ts`, `src/test/unit/action/timeline-action.spec.ts`, `src/test/unit/fixtures/action-factory.spec.ts`
- Tests first:
  - src/test/unit/action/timeline-action.spec.ts: given a cleanup for the current run, when end() is called, then it ran before end() returned and before the first end operation
  - given asynchronous start operations still running, when end() is called, then the cleanup runs at once and the end operations still wait for the start operations
  - given two cleanups, when the action ends, then they run in reverse registration order, once
  - given a run that is over or a stale runId, when a cleanup is added, then it runs at once
  - given a removed cleanup, when the action ends, then it does not run
  - given one cleanup throws, when the action ends, then the others run and the error is logged
  - given an end and a restart in one tick, when the new run registers a cleanup, then the old run's cleanup has run and the new one has not
  - given an action without cleanups, when it starts and ends, then the order of operations is unchanged
  - src/test/unit/fixtures/action-factory.spec.ts: given createMockTimelineAction, when end() is called, then registered cleanups follow the same rules
- Exit criteria: All action, engine and integration specs green without edits to existing tests.

#### 1.4 Engine services: position and dispose hook

- Idea: I1. Tier: standard.
- Description: Add two required members to IEngineServices (src/engine-services.ts): getPosition(): number returns engine.position at call time (add 'position' to TServicesEngine), and onDispose(callback: () => void): () => void registers a callback that dispose() runs once, after `_disposed` is set and before the parameter registry is disposed; each callback in its own try/catch with console.error; the returned function removes it; calling either member after dispose throws like every other lookup. Add throwing versions to createUnavailableServices. In createMockServices add the option `position` (default 0), make emitFrame update it from the frame's position, and add a helper dispose() that runs the onDispose callbacks. TypeDoc with @example on both members.
- Files: `src/engine-services.ts`, `src/test/fixtures/engine-services-factory.ts`, `src/test/unit/engine-services.spec.ts`, `src/test/unit/fixtures/engine-services-factory.spec.ts`
- Tests first:
  - src/test/unit/engine-services.spec.ts: given an engine at 3.5 s, when getPosition is called, then it returns 3.5
  - given onDispose callbacks, when the services are disposed, then each runs once and a throwing one does not stop the others
  - given a removed callback, when the services are disposed, then it does not run
  - given disposed services, when getPosition or onDispose is called, then it throws
  - src/test/unit/fixtures/engine-services-factory.spec.ts: given createMockServices({position: 2}), when emitFrame({position: 4}) runs, then getPosition returns 4
- Exit criteria: All gates green; the linter's node-environment spec still passes (createUnavailableServices is complete).

#### 1.5 Tween vars: allowlist, copy and property groups

- Idea: I1. Tier: standard.
- Description: Create src/util/gsap/tween-vars.ts: DOM-free, no gsap, jquery or operation import (the linter imports it in 1.11). Implement the table 'Tween vars' of the roadmap. (a) findTweenVarsProblems(vars, path): {path, message}[] reports what is refused whatever the element is: the Unsafe, Control and Not reproducible rows, the forbidden attr keys, and a duration, delay, repeatDelay or stagger number that is not finite or is negative. It recurses into keyframes (array form and percentage-object form), stagger and attr, and builds paths such as to.keyframes[1].onComplete. (b) assertTweenVars(vars, elements, path) throws the first problem of (a), then classifies every remaining top-level and keyframe key: timing keys, GSAP CSS aliases (take the list from node_modules/gsap/CSSPlugin.js:33 and :1592 and types/css-plugin.d.ts), keys starting with --, attr, and keys for which typeof element.style[key] === 'string' on every element are allowed; a key that is a member of an element (`key in element`) throws with the message that tween vars animate CSS properties, CSS variables and attributes only; any other key is dropped with one console.warn and a did-you-mean from the allowed names. It returns a fresh deep copy without the dropped keys. (c) getTweenPropertyGroups(from, to): Set<string>: every transform alias plus transform, translate, rotate and scale map to 'transform'; autoAlpha to 'opacity' and 'visibility'; alpha to 'opacity'; attr keys to 'attr:<name>'; other keys to themselves; keyframes contribute their keys; timing keys contribute nothing.
- Files: `src/util/gsap/tween-vars.ts`, `src/test/unit/util/gsap/tween-vars.spec.ts`
- Tests first:
  - src/test/unit/util/gsap/tween-vars.spec.ts: given {remove: 1}, {click: 1}, {replaceChildren: 'x'} or {innerHTML: '<b>'}, when asserted against an element, then it throws and names the key path
  - given the same keys and the real gsap, when the checked path is used, then assertTweenVars has thrown first and the element is still in the document
  - given cssText, a key starting with on, or a function value, when checked, then a problem is returned
  - given __proto__, constructor or prototype at depth two, when checked, then a problem with the full path is returned
  - given attr.onclick, attr.href or attr.style, when checked, then it is refused; given attr.cx, then it passes
  - given a random( string or stagger.from 'random', when checked, then it is refused with the reason
  - given paused, overwrite, scrollTrigger or startAt, when checked, then it is refused
  - given an unknown key such as opactiy, when asserted, then it is dropped with one warning that suggests opacity and the rest is returned
  - given transforms, colours, CSS variables, staggers and both keyframe forms, when asserted, then they pass and the result shares no object with the input
  - given frozen vars, when asserted, then the copy is writable
  - given {x: 1, rotation: 2} and {scale: 2}, when grouped, then both give 'transform'; given autoAlpha, then 'opacity' and 'visibility'
- Exit criteria: Spec green; the module has no import with a DOM, gsap or jquery dependency.

#### 1.6 Tween registry: bind, render, release

- Idea: I1. Tier: hard.
- Description: Create src/util/gsap/tween-registry.ts (internal, imports no gsap) with ITweenLayer, ITweenClaim and ITweenBinding as in the roadmap. getTweenRegistry(services) keeps one TweenRegistry per IEngineServices in a WeakMap and registers registry.dispose with services.onDispose on creation. bind(binding) returns an idempotent remover and does this, in order: when `!action.active || action.runId !== runId` it returns a no-op remover without building; it builds the layer (a throwing build goes to onError and nothing is kept); it renders at once at clamp(services.getPosition() - action.duration.start, 0, length), where length is end - start, or Infinity when end < 0; it registers the remover with action.addRunCleanup(runId, remover); it subscribes one handler with services.onFrame(handler, {phase: 'update'}) when it is the first binding. The frame handler renders every bound layer when `frame.cause !== 'frame' || frame.positionDelta !== 0` and action.timelineUri equals frame.timelineUri (a binding whose action has no timelineUri renders on every such frame), at clamp(frame.position - start, 0, length). It never reverts in a frame: release is the run cleanup. A layer whose render throws is reverted, removed and passed to onError once. The remover reverts the layer; removing the last binding unsubscribes. dispose() reverts everything, unsubscribes, and makes later bind calls return a no-op. A steady frame allocates nothing (a plain loop over an array, as in src/util/parameter-registry.ts:339-367). Claims are stored but not compared yet. Add createRecordingTweenLayer() to src/test/fixtures/gsap-factory.ts and use it in the spec.
- Files: `src/util/gsap/tween-registry.ts`, `src/test/fixtures/gsap-factory.ts`, `src/test/unit/util/gsap/tween-registry.spec.ts`
- Tests first:
  - src/test/unit/util/gsap/tween-registry.spec.ts: given a position inside the action, when bound, then the layer is rendered at position minus start before bind returns, without a frame
  - given a run that is already over, when bound, then nothing is built
  - given a bound layer, when a frame moves past the action end before the end is dispatched, then the time is clamped to the action length
  - given a plain frame at an unchanged position, when delivered, then nothing is rendered; given a seek frame at an unchanged position, then the layer is rendered
  - given a frame of another timeline, when delivered, then nothing is rendered
  - given the action ends, when end() returns, then the layer is reverted and no frame was needed
  - given the last binding is removed, when frames follow, then the registry is unsubscribed
  - given a render that throws, when a frame is delivered, then the layer is reverted, dropped and reported once
  - given bound layers, when the services are disposed, then every layer is reverted and a later bind does nothing
  - given an open-ended action, when a frame is far past its start, then the time is not clamped
- Exit criteria: Spec green with recording layers; no gsap import in the registry.

#### 1.7 Tween registry: one writer per property

- Idea: I1. Tier: hard.
- Description: Extend TweenRegistry with the conflict rule. Two bindings conflict when a claim of one and a claim of the other meet on an element (the same element, or one element inside the other when that claim has subtree: true, checked with Node.contains) and their property sets intersect ('all' intersects everything). Priority: action.duration.start ascending, then action.name, then action.id (string comparison), then bind order. Conflicting bindings are never built at the same time. On bind: when the new binding conflicts with a built binding of higher priority it is kept as waiting (not built); when it has the higher priority, the conflicting built bindings are reverted and become waiting, then the new one is built. When a binding is removed, the waiting bindings are tried again in priority order, and each is built and rendered at the current position once nothing built conflicts with it. Every conflicting pair is reported once through onError of the lower-priority binding, with a message that names both actions, the property group and the three fixes (one tween with keyframes, a choreography, a wrapper element). A waiting binding is removed by its run cleanup like a built one. Bindings that do not conflict are never reverted or rebuilt. No group rebuild and no forced render.
- Files: `src/util/gsap/tween-registry.ts`, `src/test/unit/util/gsap/tween-registry-conflicts.spec.ts`
- Tests first:
  - src/test/unit/util/gsap/tween-registry-conflicts.spec.ts: given A [0,5] and B [3,8] claim 'opacity' of one element, when playback binds A then B, then only A is built and the pair is reported once
  - given the same actions, when a seek binds B before A, then B is reverted, A is built, and the built set equals the playback case
  - given A ends, when its cleanup runs, then B is built and rendered at the current position
  - given claims on 'opacity' and 'transform' of one element, when both are bound, then both are built
  - given a subtree claim on a parent and a tween on its child, when both are bound, then they conflict
  - given equal start positions, when bound in either order, then the action whose name sorts first is built
  - given a waiting binding whose action ends, when its cleanup runs, then it is dropped without ever being built
  - given bindings on different elements, when one is removed, then no other layer is reverted or rebuilt
- Exit criteria: Both registry specs green; for every test the built set depends only on the active actions, not on bind order.

#### 1.8 Tween layer and the tween operation

- Idea: I1. Tier: standard.
- Description: Create src/util/gsap/tween-layer.ts: createTweenLayer(gsap, {targets, from, to, fillDuration, scope}): ITweenLayer. Inside gsap.context(fn, scope) create gsap.timeline({paused: true}) and add one tween to it: to only is timeline.to, from only is timeline.from, both is timeline.fromTo; the vars are a fresh deep copy per build with overwrite: false and lazy: false, and duration: fillDuration when the vars have none. Then flush pending renders with totalTime(1e-6, true) and totalTime(0, true). render(time) ignores a non-finite time and calls totalTime(time, true). revert() drops the timeline reference first and then calls context.revert(); later render calls do nothing. Create src/operation/tween.ts (@category Animation) with ITweenOperationData as in the roadmap, `from` before `to`. Steps: erase from and to; throw 'tween: only works in the start operations of a timeline action' when this.action is not a timeline action (the check of src/operation/animate-parameter.ts:137-149); return when the run is over (`!action.active || action.runId !== (this.runId ?? action.runId)`); throw when both are missing, and when both are given and `from` holds a timing key; resolve chains with resolvePropertyValues called in this file; warn and return on an empty selection; run assertTweenVars against the selected elements; in an open-ended action (duration.end < 0) require a duration in the vars. When getImportedGsap() returns an instance: check every ease string with gsap.parseEase (undefined means unknown; throw with the name) and bind through getTweenRegistry(this.services) with one claim per selected element (subtree false, properties from getTweenPropertyGroups), scope = the engine root element, onError = console.error plus this.eventbus.reportError?.(error, {source: 'tween'}). Otherwise start importGsap() without returning its promise and bind when it resolves (the registry skips a run that is over); a failed load or a late ease error goes to onError. The operation always returns synchronously, so it never delays the action's end operations, a seek or destroy(). Export the operation and its data interface from src/operation/index.ts (no helper), add tween: ['from', 'to'] to RESOLVING_FIELDS, run npm run metadata and npm run generate-schema, regenerate src/operation/README.md (CLAUDE.md, 'Adding an operation', step 7).
- Files: `src/util/gsap/tween-layer.ts`, `src/operation/tween.ts`, `src/operation/index.ts`, `src/operation/README.md`, `src/lint/resolving-fields.ts`, `src/test/unit/util/gsap/tween-layer.spec.ts`, `src/test/unit/operation/tween.spec.ts`
- Tests first:
  - src/test/unit/util/gsap/tween-layer.spec.ts: given a from tween, when the layer is created, then the start state is on the element before the call returns
  - given delay 1 and repeat -1, when rendered at a time, then the value matches timeline seconds
  - given a stagger with keyframes over three elements, when rendered by playback steps, directly and after a backward move, then the styles are equal
  - given a reverted layer, when render is called, then nothing is written and gsap.globalTimeline has no children
  - given an element with an authored inline opacity, when the layer is reverted, then that value is back
  - src/test/unit/operation/tween.spec.ts: given only from, only to, or both, when run, then from, to or fromTo is built
  - given no duration, when run in a 4 second action, then the tween lasts 4 seconds; given an open-ended action, then it throws and asks for a duration
  - given GSAP is imported, when run, then it returns synchronously with the tween rendered at the current position
  - given GSAP is not imported yet, when run, then it returns synchronously and the tween appears once the import resolves
  - given the action ended while GSAP was loading, when the import resolves, then nothing is built
  - given an unknown ease, when run with GSAP imported, then it throws with the name
  - given an event action or an init action, when run, then it throws and names the start operations of a timeline action
  - given a chain in to.x, when run, then the resolved value is tweened
  - given the operation data, when run, then from and to are erased and the configured objects are unchanged
- Exit criteria: Specs, the lint conformance spec and operations-readme.spec.ts green; tween appears in metadata and schema.

#### 1.9 The loadGsap operation

- Idea: I1. Tier: standard.
- Description: Create src/operation/load-gsap.ts: loadGsap takes no data (TOperationData in, the same data out) and awaits importGsap(), so the tweens of a deep link are built in the same tick as their action starts. It is meant for initActions. A failed load is not fatal: the operation logs the loader's error with console.error, reports it with this.eventbus.reportError?.(error, {source: 'loadGsap'}) and resolves, so engine.init() still succeeds (the engine awaits init actions without a catch, src/eligius-engine.ts:1812). Export from the barrel, run metadata and schema generation, regenerate the operations README.
- Files: `src/operation/load-gsap.ts`, `src/operation/index.ts`, `src/operation/README.md`, `src/test/unit/operation/load-gsap.spec.ts`, `src/test/unit/operation/load-gsap-missing.spec.ts`, `src/test/integration/gsap-missing.spec.ts`
- Tests first:
  - src/test/unit/operation/load-gsap.spec.ts: given loadGsap resolved, when a tween runs, then it is built synchronously
  - src/test/unit/operation/load-gsap-missing.spec.ts: given gsap cannot be imported, when loadGsap runs, then it resolves, logs the install hint and reports the error once
  - src/test/integration/gsap-missing.spec.ts: given gsap cannot be imported and loadGsap in initActions, when engine.init() and start() are awaited, then both resolve, the timeline plays, the tweened element keeps its authored style and one error per load attempt is reported
- Exit criteria: Specs green; loadGsap appears in metadata, schema and README.

#### 1.10 Engine integration and path independence

- Idea: I1. Tier: hard.
- Description: Integration specs with a real engine from EngineFactory, createManualFrameScheduler as engineOptions.frameScheduler, the real gsap package, and the RAF set-up of src/test/integration/frame-parameters.spec.ts where a loop or a natural end is needed. Cover every row of the I1 semantics table that jsdom can show. Add a fast-check property: for random timeline actions with tweens on a small set of elements and properties (conflicts included) and a random path of seeks, pauses and playback steps, the inline styles of every element equal those of a fresh engine sent straight to the final position. Use elements without an authored inline transform (jsdom's computed transform is not a matrix). Fix what the specs find in the registry, the layer or the operation only; if a fix would need a change in src/eligius-engine.ts or src/util/parameter-registry.ts, stop and report instead.
- Files: `src/test/integration/gsap-tween.spec.ts`, `src/test/integration/gsap-tween-path-independence.spec.ts`, `src/util/gsap/tween-registry.ts`, `src/util/gsap/tween-layer.ts`, `src/operation/tween.ts`
- Tests first:
  - src/test/integration/gsap-tween.spec.ts: given playback to 3.2 s and a direct seek to 3.2 s, then the element has the same inline style
  - given a paused engine, when seeking backwards inside the action, then the style is that of the target position
  - given a seek out of the action, when seek() resolves, then the element has its authored style, also after the next frame
  - given back-to-back actions on one element, when playback crosses from one to the other, then the second starts from the authored state
  - given a seek that is superseded while a slow end operation of the previous action runs, when the next action on the same element starts, then its tween is built from the authored state
  - given a looping timeline, when it wraps 100 times, then gsap.globalTimeline never holds more than the active tweens
  - given stop, switchTimeline or destroy during the action, then the element is restored and gsap.globalTimeline has no children
  - given loadGsap in initActions and a deep link, when init resolves and the navigation settles, then the tween state is right before the first frame
  - given a navigation that waits for a slow source, when an action starts on the old timeline meanwhile, then its tween is rendered at the position of that moment and it keeps following the old timeline while the navigation waits
  - given two engines on one page, when one is destroyed, then the other's tween stays
  - src/test/integration/gsap-tween-path-independence.spec.ts: given any path of seeks, pauses and playback steps, when it ends at a position, then every inline style equals that of a fresh engine at that position
- Exit criteria: Both specs green and stable over 20 runs; no change outside src/util/gsap, src/operation/tween.ts and the specs.

#### 1.11 Lint rules for tweens

- Idea: I1. Tier: standard.
- Description: In src/lint/rules.ts add: E340 for `tween` in a list that is not the start operations of a timeline action (the list kind is known from operation-lists.ts); E341 for each problem that findTweenVarsProblems reports in a literal `from` or `to` object, with the JSON path down to the key (a chain string as the whole value is skipped); E342 for a `tween` with neither `from` nor `to`. Do not reuse E320, E330, W111 or W331: Eligian filters exactly those. Add the codes to the code list in src/lint/types.ts and to the seeded corpus. Add src/test/fixtures/gsap-example-configurations.ts with the two I1 example configurations of the roadmap (complete configurations) and a spec that lints them clean and validates them against the generated schema.
- Files: `src/lint/rules.ts`, `src/lint/types.ts`, `src/test/fixtures/gsap-example-configurations.ts`, `src/test/unit/lint/lint-configuration.spec.ts`, `src/test/unit/lint/seeded-corpus.spec.ts`, `src/test/unit/lint/gsap-examples.spec.ts`
- Tests first:
  - src/test/unit/lint/lint-configuration.spec.ts: given a tween in end operations, in an init action or in an event action, when linted, then E340 is reported
  - given a tween with onComplete inside a keyframe, when linted, then E341 names the path of the key
  - given a tween with neither from nor to, when linted, then E342 is reported
  - given a chain string as the whole value of to, when linted, then E341 is not reported
  - src/test/unit/lint/seeded-corpus.spec.ts: given the seeded tween mistakes, when linted, then each is found once
  - src/test/unit/lint/gsap-examples.spec.ts: given the roadmap's example configurations, when linted and validated against the schema, then there are no diagnostics and no schema errors
- Exit criteria: Lint specs, conformance, resolver parity and npm run test:published green.

#### 1.12 Browser check page for tweens

- Idea: I1. Tier: standard.
- Description: Create specs/010-gsap-integration/browser-checklist.md and browser-check/index.html in the form of specs/009-routing (served from the repository root after npm run build; import map for eligius to dist/index.mjs, jquery and gsap to node_modules). Variants by query string: a tween on transform and opacity with a scrubber and play, pause and deep-link buttons, showing the inline style next to that of a second, fresh engine at the same position; 100 tweened elements with a frame-time read-out and a button for one seek that ends and starts 4 tweens; an element with an authored inline transform; a video-driven timeline; a route on a timeline whose source initialises slowly; an engine created with an iframe window; gsap removed from the import map; with and without loadGsap in initActions. Checklist items 1 to 8 of the roadmap's testing strategy, each with a pass or fail cell per browser.
- Files: `specs/010-gsap-integration/browser-checklist.md`, `specs/010-gsap-integration/browser-check/index.html`
- Tests first:
  - No spec: the page is the manual test for checklist items 1 to 8
- Exit criteria: npm run build succeeds, every module and import-map URL of the page resolves over a static server started at the repository root (checked with HTTP requests), and the page's script passes a syntax check. If a browser is available, the page loads without console errors; otherwise the check report says that this is left to the owner. All gates green.

#### 1.13 Documentation, Eligian hand-off and release 4.7.0

- Idea: shared. Tier: mechanical.
- Description: README section 'GSAP animations': installation and import map, the licence text of the roadmap, loadGsap, the tween clock (seconds since the action start), the rule that a tween exists only while its action is active with the two examples from src/test/fixtures/gsap-example-configurations.ts, the before and after rows, the allowed vars table, one writer per property, what happens while frames are held (only while a seek or switch is moving the position, see increment 1.0), when to use animate or animateWithClass instead, the iframe note; the lint table gains E340 to E342. CHANGELOG 4.7.0 with '### Breaking' (tween, loadGsap, ITimelineAction.addRunCleanup, IEngineServices.getPosition and onDispose) and '### Added'. CLAUDE.md: gsap in the peer list with the 'never import statically' rule, src/util/gsap in the structure, the run cleanup under Actions, the two services members, the operations, the lint codes, the rule that nothing reachable from the resolver or engine-services.ts imports the loader. specs/TESTING-GUIDE.md: real gsap under jsdom, the fixtures, the jsdom transform limit. Write specs/010-gsap-integration/eligian-handoff.md with the phase 1 items of the roadmap's Migration section, self-contained. Set the version to 4.7.0.
- Files: `README.md`, `CHANGELOG.md`, `CLAUDE.md`, `specs/TESTING-GUIDE.md`, `specs/010-gsap-integration/eligian-handoff.md`, `package.json`, `package-lock.json`
- Tests first:
  - No new spec: operations-readme.spec.ts covers the operations README, gsap-examples.spec.ts the README examples
- Exit criteria: All gates green after npm run build. Checklist items 1 to 8 exist in browser-checklist.md with empty result cells: running them is the owner's step before 4.7.0 is published, not part of this increment.

### Phase 2: Host choreographies

Goal: Host code registers GSAP timelines by name on the importer, a timeline action scrubs them with the same exactness and lifetime as a tween, and the linter checks the names. Part of 4.7.0.

Estimate: 2 days for one developer with an AI assistant (5 increments, none hard)

#### 2.1 The choreographies registration

- Idea: I2. Tier: standard.
- Description: Add to src/util/gsap/types.ts and export type-only from src/index.ts and src/runtime.ts: IGsapAnimation, IGsapCore, IChoreographyContext, IChoreography and TChoreographyClass as in the roadmap. In src/types.ts add `choreographies?: Readonly<Record<string, TChoreographyClass>>` to IEligiusResourceRegistrations, 'choreography' to TRegisteredResourceKind and getChoreographyNames?(): string[] to IResourceImporter. checkShape('choreography') in src/importer/registration-shape.ts: a class whose prototype has `build`. Add the map to REGISTRATION_KINDS (src/importer/eligius-resource-importer.ts:25-37) and RESOURCE_KINDS (src/importer/create-importer.ts), getChoreographyNames() to both importers, and extend the renderer rule so `override` never applies to a choreography. In src/configuration/configuration-resolver.ts extend describeNonOperation (:648-673) and assertProviderOverride (:452-466) with the message that the name is a choreography and belongs in the choreography property of the runChoreography operation. Extend the mirror spec with a host class typed IChoreography<typeof gsap>, and add a choreography class to the main and runtime consumers of src/tools/type-tools/check-dist-types.ts.
- Files: `src/util/gsap/types.ts`, `src/types.ts`, `src/index.ts`, `src/runtime.ts`, `src/importer/registration-shape.ts`, `src/importer/eligius-resource-importer.ts`, `src/importer/create-importer.ts`, `src/configuration/configuration-resolver.ts`, `src/tools/type-tools/check-dist-types.ts`, `src/test/unit/importer/eligius-resource-importer.spec.ts`, `src/test/unit/importer/create-importer.spec.ts`, `src/test/unit/configuration/configuration-resolver.spec.ts`, `src/test/unit/util/gsap/gsap-structural-types.spec.ts`
- Tests first:
  - src/test/unit/importer/eligius-resource-importer.spec.ts: given a plain function or a class without build under choreographies, when constructed, then it throws and names registrations.choreographies.<name>
  - given a choreography under a built-in name and override true, when constructed, then it still throws
  - given a name used in two maps, when constructed, then it throws
  - src/test/unit/importer/create-importer.spec.ts: given choreographies, when getChoreographyNames is called, then the names are listed
  - src/test/unit/configuration/configuration-resolver.spec.ts: given a choreography name as an operation systemName or a provider systemName, when resolved, then the error points to runChoreography
  - src/test/unit/util/gsap/gsap-structural-types.spec.ts: given a class typed IChoreography<typeof gsap>, when registered, then typecheck passes
- Exit criteria: All gates, npm run build and npm run check:types green; dist/*.d.mts contain no gsap import.

#### 2.2 Choreography layer and the runChoreography operation

- Idea: I2. Tier: standard.
- Description: Add createChoreographyLayer(gsap, {choreography, name, element, elements, options, duration}) to src/util/gsap/tween-layer.ts: inside gsap.context(fn, element) call choreography.build({gsap, element, elements, options, duration}); the result must have totalTime, totalDuration, paused and revert functions, else throw 'runChoreography: choreography <name> did not return a GSAP animation'; create gsap.timeline({paused: true}), unpause the result with paused(false) and add it at 0; flush with totalTime(1e-6, true) and totalTime(0, true). render and revert as createTweenLayer. A build that throws reverts the context and the error names the choreography. Create src/operation/run-choreography.ts (@category Animation) with IRunChoreographyOperationData as in the roadmap. Same guards as tween (timeline action, run still current, empty selection warns). Look the class up with lookupNamedEntry('runChoreography', name, n => this.services.getImport(n), 'choreography') and checkShape('choreography', ...), as CanvasController does for renderers; resolve chains in options with resolvePropertyValues in this file; refuse __proto__, constructor and prototype keys in options; pass a frozen deep copy. Bind through the tween registry with one claim {element: the first selected element, subtree: true, properties: 'all'}. Lookup and option errors throw synchronously on every path; loading GSAP is non-blocking exactly as in tween. A new instance (new cls()) is made per build. Add runChoreography: ['options'] to RESOLVING_FIELDS; barrel, metadata, schema, operations README.
- Files: `src/util/gsap/tween-layer.ts`, `src/operation/run-choreography.ts`, `src/operation/index.ts`, `src/operation/README.md`, `src/lint/resolving-fields.ts`, `src/test/unit/util/gsap/choreography-layer.spec.ts`, `src/test/unit/operation/run-choreography.spec.ts`
- Tests first:
  - src/test/unit/operation/run-choreography.spec.ts: given a registered class, when run, then build gets the imported gsap, the first selected element, all elements, a frozen copy of options and the action length
  - given selector text in build, when run, then only elements inside the selected element match
  - given a timeline with call() and onComplete, when scrubbed both ways, then no callback fires
  - given an unknown name, when run, then it throws with a did-you-mean
  - given build throws after creating a tween, when run, then the element is restored and the error names the choreography
  - given build returns undefined, when run, then it throws and explains the contract
  - given the action ends, when end() returns, then the choreography is reverted and gsap.globalTimeline has no children
  - src/test/unit/util/gsap/choreography-layer.spec.ts: given sequential steps on one property, when rendered by playback steps, directly and after a backward move, then the styles are equal
  - given a host timeline returned paused, when the layer renders, then it follows the layer's time
- Exit criteria: Specs, conformance and operations-readme.spec.ts green.

#### 2.3 Lint: choreography names

- Idea: I2. Tier: standard.
- Description: Add ILintOptions.customChoreographies?: readonly string[] (src/lint/types.ts, next to customRenderers at :46), a stub class and name set in src/lint/lint-importer.ts (the pattern at :39-101) so a choreography named as an operation is E001 with the resolver's message, the set in the rule context of src/lint/lint-configuration.ts, and rule E321 in src/lint/rules.ts in the mould of lintNavigateToRoute (:547): a literal `choreography` of runChoreography that is not in customChoreographies, with a did-you-mean, only when the option is given, chains skipped. Extend E340 to runChoreography. Add the conformance test pair that exists for renderers. Add the I2 example configuration to src/test/fixtures/gsap-example-configurations.ts and to gsap-examples.spec.ts.
- Files: `src/lint/types.ts`, `src/lint/lint-importer.ts`, `src/lint/lint-configuration.ts`, `src/lint/rules.ts`, `src/test/fixtures/gsap-example-configurations.ts`, `src/test/unit/lint/lint-configuration.spec.ts`, `src/test/unit/lint/conformance.spec.ts`, `src/test/unit/lint/resolver-parity.spec.ts`, `src/test/unit/lint/seeded-corpus.spec.ts`, `src/test/unit/lint/gsap-examples.spec.ts`
- Tests first:
  - src/test/unit/lint/lint-configuration.spec.ts: given customChoreographies without the used name, when linted, then E321 is reported at the choreography property with a did-you-mean
  - given no customChoreographies option, when linted, then no E321 is reported
  - given a property chain as choreography, when linted, then no E321 is reported
  - given runChoreography in end operations, when linted, then E340 is reported
  - src/test/unit/lint/resolver-parity.spec.ts: given a choreography name as a systemName, when linted, then E001 carries the resolver's message
- Exit criteria: Lint specs and npm run test:published green.

#### 2.4 Choreographies through the real engine

- Idea: I2. Tier: standard.
- Description: Integration spec with a real engine, the manual frame scheduler and the real gsap, for both importers. Cover the I2 rows of the semantics table, the exactness of sequential and staggered steps on three paths, and the conflict between a choreography and a tween on an element inside it. Fix what it finds in src/util/gsap and src/operation/run-choreography.ts only.
- Files: `src/test/integration/gsap-choreography.spec.ts`, `src/test/integration/custom-registrations.spec.ts`, `src/util/gsap/tween-layer.ts`, `src/operation/run-choreography.ts`
- Tests first:
  - src/test/integration/gsap-choreography.spec.ts: given EligiusResourceImporter({choreographies}) or createImporter({choreographies}), when the action runs, then the choreography follows the position
  - given sequential and staggered steps, when a position is reached by playback, by a direct seek and by a backward seek, then the styles are equal
  - given a tween in an overlapping action on an element inside the choreography's element, then the one whose action starts first is shown on every path and the pair is reported once
  - given stop, switchTimeline and destroy, then the element subtree is restored and no GSAP animation is left
  - src/test/integration/custom-registrations.spec.ts: given choreographies next to the other registration maps, when an engine is created, then every kind resolves
- Exit criteria: Specs green and stable over 20 runs.

#### 2.5 Documentation, hand-off and release 4.7.0

- Idea: shared. Tier: mechanical.
- Description: README: the 'Extending Eligius' table gains choreographies; a section with the build contract (no side effects, only the element and what is inside it, callbacks never fire, no two tweens overlapping in time on one property, with the measured 0.75 against 0.5 example), the TypeScript alias for typeof gsap, plugins through gsap.registerPlugin on the received instance, E321. CHANGELOG 4.7.0 ('### Breaking': runChoreography; '### Added'). CLAUDE.md: importer text, the operation, the lint option and code. Checklist items 9 and 10 with a page variant. Hand-off: the phase 2 items. Set the version to 4.7.0.
- Files: `README.md`, `CHANGELOG.md`, `CLAUDE.md`, `specs/010-gsap-integration/browser-checklist.md`, `specs/010-gsap-integration/browser-check/index.html`, `specs/010-gsap-integration/eligian-handoff.md`, `package.json`, `package-lock.json`
- Tests first:
  - No new spec: operations-readme.spec.ts and gsap-examples.spec.ts cover the documentation
- Exit criteria: All gates green after npm run build; checklist items 9 and 10 and their empty result rows are in the checklist (the owner runs them and fills in the results).

### Phase 3: Jump events and the Flip recipe

Goal: Host code can bracket every seek, navigation and timeline switch, and a tested recipe uses that to morph the layout with Flip across navigations, on one timeline and across timelines. Part of 4.7.0.

Estimate: 2.5 days for one developer with an AI assistant (6 increments, 3 of them hard), plus one owner browser session of about one hour

#### 3.1 Jump events for seeks and same-timeline navigations

- Idea: I5. Tier: hard.
- Description: Add IJump and the EngineEvents keys jumpStart and jumpEnd to src/types.ts as in the roadmap. In _seekSourceAndReconcile (src/eligius-engine.ts:1446-1477) create a frozen jump (id from a counter; kind 'navigate' when the route update's cause is 'navigate', else 'seek'; routeName for a navigation) and emit jumpStart immediately before seekStart (:1461); if a listener destroyed the engine, return undefined. Emit jumpEnd(jump, false) when the source seek rejects (then rethrow) and when the seek is superseded after the source seek (:1465). Carry the jump on ISeekStep. In _finishSeek (:1178-1192) emit jumpEnd(jump, false) when a switch took the source over (:1180) or the seek was superseded, and jumpEnd(jump, true) after `time` (:1189). One private _endJump(jump, completed) emits at most once per jump and nothing after destroy. A seek that returns before seekStart (invalid position, superseded before its task ran) emits neither. Do not forward the events in EngineEventbusAdapter. Nothing else in the transport order changes. TypeDoc on both events with the guarantee: every jumpStart is followed by exactly one jumpEnd with the same jump unless the engine is destroyed first, and a superseding jump may start before the superseded one ends.
- Files: `src/types.ts`, `src/eligius-engine.ts`, `src/test/unit/eligius-engine-jump.spec.ts`
- Tests first:
  - src/test/unit/eligius-engine-jump.spec.ts: given a seek, when it settles, then the order is jumpStart, seekStart, routeChange, seekComplete, time, jumpEnd(true)
  - given a navigation to the current route, then jumpStart and jumpEnd(true) are emitted with kind navigate although no routeChange is
  - given a second seek during slow end operations of the first, when both settle, then the first jump ends with false, the second with true, and each jumpStart has exactly one jumpEnd
  - given stop() during a seek, then that jump ends with false
  - given a source whose seek rejects, then jumpEnd reports false and seek() rejects as before
  - given a seek beyond the duration or to NaN, then no jump event is emitted
  - given a loop wrap, a pause and plain playback, then no jump event is emitted
  - given a jumpStart listener that destroys the engine, then nothing throws and nothing is emitted afterwards
  - given a jumpStart listener that throws, then the seek completes
- Exit criteria: The new spec and all existing engine, navigate, route, frame and route-history specs green without edits to existing tests.

#### 3.2 Jump events for timeline switches

- Idea: I5. Tier: hard.
- Description: In _switchTimeline (src/eligius-engine.ts:1578-1702) emit jumpStart after _prepareProvider and the reachability check (:1617) and directly before `this._switching = true` (:1624), while the old timeline's DOM is intact: kind 'navigate' for options.mode 'navigate' (with routeName), else 'switch'; from = the current uri and source position, to = the new uri and the requested position. Return when a listener destroyed the engine. Emit jumpEnd(jump, true) after `await this._reconcileActions(...)` (:1691), before the source is activated, and jumpEnd(jump, false) when the switch gives up after jumpStart (a rejecting source seek at :1653 or :1668), through a try/finally around the body; nothing after destroy. A switch to the current timeline, a failing _prepareProvider and an unreachable route emit nothing.
- Files: `src/eligius-engine.ts`, `src/test/unit/eligius-engine-jump.spec.ts`
- Tests first:
  - src/test/unit/eligius-engine-jump.spec.ts: given a route on another timeline, when navigating, then jumpStart (kind navigate, with routeName) comes before the first end operation of the old timeline and jumpEnd(true) after the new timeline's starts have begun
  - given switchTimeline, then the kind is switch
  - given an unreachable route or a source that fails to initialise, then no jump event is emitted and the old timeline keeps running
  - given a switch to the current timeline, then no jump event is emitted
  - given a new source whose seek rejects, then jumpEnd reports false
  - given destroy during a switch, then nothing is emitted afterwards
- Exit criteria: The spec and all existing engine, navigate, route, frame and route-history specs green without edits to existing tests.

#### 3.3 Flip recipe: morph across jumps

- Idea: I5. Tier: hard.
- Description: Create src/recipes/gsap/flip-jumps.ts: a host recipe with no import at all (Flip is passed in; the engine is typed by a small structural interface declared in the file: on('jumpStart' | 'jumpEnd' | 'destroyed', ...), onFrame(handler, {phase}), requestFrame(), engineRoot), so it runs as copied. createFlipJumps({Flip, selector = '[data-flip-id]', kinds = ['navigate', 'switch'], vars = {}}) returns {connect(engine): () => void}. On jumpStart of a listed kind: when no capture is held, finish a running flip (progress(1), kill()), query the selector inside engine.engineRoot and, when it matches, hold {state: Flip.getState(elements), lastId: jump.id}; when a capture is held, only update lastId (superseding jumps keep the first picture). On jumpEnd: ignore a jump whose id is not lastId; with completed false drop the capture; with true subscribe one onFrame handler in phase 'overlay', call engine.requestFrame(), and in the first delivered frame remove the handler, query the selector again and call Flip.from(state, {...vars, targets}) (without explicit targets GSAP animates the detached old nodes), then drop the capture. Never key on the frame's cause. The disconnect function and 'destroyed' finish a running flip, remove every listener and the frame handler and drop the capture. Add 'src/recipes' to `files` in package.json. Add createFakeFlip() to src/test/fixtures/gsap-factory.ts: it records getState and from with a snapshot of the matched elements at each call and returns a fake animation with progress and kill. A type-level test assigns IEligiusEngine to the recipe's engine interface.
- Files: `src/recipes/gsap/flip-jumps.ts`, `package.json`, `src/test/fixtures/gsap-factory.ts`, `src/test/unit/recipes/flip-jumps.spec.ts`, `src/test/integration/gsap-flip-jumps.spec.ts`
- Tests first:
  - src/test/integration/gsap-flip-jumps.spec.ts: given a same-timeline navigation, then getState saw the old DOM and Flip.from ran in the overlay phase of the first frame after the jump with newly queried targets
  - given a navigation to the current route, then a flip runs
  - given a route on another timeline, then the capture was made before the old end operations
  - given a tween bound by the target route's action, when the flip frame runs, then the tween's value was already rendered
  - given a plain seek with the default kinds, then nothing is captured; with kinds including seek, then a flip runs
  - given three quick navigations, then one flip runs from the first capture
  - given a jump that ends with completed false, then the capture is dropped and Flip.from is not called
  - given an element replaced by another with the same data-flip-id, then the new element is among the targets
  - given no matching elements, then Flip is not called
  - given disconnect or destroy while a capture is held or a flip runs, then no listener, frame handler or state is left and the flip is finished
  - src/test/unit/recipes/flip-jumps.spec.ts: given IEligiusEngine, when passed to connect, then typecheck passes
- Exit criteria: Specs green against the real engine with the manual frame scheduler; the recipe file has no import statement.

#### 3.4 Flip recipe: operation pair

- Idea: I5. Tier: standard.
- Description: Add operations: {captureFlipState, playFlip} to the object createFlipJumps returns (host operations for EligiusResourceImporter({operations}) or createImporter). captureFlipState {selector?: string} captures the elements matching selector (default '[data-flip-id]') inside operationData.selectedElement and stores the state under operationData.flipState; while a jump of a connected engine is in progress (from jumpStart until the flip frame or the dropped capture) it stores null. playFlip {duration?, ease?} removes flipState and its own keys, does nothing for null or a missing state, and otherwise calls Flip.from with the selector queried again. TypeDoc: every operation between the two must be synchronous; in the start operations of a timeline action the list also runs when a seek re-enters the action, which the null during jumps covers.
- Files: `src/recipes/gsap/flip-jumps.ts`, `src/test/unit/recipes/flip-operations.spec.ts`
- Tests first:
  - src/test/unit/recipes/flip-operations.spec.ts: given captureFlipState, toggleClass and playFlip in one list, when it runs, then Flip.from gets the captured state and the current targets, and flipState is gone
  - given playFlip without a state, then it does nothing
  - given a jump in progress, when the list runs, then flipState is null and Flip.from is not called
  - given the operations, when registered with EligiusResourceImporter({operations}), then no override is needed
- Exit criteria: Spec green; the recipe file still has no import statement.

#### 3.5 Browser check for Flip

- Idea: I5. Tier: standard.
- Description: Add Flip variants to specs/010-gsap-integration/browser-check/index.html for checklist items 11 to 16: routes on one timeline and on two, a menu (NavigationController), elements with data-flip-id that move, resize and are replaced, a flipped wrapper with a tweened child, a slow end operation, a video route. The page loads the recipe as JavaScript: document a one-line command in the checklist that transpiles src/recipes/gsap/flip-jumps.ts with the repository's TypeScript compiler into a gitignored folder next to the page. Add the items to browser-checklist.md with a pass or fail cell per browser.
- Files: `specs/010-gsap-integration/browser-check/index.html`, `specs/010-gsap-integration/browser-checklist.md`, `.gitignore`
- Tests first:
  - No spec: the page is the manual test for checklist items 11 to 16
- Exit criteria: npm run build and the transpile command succeed, every module and import-map URL of the page resolves over a static server started at the repository root (checked with HTTP requests), and the page's script passes a syntax check. If a browser is available, the page loads without console errors; otherwise the check report says that this is left to the owner. All gates green.

#### 3.6 Documentation, hand-off and release 4.7.0

- Idea: shared. Tier: mechanical.
- Description: README: jumpStart and jumpEnd in the engine event table with the guarantee and the list of what is not a jump (loop wrap, stop, pause, keyboard and scroll moves); a section 'Animated jumps with Flip' with where the recipe is (node_modules/eligius/src/recipes/gsap/flip-jumps.ts), the data-flip-id rules, the kinds option, the limits (asynchronous operations, a video that must start, flip a wrapper and tween a child, no exit animations, the deep link at page load depends on when connect is called), and the operation pair with its synchronous rule. CHANGELOG 4.7.0 ('### Added'). CLAUDE.md: the events, src/recipes, the fake Flip. specs/TESTING-GUIDE.md: createFakeFlip. Hand-off: the phase 3 items. Set the version to 4.7.0.
- Files: `README.md`, `CHANGELOG.md`, `CLAUDE.md`, `specs/TESTING-GUIDE.md`, `specs/010-gsap-integration/eligian-handoff.md`, `package.json`, `package-lock.json`
- Tests first:
  - No new spec: documentation only
- Exit criteria: All gates green. Checklist items 11 to 16 exist in browser-checklist.md with empty result cells: running them is the owner's step before 4.7.0 is published, not part of this increment.

### Phase 4: ScrollTrigger browser gate

Goal: Decide with evidence from real browsers whether a ScrollTrigger position source is worth building, and with which options, before any source code for it is written.

Estimate: 0.5 day for one developer with an AI assistant (1 increment), plus one owner browser session of about 1.5 hours including a touch device

#### 4.1 Gate page and gate document

- Idea: I4. Tier: standard.
- Description: Create specs/010-gsap-integration/browser-check/scroll-gate.html: a standalone page without Eligius that loads gsap and ScrollTrigger from node_modules through an import map and shows two columns of the same scroll story. Left: what Eligius has today (a scroller whose offset is mapped to a position as ScrollPositionSource does, pinning with CSS position: sticky, snap points with CSS scroll-snap). Right: ScrollTrigger.create with pin, a paused proxy tween with scrub for smoothing, and a snapTo function that returns the given progress while the scroller is still at the last programmatic offset. Buttons: seek to a snap point, seek between two snap points, pause, change the content height, stop and start, destroy. A read-out shows offset, progress and the position computed from it. Take the ScrollTrigger API from node_modules/gsap/types/scroll-trigger.d.ts. Create specs/010-gsap-integration/browser-gate.md with one row per question and a pass or fail cell for Chrome, Firefox, Safari and one touch device: (a) an instant programmatic scroll does not start a snap; (b) a user scroll snaps, touch momentum included; (c) the position at a snapped offset equals the snap point at five scroll heights, after the 1 px correction; (d) killing a running snap or scrub tween holds the offset; (e) disable(true) then enable restores pin and spacer without moving the offset; (f) a content height change followed by refresh() keeps the position; (g) Back with browser scroll restoration does not move the page after a programmatic scroll; (h) after kill() nothing of this trigger is left on the page. Below the table the decision rules: (a), (c) or (d) fails: no snap. (e) fails: no pin, use position: sticky. (b), (f) or (g) fails: a documented limit, or the option is dropped. If neither snap nor smoothing survives, or the owner judges the left column good enough, I4 is dropped and phase 5 is not run. The owner records the results and the kept options in browser-gate.md.
- Files: `specs/010-gsap-integration/browser-check/scroll-gate.html`, `specs/010-gsap-integration/browser-gate.md`
- Tests first:
  - No spec: jsdom has no layout; the recorded browser results are the test
- Exit criteria: Every module and import-map URL of the page resolves over a static server started at the repository root (checked with HTTP requests); if a browser is available, the page loads without console errors, otherwise the check report says that this is left to the owner. All gates green; browser-gate.md has every question, the decision rules and empty result cells for the owner.

### Phase 5: ScrollTrigger position source recipe

**Not run: the owner dropped I4 on 2026-12-24, see [browser-gate.md](browser-gate.md).** The plan below is history.

Goal: Only when browser-gate.md records a pass: a tested host position source with exact seeks and the options the gate kept. Part of 4.7.0. If the gate failed, this phase is not run and I4 is recorded as dropped in specs/010-gsap-integration/README.md.

Estimate: 2.5 days for one developer with an AI assistant (5 increments, 2 of them hard), plus one owner browser session of about one hour

#### 5.1 Host position sources on EligiusResourceImporter

- Idea: I4. Tier: standard.
- Description: Add a `providers` map to IEligiusResourceRegistrations with the value type createImporter already uses for providers, add ['providers', 'provider'] to REGISTRATION_KINDS in src/importer/eligius-resource-importer.ts (checkShape already has the 'provider' kind), and include the registered names in getProviderNames(). A built-in provider name needs override: true, as for operations. Names stay unique across all maps. README 'Extending Eligius' table and the TypeDoc of the constructor gain the map.
- Files: `src/types.ts`, `src/importer/eligius-resource-importer.ts`, `src/test/unit/importer/eligius-resource-importer.spec.ts`, `src/test/unit/engine-factory-position-source.spec.ts`, `README.md`
- Tests first:
  - src/test/unit/importer/eligius-resource-importer.spec.ts: given a class under providers, when getProviderNames is called, then the name is listed after the built-in names
  - given a built-in provider name without override, when constructed, then it throws and names registrations.providers.<name>
  - given a non-function under providers, when constructed, then it throws
  - src/test/unit/engine-factory-position-source.spec.ts: given a registered provider named in timelineProviderSettings, when providers are created, then it is constructed with its options and the duration
- Exit criteria: All gates green; the lint conformance spec still equals the built-in provider list.

#### 5.2 Recipe: ScrollTrigger position source core

- Idea: I4. Tier: hard.
- Description: Create src/recipes/gsap/scroll-trigger-position-source.ts: createScrollTriggerPositionSource({gsap, ScrollTrigger, getSnapPositions?}) returns a class that extends BasePositionSource (imported from '@/index.ts'; the file header says to replace that specifier with 'eligius') and implements ISeekable; it has no getFramePosition, so page-edge boundaries stay ordinary frames. Config: {scroller: string; duration: number; timelineUri?: string} plus only the options browser-gate.md kept. doInit resolves the scroller, rejects with 'Element not found' when it is missing and with a message naming the iframe limit when element.ownerDocument is not the page's document, and creates one trigger for the scroller's full range, disabled. startTicking enables it, applies a position sought while inactive and reports the current offset synchronously. While suspended it ignores updates. Deactivate disables it and the position is 0. seek clamps, scrolls the scroller itself with behavior 'instant', remembers {offset, exact position} and calls setPosition with the exact value synchronously in every state; while the offset is unchanged the exact position is reported, whatever the trigger's progress says. Port from src/timelineproviders/position-sources/scroll-position-source.ts: the boundary bookkeeping updated before scrolling, end and start only on crossing, less than 1 px from the bottom counts as the duration, no scrollable height gives 0, and the loop order end, 0, start, instant scroll. On every update compare scrollHeight and clientHeight with the last values and call the trigger's refresh() when they changed (a stale range reported progress 1 at half the distance). destroy kills its own trigger with revert. Never call a page-global ScrollTrigger method. Add createFakeScrollTrigger() and installScrollMetrics(element, {scrollHeight, clientHeight}) (rounds scrollTop to whole pixels, updates progress only on update()) to src/test/fixtures/gsap-factory.ts.
- Files: `src/recipes/gsap/scroll-trigger-position-source.ts`, `src/test/fixtures/gsap-factory.ts`, `src/test/unit/recipes/scroll-trigger-position-source.spec.ts`
- Tests first:
  - src/test/unit/recipes/scroll-trigger-position-source.spec.ts: given a seek to 3.3333 s, when the offset is rounded and the scroll event follows, then the position is still exactly 3.3333
  - given a seek while inactive, when activated, then the first position is the target
  - given the same seek twice, then the second changes nothing
  - given a suspended source, when the user scrolls, then nothing is emitted
  - given the bottom is reached, then end is emitted once; given loop, then the order is end, 0, start, instant scroll
  - given the content height doubles, when the next update comes, then the range is refreshed and the position follows the offset
  - given no scrollable height, then the position is 0 and a seek still reports its target
  - given an element of another document, when init runs, then it rejects and names the iframe limit
  - given destroy, then its trigger is killed with revert and later calls do nothing
- Exit criteria: Every behaviour covered by scroll-position-source.spec.ts has a counterpart; no file outside src/recipes and src/test changed.

#### 5.3 Recipe: snapping and smoothing

- Idea: I4. Tier: hard.
- Description: Build only the options that browser-gate.md kept. snap: true snaps to 0, the duration and getSnapPositions(timelineUri), read at call time, through one snapTo function that returns the given progress unchanged while the source is not active or the scroller is still at the last programmatic offset, else the nearest point. When the offset is within 1 px of a snap point's offset, report that point's exact position (pixel rounding otherwise leaves the engine just before the route). seek, suspend and deactivate kill a running snap tween. smoothing: seconds: an update starts one tween of the source's own on a private proxy object towards the target position, whose onUpdate calls setPosition and the boundary check and whose last step reports the exact target; seek, suspend, deactivate, loop and destroy kill it synchronously, so no position follows; activation reports the current offset without smoothing. ScrollTrigger's own scrub is not used, because its tween cannot be stopped synchronously by seek.
- Files: `src/recipes/gsap/scroll-trigger-position-source.ts`, `src/test/fixtures/gsap-factory.ts`, `src/test/unit/recipes/scroll-trigger-snap-smoothing.spec.ts`
- Tests first:
  - src/test/unit/recipes/scroll-trigger-snap-smoothing.spec.ts: given a programmatic offset, when snapTo is asked, then it returns the same progress
  - given a user scroll, when snapTo is asked, then it returns the nearest of 0, the routes and the duration
  - given a snapped offset rounded down, when reported, then the position is exactly the route's
  - given a suspended source, when snapTo is asked, then it returns its input
  - given routes that do not include the end, then the end can still be reached
  - given smoothing in progress, when seek is called, then only the sought position is reported afterwards
  - given smoothing reaches the duration, then end is emitted once
  - given destroy while smoothing, then no position is reported and no proxy tween is left
- Exit criteria: Spec green with a fake that rounds offsets; an option the gate dropped does not exist in the config type.

#### 5.4 Scroll source with routes and history

- Idea: I4. Tier: standard.
- Description: Integration spec with a real engine, EligiusResourceImporter({providers}), routes, routeHistory, the fake ScrollTrigger and stubbed scroll metrics. The host passes getSnapPositions as a closure over engine.routes, as in the README example. Fix what it finds in the recipe only.
- Files: `src/test/integration/gsap-scroll-trigger.spec.ts`, `src/recipes/gsap/scroll-trigger-position-source.ts`
- Tests first:
  - src/test/integration/gsap-scroll-trigger.spec.ts: given a deep link, when init resolves and the navigation settles, then the engine is exactly at the route position
  - given a navigation across three routes with smoothing on, then the actions in between never start, one routeChange is emitted and the URL is pushed once
  - given a user scroll that snaps onto a route, then that route is current and history is replaced, not pushed
  - given a tween in a scrolled action, when scrolling back, then the style matches the position
  - given engine.destroy, then the trigger is killed
- Exit criteria: Spec green; route-history and route-navigation-sources specs green.

#### 5.5 Documentation, browser check, hand-off and release 4.7.0

- Idea: shared. Tier: mechanical.
- Description: README section on the recipe: when ScrollPositionSource with CSS position: sticky is enough, registration through providers, the kept options, one scroller per timeline, no iframe window, the page-wide listeners GSAP keeps, the limits recorded by the gate. Add a scroll variant to the browser page and checklist items 18 and 19. CHANGELOG 4.7.0 ('### Added': providers on EligiusResourceImporter, the recipe). CLAUDE.md. Hand-off: the phase 5 items. Write the verdict for I4 into specs/010-gsap-integration/README.md. Set the version to 4.7.0.
- Files: `README.md`, `CHANGELOG.md`, `CLAUDE.md`, `specs/010-gsap-integration/browser-checklist.md`, `specs/010-gsap-integration/browser-check/index.html`, `specs/010-gsap-integration/eligian-handoff.md`, `specs/010-gsap-integration/README.md`, `package.json`, `package-lock.json`
- Tests first:
  - No new spec: documentation only
- Exit criteria: All gates green; checklist items 18 and 19 are recorded for Chrome, Firefox and Safari, and the README claims only what passed.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| The run cleanup changes when an element is restored: before the end operations, not after them. An outro in end operations starts from the authored state. | Documented; put the exit in the tween (keyframes) or in a second action. Open decision 2. |
| Frames held from the call of `navigate()` froze tweens, `animateParameter` and `CanvasController` while a slow source loaded. | Fixed by increment 1.0 (owner decision 9). A video seek within one timeline still holds frames until `seeked`. |
| Code that writes the same property during the action (`setStyle`, jQuery `animate`) wins or loses depending on whether the tween moved since, and the revert discards it. | Documented, not detected. |
| A start is up to one source tick late (the action starts on the tick). | Same rule as `animateParameter`; documented. |
| Building tweens for many elements is the expensive moment: about 6 ms per 100 elements in jsdom. A jump that starts several large tweens may exceed a frame. | Checklist item 3 records it; no rebuilds happen outside starts and conflict hand-overs. |
| The allowlist decides CSS names by `element.style`, which differs per browser. | Unknown names warn and are skipped; only unsafe names throw. |
| A choreography is host code: it can add listeners, animate outside its element or overlap its own tweens. | Contract in README and TypeDoc; the context is always reverted. |
| The jump events touch the transport code of `src/eligius-engine.ts`. | Two small hard increments; existing specs must stay green unedited. |
| Flip geometry cannot be tested in jsdom, and a tween on a flipped element corrupts its revert. | Recipe, not a built-in; checklist items 11 to 16; rule "flip a wrapper, tween a child". |
| A recipe is copied, so hosts do not get fixes automatically, and Eligian cannot use a recipe without offering host access to the engine. | Shipped in the package under `src/recipes`; promotion to a built-in is a later decision. |
| ScrollTrigger may fail the gate. | Phase 4 costs half a day; phase 5 does not start without a pass. |
| A host bundle with two copies of gsap. | Choreographies receive the instance Eligius imported. |
| GSAP's licence may change or be read more strictly. | Optional peer, never bundled or copied; licence text in README and hand-off. |
| webpack and Vite with a missing optional gsap were not tested (only esbuild). | Tested 2026-12-24: webpack failed on `.then(ok, fail)`; the loader now imports inside a `try` block, and webpack 5, Vite 8 and esbuild all build. |

## Owner decisions (resolved 2026-12-23)

All accepted as recommended, except 9: the owner wants the held frames fixed as part of this work. Increment 1.0 does that. 4: `^3.15.1`. 6: warn and skip. 13: first one minor version per phase; on 2026-12-23 the owner changed that to one release, 4.7.0, for all phases, from one branch and one pull request. 14: settled by the owner. A standalone Eligian bundle is part of a website, and the licence permits GSAP on "any website, web application, or digital interface".

The list as it was put to the owner:

1. **The I1 sketch changes.** A `tween` operation on its own registry instead of a `GsapController` driven by `animateParameter`, with a clock in seconds since the action start. H2 is overturned by `src/util/parameter-registry.ts:369-387`. Agree?
2. **Resting state.** A tween is reverted the moment its action ends, before the end operations, and there is no option to keep the end state. Agree?
3. **Missing GSAP is not fatal.** `loadGsap` resolves and reports; tweens are skipped. The alternative is a rejecting init action, as a LottieController attach in an init action does today.
4. **Peer range.** `^3.15.1` is recommended because hosts often own GSAP; the repository pins jquery and lottie-web exactly.
5. **Names and orders that become permanent in 4.7.0:** `tween(from, to)` and `loadGsap()`.
6. **Unknown CSS property:** warn and skip (recommended) or throw.
7. **New required members:** `ITimelineAction.addRunCleanup`, `IEngineServices.getPosition` and `onDispose`. They break Eligian's two hand-written services doubles, as 4.5.0 did.
8. **No plugin keys in JSON vars** (`motionPath` and others). They need a choreography. This narrows H4.
9. **Held frames during a pending navigation.** Should the engine hold frames only from the moment the old source is deactivated or the seek starts? That is a separate engine change outside this roadmap; without it the limit is documented.
10. **Before phase 2:** the names `choreographies` and `runChoreography`, and the own registration kind instead of the `functions` map.
11. **Before phase 3:** jump events plus a recipe instead of a built-in `FlipController`; plain `seek()` does not flip by default.
12. **Phase 4:** the gate result decides I4; dropping it is an accepted outcome.
13. **Release rhythm:** one minor version per phase (recommended). Changed by the owner on 2026-12-23: one release, 4.7.0, for all phases.
14. **Licence:** confirm the README wording, and check the position of standalone Eligian bundles that inline GSAP.
