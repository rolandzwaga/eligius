# Spec 008: Frame-driven animation (WebGL support) - Roadmap

Date: 2026-12-19. Branch: `feat/webgl-support`. Target release: 4.4.0. This is a minor version that breaks interfaces on purpose; Eligian is the only consumer, and the breaks are recorded in CHANGELOG.md.

## Summary

Eligius decides when actions run. It does not give anything a smooth clock to draw against. Its only time output is the engine event `'time'` / eventbus `timeline-time`, and that fires once per position-source update: every 100 ms for RafPositionSource (raf-position-source.ts:30, :189-230) and at each `timeupdate` for video (15 to 250 ms). A TimelineAction knows its start and end and nothing in between (timeline-action.ts:28-75). The operation scope has no reference to its action (operation/types.ts:9-66). Gaps G1 and G2 are both confirmed.

This spec adds the following, in three phases. Each phase can ship on its own.

1. **Frame clock (F1) and action progress (F2).** Phase 1.
   - `engine.onFrame(handler)` and `services.onFrame(handler)` run one rAF loop per engine, and only while someone subscribes.
   - Positions are continuous between ticks: RAF session math, and `video.currentTime` for video.
   - Pause is exact. Every discontinuity produces one labelled frame: start, pause, seek, switch, stop, loop, complete, gap.
   - `frame.progress(actionName)` and the exported `getActionProgress` depend only on position, so they are correct when scrubbing.
   - Nothing names WebGL. The same API drives canvas 2D, SVG morphing, audio visualisation and Lottie scrubbing.
2. **Declarative frame parameters (F4).** Phase 2.
   - A per-engine parameter registry and the operations `setParameter` and `animateParameter` (with easing) drive any object that implements `setParameter`. That can be a WebGL scene, a 2D sketch, an SVG morph, or the built-in LottieController through its new `target` property.
   - Bindings are keyed on a per-run id. They are evaluated in an `'update'` phase before rendering and released when their run ends, so they never leak across loop wraps or scrubs.
3. **Built-in canvas rendering, pinned labels and resources (F3, F6, F7; recipe for F5).** Phase 3, re-planned after owner decisions 9 and 10.
   - Hosts register renderer classes (`IRenderer`: `setup`, `render`, `dispose`, optional `resize`, `setParameter`, `project`, `contextLost`, `contextRestored`) under a new registration kind, `renderers`, with both importers (`getRendererNames()`; names unique across kinds, `override` never applies).
   - The built-in `CanvasController(renderer, target?, rendererOptions?, maxPixelRatio?, renderWhenHidden?)` owns the canvas: layout, device pixel ratio, resize, off-screen skipping, context loss and restore, teardown, for `2d`, `webgl`, `webgl2` (default) or `none` contexts. It drives the renderer from the frame clock, redraws after parameter writes also while paused, and registers an `IProjectionTarget` under `target`.
   - The built-in `PinnedLabelController(target, anchor, translationKey?)` pins translated, sanitised DOM labels to world points or named anchors the renderer projects, in the `overlay` phase, writing only `transform` and `visibility`.
   - Built-in controllers declare `configurationKeys`, which `addControllerToElement` erases after attach, so they no longer leak to later operations.
   - The linter checks `CanvasController` renderer names against `ILintOptions.customRenderers` (E320).
   - Shaders are `template:` resources, locked by tests. Asset preloading is a documented host recipe built on init actions and the renderer's `setup`.
   - The Eligian grammar gains a `renderer` host declaration (specs/008-webgl-support/eligian-handoff.md).

Action dispatch keeps its tick granularity, and `timeline-time` is unchanged. Eligius takes no WebGL dependency. Everything is testable under jsdom through an injected frame scheduler and canvas and observer fixtures.

## Decision record

| # | Decision | Taken from | Reason (code evidence) |
|---|---|---|---|
| D1 | One FrameClock per engine, created on the first `onFrame`; no rAF and no allocation without subscribers | A | Zero cost when unused. animationInterval stays the only tick rAF (animation-interval.ts:28-94). |
| D2 | No eventbus frame event | A (performance and API critics) | `Eventbus.broadcast` takes three snapshots per call, and ActionRegistryEventbusListener would run event actions at 60 Hz. |
| D3 | Clocked sources implement optional `IFramePositionSource.getFramePosition(t)` (guard `isFramePositionSource`, like `isSeekable`) | A, B | Custom sources keep working. Scroll and keyboard pass `getPosition()` through. |
| D4 | RAF frame position is clamped to `[lastReported, duration]`, with no upper clamp at `lastReported + tickInterval` | Performance critic | The clock's rAF usually runs before the tick's rAF in the same frame (animation-interval.ts:59-66), so a tick clamp would freeze one frame per tick. |
| D5 | The pause latch is guarded with `state === 'suspended'` and kept below the duration | A, timing critic (B fatal flaw fixed) | `deactivate()` and `destroy()` call `stopTicking()` while the state is still active (base-position-source.ts:194-205), so an unguarded latch would emit during stop, switch and destroy. |
| D6 | `pause()` dispatches up to the latched position and emits `'time'` before `'pause'` | A | Otherwise actions in (last tick, latch] are skipped on resume, because the reconcile uses half-open `coversPosition` (eligius-engine.ts:284-286, :1593-1600). |
| D7 | Frames are held from the `seek()` call until the step settles (`_pendingSeeks`) and through the whole switch window (`_switching`) | Timing critic | `seekComplete` waits for asynchronous end operations (eligius-engine.ts:657-668) while RAF is already re-anchored. `_switchTimeline` awaits the old end operations between `deactivate` and the swap (:835-846). |
| D8 | Loop and complete causes come only from clocked sources; `_endedAt` is cleared on the start boundary, activation, seek, stop, switch and pause | Timing critic (A flaw fixed) | Keyboard and scroll emit `'end'`/`'start'` while still active (keyboard-step-source.ts:440-491, scroll-position-source.ts:199-215). |
| D9 | VideoPositionSource reports its duration before `'end'` | Timing critic | `_handleEnded` never reports it (video-position-source.ts:695-705), so actions in the last timeupdate interval never ran. |
| D10 | IFrameInfo carries `cause`, `jump`, `positionDelta`, `deltaTime` (0 on every non-`'frame'` cause) and `progress(name)` | A and B merged | One consistent contract for resetting integrators. |
| D11 | A throwing handler is removed and logged once | B, performance critic | Avoids building an Error stack 60 times a second. |
| D12 | Handler phases run in the order `update`, `render`, `overlay` | API critic | Parameter writes land before the draw in the same frame; overlays (labels) run after the scene. |
| D13 | `requestFrame()` (cause `'invalidate'`) on the engine and services | Performance critic | Setting `canvas.width` on resize clears a paused canvas. |
| D14 | Progress by action name, picking by greatest start, with a one-time warning for names on no timeline | A, API critic | Timeline action names are not unique (configuration-resolver.ts:501-505). |
| D15 | `TimelineAction.runId` is incremented synchronously in `start()`; bindings are keyed on it | API and performance critics (B fatal flaw fixed) | On a loop wrap, end and restart happen inside one tick (raf-position-source.ts:207-221, timeline-action.ts:56-75). |
| D16 | `IOperationScope.action`, proxied in `_pushScope` | B | Operations cannot see their action today (action.ts `_createScopeStack`, `_pushScope`). |
| D17 | The per-engine ParameterRegistry is owned by EngineServices and disposed with it | B, reshaped | Module state would leak between engines. |
| D18 | F3 is a built-in `CanvasController` in `src/controllers/canvas-controller.ts`, in the controllers barrel with generated metadata, driving host renderer classes registered under a new `renderers` kind (`TRendererClass`, `TRegisteredResourceKind` `'renderer'`, `getRendererNames()`) | Owner decision 9 (overrules the API critic's abstract `CanvasControllerBase`) | Configuration and the Eligian DSL can attach a canvas by name, with no host controller subclass. The renderer shape check reuses registration-shape.ts (prototype `setup`, `render`, `dispose`; inherited methods count). Renderer names cannot shadow built-ins, even with `override`, so `createInstance('LabelController')` can never build a renderer. |
| D19 | `BaseController` is exported from index and runtime | New finding | It is not exported today (src/index.ts:1-32), so hosts cannot write controllers. |
| D20 | F6 is a built-in `PinnedLabelController` with `anchor: number[] \| string` (point or named anchor); F5 (preloading) stays a recipe; F7 is `template:` | Owner decisions 10 and 16 (overrule the recipe for F6) | The explicit `@type=ParameterType:array\|ParameterType:string` gives a union the metadata generator handles (the type forEach's `collection` has), where PinnedElementController's tuple type broke it (property-type.ts). AssetStore would keep every asset for the engine's whole life. `template:` already works (configuration-resolver.ts:915-923) and is locked by tests. |
| D21 | One new lint code, E320, scoped to `CanvasController` and active only when `ILintOptions.customRenderers` is given; otherwise the existing E120 (easing) and E001 (templates) | Owner decision 20 (overrules no lint code) | Keyed on the controller name (the last literal `getControllerInstance` in the same list) and on literal renderers only, so LottieController's own `renderer` and generic controller data never match. Without the option renderer names are not checked, like `templates`. No code for targets or parameter names (E340 stays out). |

## Goals and non-goals

### Goals

- G1: Display-rate frames that are in sync with every transport transition, with zero cost when unused.
- G2: Exact pause. The paused frame, `engine.position`, `timeline-time` and the set of started actions all agree.
- G3: Action progress 0..1 that depends only on position, including zero-length and open-ended ranges.
- G4: General names and types with no mention of WebGL, serving canvas 2D, SVG, audio and Lottie equally.
- G5: A declarative F4 that the Eligian DSL can express through regenerated metadata, with no grammar change.
- G6: Long runs stay bounded: no growth over 1000 loop wraps or 1000 attach and detach cycles.
- G7: Every increment leaves typecheck, biome, oxlint and tests green under jsdom.

### Non-goals

- A WebGL, 3D or canvas library dependency.
- Changing dispatch granularity or `timeline-time` cadence.
- An abstract `CanvasControllerBase` for hosts to extend (replaced by the built-in `CanvasController` and the `renderers` kind, decision 9).
- AssetStore, `preloadAssets` and asset events. Asset preloading is a recipe in phase 3.
- A dedicated `shaders` key. Shaders are `template:` resources.
- Lint codes for targets or parameter names, and renderer checks outside `CanvasController` or without `customRenderers` (E320 is the only new code).
- A renderer lookup through `controllers`, or renderers named in configuration anywhere but `CanvasController.renderer`.
- prefers-reduced-motion, pausing on `visibilitychange`, OffscreenCanvas and WebGPU.
- Progress for event and init actions.
- A frame loop shared across engines.

## API design (signatures)

### Frame clock types (src/types.ts, re-exported by `export * from './types.ts'`)

```ts
export type TFrameCause =
  | 'frame'       // regular frame while playing
  | 'start'       // first frame after an activation (start, resume, switch activation)
  | 'pause' | 'seek' | 'switch' | 'stop'
  | 'loop'        // clocked source wrapped to the start
  | 'complete'    // clocked source ended without looping; position = duration
  | 'gap'         // wall-clock gap between frames > maxFrameDelta (hidden tab, long task)
  | 'subscribe'   // first frame for a new subscriber while nothing plays
  | 'invalidate'; // requested through requestFrame() while nothing plays

/** One reused object per engine: valid only during the handler call. */
export interface IFrameInfo {
  readonly time: number;          // rAF timestamp, ms, performance.now timebase
  readonly position: number;      // seconds, continuous between source ticks
  readonly deltaTime: number;     // wall seconds since previous frame; 0 for every cause except 'frame'; capped at maxFrameDelta
  readonly positionDelta: number; // position - previous delivered position; 0 when jump
  readonly duration: number;      // active timeline duration
  readonly playing: boolean;      // active source state === 'active'
  readonly cause: TFrameCause;
  readonly jump: boolean;         // seek, switch, stop, loop, gap, or a start activated at a position other than the last delivered one
  readonly timelineUri: string;
  /** Progress 0..1 of the timeline action with this name at `position`; undefined when the current timeline has none. */
  progress(actionName: string): number | undefined;
}
export type TFrameHandler = (frame: IFrameInfo) => void; // synchronous
export interface IFrameSubscriptionOptions {
  phase?: 'update' | 'render' | 'overlay'; // default 'render'; run in this order
  onlyOnChange?: boolean;                   // skip 'frame' frames with positionDelta 0
}
export interface IFrameScheduler {
  requestFrame(callback: (time: number) => void): number;
  cancelFrame(handle: number): void;
}
export interface IEligiusEngineOptions {
  maxCatchUp?: number;
  frameScheduler?: IFrameScheduler; // default: the EngineFactory window, else globalThis
  maxFrameDelta?: number;           // seconds, default 0.1, positive finite
}
export interface IEligiusEngine {
  // existing members ...
  onFrame(handler: TFrameHandler, options?: IFrameSubscriptionOptions): () => void; // NEW, required
  requestFrame(): void;                                                             // NEW, required
}
```

### Position sources (src/timelineproviders/types.ts)

```ts
export interface IFramePositionSource { getFramePosition(frameTime: number): number; }
export function isFramePositionSource(source: IPositionSource): source is IPositionSource & IFramePositionSource;
```

`RafPositionSource` and `VideoPositionSource` implement `IFramePositionSource`. Internally, `animationInterval(...)` now returns its `start` timestamp, or `undefined` when the signal was already aborted.

### Action progress (src/action/action-progress.ts, via src/action/index.ts)

```ts
export function getActionProgress(range: IStrictDuration, position: number, timelineDuration: number): number;
```

### Engine services (src/engine-services.ts)

```ts
export interface IEngineServices {
  // getAction, getImport, createInstance, getEngineRoot
  onFrame(handler: TFrameHandler, options?: IFrameSubscriptionOptions): () => void; // phase 1
  requestFrame(): void;                                                             // phase 1
  getParameterRegistry(): IParameterRegistry;                                       // phase 2
}
```

### Controllers (src/controllers/base-controller.ts, exported from src/index.ts and src/runtime.ts)

```ts
export abstract class BaseController<T extends TOperationData> implements IController<T> {
  protected addFrameListener(services: IEngineServices, handler: TFrameHandler, options?: IFrameSubscriptionOptions): void; // phase 1
  protected addParameterTarget(services: IEngineServices, name: string, target: IParameterTarget): void;                   // phase 2
}
```

### Phase 2 additions

```ts
// src/operation/types.ts
interface IOperationScope { action?: IAction; }
// src/action/types.ts
interface ITimelineAction { readonly runId: number; } // incremented synchronously in start()
// src/util/easing.ts (exported from index and runtime)
export type TEasingName = 'linear' | 'easeInQuad' | 'easeOutQuad' | 'easeInOutQuad' | 'easeInCubic' | 'easeOutCubic'
  | 'easeInOutCubic' | 'easeInSine' | 'easeOutSine' | 'easeInOutSine' | 'easeInExpo' | 'easeOutExpo' | 'easeInOutExpo';
export const easings: Readonly<Record<TEasingName, (t: number) => number>>;
export function interpolateValue(from: number | readonly number[], to: number | readonly number[], t: number, out?: number[]): number | number[];
// src/types.ts
export type TParameterValue = number | readonly number[] | string | boolean;
export interface IParameterTarget {
  setParameter(name: string, value: TParameterValue): void;
  readonly parameterNames?: readonly string[];
}
export interface IParameterBindingInput {
  target: string; parameter: string;
  from: number | readonly number[]; to: number | readonly number[];
  easing: TEasingName; action: ITimelineAction; runId: number;
}
export interface IParameterRegistry {
  register(name: string, target: IParameterTarget): () => void; // duplicate name throws
  find(name: string): IParameterTarget | undefined;
  set(target: string, parameter: string, value: TParameterValue): void; // unknown names throw with a did-you-mean hint
  bind(binding: IParameterBindingInput): () => void;
}
// src/operation/set-parameter.ts, @category Animation
export interface ISetParameterOperationData { target: string; parameter: string; value: TParameterValue; } // all @required @erased
// src/operation/animate-parameter.ts, @category Animation
export interface IAnimateParameterOperationData {
  target: string; parameter: string; from: number | number[]; to: number | number[]; easing?: TEasingName;
}
// LottieController: new last property  target?: string  (parameters 'progress' and 'frame')
```

### Phase 3 additions

Phase 3 builds on the phase 1 and 2 code as committed on `feat/webgl-support`. It replaces the earlier abstract `CanvasControllerBase` design, following owner decisions 9 and 10 and the answers to re-plan decisions 16 to 22.

#### Fixes to phase 1 and 2 behaviour (increment 3.1)

```ts
// src/util/frame-clock.ts (internal), request() at :268-277
// request('subscribe' | 'invalidate') on a running clock only schedules a frame and leaves
// the pending cause alone. The next frame is then an ordinary 'frame' with its real deltaTime.
// Today it becomes 'invalidate' with deltaTime 0 (_resolveCause :404-418, _deliver).
// Idle behaviour is unchanged.
// IEligiusEngine.requestFrame / IEngineServices.requestFrame:
//   "while playing, the next frame comes anyway as a plain 'frame'". A one-shot flag makes
//   that frame count as changed for onlyOnChange subscribers (review fix), so a set() or
//   requestFrame() still redraws them on a scroll or keyboard timeline at rest.

// src/util/parameter-registry.ts, set() at :190-208
// After target.setParameter returns, set() requests a frame unless it runs inside the
// registry's own frame (_inFrame, :118). A setParameter operation therefore redraws a paused
// engine, and also an unchanged scroll or keyboard frame.
// A target with parameterNames [] reports "Parameter target 'x' has no parameters."
```

#### Controller configuration keys (increment 3.2, owner decision 21)

`src/action/action.ts:194` merges every operation's configured data into one object that accumulates through the list (`Object.assign`), and `addControllerToElement` erases nothing. As a result, a controller's configuration keys used to reach the next controller in the same operation list.

Review fix: only keys the configuration set are erased, that is keys that the configured operation data of the `addControllerToElement` step or of an earlier step in the same list has. A value an earlier operation produced (`json` from `loadJson`) is data flow and stays, so one `loadJson` can feed a `NavigationController` and a `RoutingController`, or two `LottieController`s. Run on its own (`applyOperation`), every listed key is erased.

```ts
// src/types.ts
export type TControllerClass = (new (...args: any[]) => IController<TOperationData>) & {
  /**
   * The operation data keys a configuration sets for this controller, never a @dependency key.
   * After a successful attach, addControllerToElement deletes them from the operation data,
   * so they do not reach later operations in the same list. Optional: a host controller
   * without it keeps the old behaviour.
   */
  readonly configurationKeys?: readonly string[];
};

// Every built-in controller, for example src/controllers/label-controller.ts
export class LabelController extends BaseController<ILabelControllerMetadata> {
  static readonly configurationKeys = ['translationKey', 'attributeName'] as const satisfies readonly (keyof ILabelControllerMetadata)[];
}
```

| Controller | configurationKeys |
|---|---|
| DOMEventListenerController | eventName, actions, actionOperationData |
| KeyboardController | keys, actions, actionOperationData, scope |
| LabelController | translationKey, attributeName |
| LottieController | url, target, renderer, loop, autoplay, animationData, json, labelIds, viewBox, iefallback |
| MutationObserverController | observeAttributes, observeChildList, observeCharacterData, observeSubtree, attributeOldValue, characterDataOldValue, attributeFilter |
| NavigationController | json |
| ProgressbarController | (none) |
| RoutingController | json |
| SubtitlesController | language, subtitleData |
| CanvasController (3.5) | renderer, target, rendererOptions, maxPixelRatio, renderWhenHidden |
| PinnedLabelController (3.10) | target, anchor, translationKey |

- **When keys are erased.** `addControllerToElement` reads `controllerInstance.constructor.configurationKeys` after a synchronous attach returns, or when the attach promise resolves. That happens before `internalResolve` merges the attach result. When the value is an array, it deletes each string key. When `init` or `attach` fails, nothing is erased.
- **Copying the data.** NavigationController, ProgressbarController and RoutingController copy the data in `init` instead of keeping a reference to it, so their public `operationData` stays complete.
- **Keeping the lists in sync.** `src/test/unit/controllers/configuration-keys.spec.ts` checks every list against the generated metadata. The lists live on the classes, so the runtime bundle gains a few strings and no generated metadata, and the DOM-free entries do not change.
- **LottieController exception.** Its generated metadata lists only `url` and `target`, because the generator reads only an interface's own properties (`src/tools/code-generator/shared.ts:171-186`). The spec therefore compares its list against a literal.

#### Renderer contract: src/controllers/types.ts

These are types only, re-exported by `src/index.ts` and `src/runtime.ts` through `export * from '@controllers/types.ts'`. The controllers barrel is the built-in controller set, so none of them is value-exported from it.

```ts
export type TCanvasContextType = '2d' | 'webgl' | 'webgl2' | 'none';
export type TCanvasContext =
  | CanvasRenderingContext2D | WebGLRenderingContext | WebGL2RenderingContext;

/** One object per attachment, updated in place before resize() is called. */
export interface ICanvasSize {
  readonly width: number;      // canvas.width in device pixels: max(1, round(cssWidth * pixelRatio))
  readonly height: number;     // canvas.height
  readonly cssWidth: number;   // canvas.clientWidth = the host element's padding box, CSS px
  readonly cssHeight: number;
  readonly pixelRatio: number; // min(devicePixelRatio || 1, maxPixelRatio)
}

export interface IRendererContext<
  TContext extends TCanvasContext | null = TCanvasContext | null,
> {
  readonly canvas: HTMLCanvasElement;
  readonly context: TContext;                          // null for contextType 'none'
  readonly contextType: TCanvasContextType;
  readonly size: Readonly<ICanvasSize>;                // live, updated in place
  readonly options: Readonly<Record<string, unknown>>; // rendererOptions; template:/json: resolved; NOT sanitised
  readonly services: IEngineServices;
  readonly eventbus: IEventbus;
  readonly signal: AbortSignal;                        // aborted when the controller detaches
}

/**
 * Where a pinned label sits: a world point the renderer understands (for example [x, y, z]),
 * or the name of an anchor the renderer resolves itself (for example 'ISS', a moving object).
 */
export type TProjectionAnchor = readonly number[] | string;

/** Out-parameter of a projection, reused by the caller: never keep it. */
export interface IProjectedPoint {
  x: number;        // CSS px from the canvas' top-left corner
  y: number;
  visible: boolean; // false: behind the camera, occluded, clipped (renderer decides)
}

/**
 * A host renderer, registered under `renderers` and constructed by CanvasController
 * with `new Renderer(eventbus)`. setup, render and dispose must be prototype methods
 * (class methods, not arrow-function fields), because registration checks the prototype.
 */
export interface IRenderer<
  TContext extends TCanvasContext | null = TCanvasContext | null,
> {
  /** Default 'webgl2' (decision 22). Read once after construction. 'none': the renderer (three.js, PixiJS) creates its own context on ctx.canvas. */
  readonly contextType?: TCanvasContextType;
  /** Passed to getContext. */
  readonly contextAttributes?: WebGLContextAttributes | CanvasRenderingContext2DSettings;
  /** true: render every delivered frame. Default: only changed frames (see the redraw rule). */
  readonly continuous?: boolean;
  /** When given with setParameter, the registry accepts only these names (did-you-mean). */
  readonly parameterNames?: readonly string[];
  /** Awaited by attach, so an init action and engine.init() wait for it. No timeout (decision 19): a load that never settles holds init. */
  setup(context: IRendererContext<TContext>): void | Promise<void>;
  /** Synchronous. The frame object is reused. */
  render(frame: IFrameInfo): void;
  /** Called exactly once for every setup call, after that setup settled. */
  dispose(): void;
  resize?(size: Readonly<ICanvasSize>): void;
  setParameter?(name: string, value: TParameterValue): void;
  /**
   * Writes where `anchor` appears in the picture the last render() drew.
   * Returns false when the renderer cannot resolve the anchor (an unknown name, or a point it
   * cannot use), and `out` is then ignored. Must not throw for an unknown name, and must not allocate.
   * Motion: CanvasController increments its target's projectionVersion after every render, resize,
   * visibility change, context loss and restore, and pinned labels re-project whenever it changes.
   * A named anchor that moves is therefore followed in the same frame as the render that draws it.
   * The renderer does nothing extra; an anchor that moves without a render is not visible anyway.
   */
  project?(anchor: TProjectionAnchor, out: IProjectedPoint): boolean;
  contextLost?(): void;
  /** Without it: dispose() then setup() again for '2d', 'webgl' and 'webgl2'; nothing for 'none'. */
  contextRestored?(context: IRendererContext<TContext>): void | Promise<void>;
}

/** What CanvasController registers under its `target` name. */
export interface IProjectionTarget extends IParameterTarget {
  /** The CanvasController's host element; pinned labels must be inside it. */
  readonly element: Element;
  /** Incremented after every render, resize, visibility change, context loss and restore. */
  readonly projectionVersion: number;
  /** false: the renderer has no project method or does not know the anchor. */
  project(anchor: TProjectionAnchor, out: IProjectedPoint): boolean;
}
```

The internal guard `isProjectionTarget(target)` lives in `src/util/guards/is-projection-target.ts` and is not exported.

#### src/types.ts

```ts
/** NEW, beside TControllerClass. */
export type TRendererClass = new (eventbus: IEventbus) => IRenderer<any>;

export interface IEligiusResourceRegistrations {
  // operations, functions, controllers, templates, json, override (unchanged)
  /** NEW. Renderer classes for CanvasController's `renderer` property. Prototype must have
   *  setup, render and dispose. Names are unique across all kinds; `override` does not apply. */
  renderers?: Readonly<Record<string, TRendererClass>>;
}
// IImporterResources (createImporter) inherits `renderers` through Omit<..., 'override'>.

export type TRegisteredResourceKind =
  | 'operation' | 'function' | 'controller' | 'template' | 'json' | 'renderer'; // BREAKING for exhaustive switches

export interface IResourceImporter extends ISimpleResourceImporter {
  // getOperationNames, getControllerNames, getProviderNames, getFunctionNames? (unchanged)
  /** NEW, optional like getFunctionNames: the resolver rejects these names as an operation or provider systemName. */
  getRendererNames?(): string[];
}
```

#### Importers, shape check and resolver

- **Shape check:** `checkShape('renderer', value)` in `src/importer/registration-shape.ts`. The switch stays exhaustive (oxlint `switch-exhaustiveness-check`).
  - A value that is not a class gives `must be a renderer class, got <kind>.`
  - A class missing `setup`, `render` or `dispose` on its prototype gives `must implement IRenderer: it has no '<method>' method.`
  - Inherited methods count.
- **`EligiusResourceImporter`:**
  - `REGISTRATION_KINDS` gets `['renderers', 'renderer']`, and the importer gets `getRendererNames()`.
  - A renderer registered under a built-in name is rejected even with `override: true`. Otherwise `NavigationController`'s `createInstance('LabelController')` would build a renderer.
- **`createImporter`:** `RESOURCE_KINDS` gets `['renderers', 'renderer']`, and the importer gets `getRendererNames`.
- **`ConfigurationResolver`:**
  - `describeNonOperation` reports "'X' is a renderer, not an operation: name it in the renderer property of a CanvasController."
  - The provider check also rejects renderer names.

#### Built-in controllers

Both controllers are added to `src/controllers/index.ts`. That makes them built-in names, exports them from `eligius` and `eligius/runtime`, and gives them generated metadata.

```ts
// src/controllers/canvas-controller.ts (the only exported class in the file)
export interface ICanvasControllerOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** Name of a class registered under `renderers`. @required */
  renderer: string;                           // ParameterType:string
  /** Registers an IProjectionTarget under this name (setParameter, animateParameter, PinnedLabelController). */
  target?: string;                            // ParameterType:string
  /** Passed to setup as ctx.options; template:/json: placeholders resolved. */
  rendererOptions?: Record<string, unknown>;  // ParameterType:object
  /** Default 2. Positive finite. */
  maxPixelRatio?: number;                     // ParameterType:number
  /** Default false: skip rendering while the canvas is off screen. */
  renderWhenHidden?: boolean;                 // ParameterType:boolean
}
export class CanvasController extends BaseController<ICanvasControllerOperationData> {
  static readonly configurationKeys: readonly ['renderer', 'target', 'rendererOptions', 'maxPixelRatio', 'renderWhenHidden'];
  name = 'CanvasController';
  get renderer(): IRenderer | null;      // null outside an attachment
  get canvas(): HTMLCanvasElement | null;
  /** Validates and copies with defaults. */
  init(operationData: ICanvasControllerOperationData): void;
  /** Resolves after renderer.setup; rejects when detached before setup finished. */
  attach(eventbus: IEventbus, services: IEngineServices): Promise<void>;
  /** Idempotent, safe after a partial attach; rethrows the first error (AggregateError for more). */
  detach(eventbus: IEventbus): void;
}

// src/controllers/pinned-label-controller.ts (the only exported class in the file)
export interface IPinnedLabelControllerOperationData {
  /** @dependency */
  selectedElement: JQuery;
  /** The CanvasController target that projects the anchor. @required */
  target: string;                 // ParameterType:string
  /**
   * A world point passed unchanged to the renderer's project (e.g. [x, y, z]), or the name of
   * an anchor the renderer resolves (e.g. 'ISS').
   * @required
   * @type=ParameterType:array|ParameterType:string
   */
  anchor: number[] | string;
  /** Translated, re-rendered on language-change, sanitised (inner LabelController). @type=ParameterType:labelId */
  translationKey?: string;
}
export class PinnedLabelController extends BaseController<IPinnedLabelControllerOperationData> {
  static readonly configurationKeys: readonly ['target', 'anchor', 'translationKey'];
  name = 'PinnedLabelController';
  init(operationData: IPinnedLabelControllerOperationData): void;
  attach(eventbus: IEventbus, services: IEngineServices): void;
  detach(eventbus: IEventbus): void; // idempotent; restores the element's inline styles
}
```

- **Positional order.** The declaration order is the Eligian positional order, and it is DSL API from 4.4.0 on:
  - `CanvasController(renderer, target?, rendererOptions?, maxPixelRatio?, renderWhenHidden?)`
  - `PinnedLabelController(target, anchor, translationKey?)`
- **The `anchor` type is generated and needs no schema change.**
  - The explicit `@type` tag makes the generated type exactly `'ParameterType:array|ParameterType:string'`. forEach's `collection` already has that type (`src/operation/metadata/for-each.ts:23`), and the tag fixes the member order, which would otherwise follow TypeScript's union order (`property-type.ts:76-83`).
  - The JSON schema does not describe controller data: `jsonschema/operations/add-controller-to-element.json` has `operationData.additionalProperties: true`.

#### Behaviour contract: CanvasController

1. **Renderer lookup**
   - `lookupNamedEntry('CanvasController', name, n => services.getImport(n), 'renderer')`, then `checkShape('renderer', value)`, then `new value(eventbus)`.
   - A class that is not a renderer is never constructed. The error says "'X' is not a renderer: ... Register renderer classes under renderers."
2. **Layout**
   - When the host's computed `position` is `static`, the host gets an inline `position: relative`, which is restored on detach.
   - The canvas is prepended to the host with class `eligius-canvas` and the style `position:absolute; left:0; top:0; width:100%; height:100%; display:block`.
     - It fills the host's padding box, which is also the origin of absolutely positioned label children.
     - Its CSS size never depends on its backing store, so there is no ResizeObserver loop.
   - Layout is read only in `_measure` (`canvas.clientWidth`/`clientHeight`), never per frame. `_measure` runs:
     - at attach;
     - from a ResizeObserver on the canvas;
     - from `timeline-resize` when ResizeObserver is missing;
     - on a matchMedia DPR change.
   - `canvas.width` and `canvas.height` are assigned only when they change.
3. **Setup**
   - Setup is awaited, with an AbortSignal and a generation counter.
   - Resizes during setup update the size object. When the size changed, `resize()` runs once after setup.
   - If the generation changed by the time setup settles, that renderer is disposed.
     - If the controller is no longer attached, attach rejects ('detached before renderer setup finished'), so an init action does not continue after `engine.destroy()`.
     - If a newer attach is running instead, the older attach resolves quietly.
4. **Frames**
   - Handled in the `'render'` phase, subscribed without `onlyOnChange`.
   - Rendering is skipped when any of these holds:
     - the controller is not ready;
     - the context is lost;
     - the canvas is off screen (IntersectionObserver, unless `renderWhenHidden`);
     - its CSS size is 0;
     - rendering is suspended after an error;
     - `!continuous && !dirty && cause === 'frame' && positionDelta === 0`.
   - `dirty` is set by a parameter write through the target, a resize, the canvas becoming visible, setup and restore.
   - After every render, `projectionVersion` is incremented.
   - `_invalidate()` calls `services.requestFrame()` and ignores the error the services throw after the engine was destroyed.
5. **Render errors** (decision 18)
   - Errors are caught. The first error of a streak goes to `eventbus.reportError`, or to `console.error` when there is none, and rendering is suspended.
   - A frame whose cause is not `'frame'`, a resize or a context restore retries.
   - As implemented (3.7 to 3.9): the error is reported once until a render succeeds, and a parameter write through the target and the canvas coming back on screen also retry, without a new report.
   - The handler never throws, so the frame clock never removes it.
6. **Target**
   - Registered after setup.
   - `parameterNames` is the renderer's, or `[]` when the renderer has no `setParameter`.
   - `setParameter` forwards to the renderer and sets dirty.
   - `project(anchor, out)`:
     - returns `false` when the renderer has no `project`;
     - sets `visible` false and returns `true` while the controller is not ready or the context is lost;
     - otherwise returns the renderer's result, and makes a point outside `[0, cssWidth] x [0, cssHeight]` not visible.
7. **Context loss**
   - Events: `webglcontextlost`/`webglcontextrestored` for `webgl`, `webgl2` and `none`; `contextlost`/`contextrestored` for `2d`.
   - On loss: `preventDefault` for `webglcontextlost` only (as implemented in 3.9: canceling a 2D `contextlost` would stop the browser from restoring the 2D context), then `contextLost?()`.
   - On restore: `contextRestored?(ctx)`.
     - Without it, `dispose()` then `setup(ctx)` for `2d`, `webgl` and `webgl2`.
     - Never dispose for `none`.
8. **Detach**
   - Bumps the generation and aborts the signal.
   - `super.detach` removes the frame listener, the target and `timeline-resize`.
   - Disconnects the observers and removes the media-query listener.
   - Disposes the renderer once, after setup settled.
   - Calls `WEBGL_lose_context.loseContext()` only for a WebGL context this controller created.
   - Removes the canvas and restores the host's inline position.

#### Behaviour contract: PinnedLabelController

1. **Init**
   - Validates the data:
     - `target` is a non-empty string;
     - `anchor` is a non-empty array of finite numbers, or a non-empty string.
   - Keeps a frozen copy of an array anchor.
2. **Attach**
   - Remembers the inline styles, then sets `position:absolute; left:0; top:0; visibility:hidden`. There is no `will-change`.
   - With `translationKey`, it composes `new LabelController()` (a direct import), tracked before `init` and `attach`.
   - Subscribes in the `'overlay'` phase.
3. **Per frame**
   - Looks up the target with `services.getParameterRegistry().find(target)`, uncached.
     - A missing target hides the label.
     - A target that is not an `IProjectionTarget` hides the label and warns once.
   - On a new target object, it checks `target.element.contains(label)` once and warns if not.
   - It projects only when the target object or its `projectionVersion` changed, into one reused `{x, y, visible}`.
   - **Unknown anchor.** When `project` returns `false`:
     - the label hides;
     - the unknown anchor is reported once per attachment, through `eventbus.reportError` or else `console.warn`;
     - the label keeps re-projecting on later versions, so an anchor the renderer learns later (a model that finished loading) shows the label without a re-attach.
   - Positions are rounded to device pixels.
   - It writes `visibility` and `transform = translate(Xpx, Ypx) translate(-50%, -50%)` only on change. There are no layout reads, and nothing is allocated when nothing changed.
   - A label on a named anchor follows that anchor's motion through `projectionVersion`, which is bumped after every render.

#### Lint (increment 3.12, owner decision 20)

```ts
// src/lint/types.ts
export interface ILintOptions {
  // customOperations, customControllers, customProviders, customFunctions, templates, json (unchanged)
  /**
   * Names of the renderer classes the host registers under `renderers`. When given, a
   * CanvasController `renderer` outside this list is E320. Left out: renderer names are not checked.
   */
  customRenderers?: readonly string[];
}
```

- **Lint importer.**
  - `createLintImporter` lists the declared renderers through `getRendererNames`.
  - It serves a `StubRenderer` class (prototype `setup`, `render` and `dispose` that do nothing) for those names.
  - It adds them to the did-you-mean for unknown names.
  - As a result, a declared renderer used as an operation `systemName` gets the same E001 message as at runtime.
- **E320 (error).** Reported at `<operation>.operationData.renderer` when all of these hold:
  - the operation is an `addControllerToElement`;
  - the last literal `getControllerInstance` `systemName` earlier in the same operation list is `'CanvasController'`;
  - `customRenderers` was given;
  - `renderer` is a literal string, not a property chain (`getParsedChain === null`), that is not in the list.
- **Message:** "addControllerToElement: CanvasController renderer 'Glob' is not in the customRenderers lint option. Did you mean 'Globe'?"
- **Never reported** for a missing renderer, a non-string renderer or a property chain. LottieController's own `renderer` property never matches, because the rule is keyed on the controller name.
- **DOM-free.** The rule uses a string constant and generated metadata only, so `src/lint.ts` stays free of jquery and lottie-web.

#### Not changed

- `IEngineServices`, `createUnavailableServices` and `createMockServices`: no new member.
- `PARAMETER_TYPES` and `parameter-type-schema.ts`. The `anchor` union uses existing types.
- The JSON schema.
- The eventbus: no new events (decision 7).
- `src/metadata.ts`, `src/configuration-api.ts` and `src/lint.ts`. Only generated controller metadata and the lint rules change behind them.
- No WebGL, canvas or 3D dependency.

#### Eligian hand-off (written in increment 3.15 to specs/008-webgl-support/eligian-handoff.md)

1. **Dependency and generated metadata.**
   - Bump `eligius` to 4.4.0 (`packages/cli/package.json:63`).
   - Regenerate the operation registry and the controller metadata from `eligius/metadata`.
2. **Positional orders.**
   - `setParameter(target, parameter, value)`.
   - `animateParameter(target, parameter, from, to, easing?)`, with easing completion from the literal list.
   - `LottieController(url, target?)`. Its metadata lists only these two parameters because the generator drops inherited properties. This gap is pre-existing.
   - `CanvasController(renderer, target?, rendererOptions?, maxPixelRatio?, renderWhenHidden?)`.
   - `PinnedLabelController(target, anchor, translationKey?)`.
3. **Grammar** (`packages/language/src/eligian.langium`).
   - Add `HostRenderer: 'renderer' name=ActionName;` and add it to `HostDeclaration` (:168-169).
   - Add `'renderer'` to the keyword-as-identifier alternatives of ActionName (:495) and Identifier (:1009).
   - Keep RESERVED_KEYWORDS and NAME_RULES in sync (comment at :995-1003).
   - Add a parser regression test that uses `renderer` as an identifier.
   - Regenerate the AST. Renderers take no DSL parameters.
4. **Language package**
   - `host-operations.ts`: add `hostRenderers()`, `HostModule.renderers` and the matching `hostModuleOf` change.
   - Validators:
     - (a) The `renderer` argument of `addController("CanvasController", ...)` must be a string literal that names a declared renderer, with did-you-mean. Key the check on the controller name, because LottieController also has a `renderer` parameter.
     - (b) Declared renderer names must not collide with operations, controllers or functions. Names form one flat namespace.
     - (c) The `anchor` argument must be an array literal of numbers or a string literal. The metadata type is `'ParameterType:array|ParameterType:string'`, which `metadata-converter.ts:30-44` already splits into two types, as it does for forEach's `collection`. Named anchors are resolved by the renderer, so they cannot be checked.
     - (d) Generalise `label-parameter-validator.ts` to any controller parameter typed `ParameterType:labelId`.
     - (e) Optionally, warn about a CanvasController attached in a timeline block.
   - `compiler/eligius-lint.ts` (`lintCompiledConfig`):
     - pass `customRenderers: host?.renderers ?? []`, so E320 is active;
     - pass the shader template names as `templates`, so a misspelt shader is E001.
5. **CLI**
   - `dev/host-module.ts`: `HostRegistrations.renderers` and `pick('renderers', host.renderers)`.
   - `bundler/runtime-bundler.ts` `generateEntryPoint`: a `renderers` map built from the declarations. `extractUsedSystemEntries` cannot see renderer names. CanvasController and PinnedLabelController are found like other built-in controllers, and PinnedLabelController imports LabelController itself.
   - `smoke/smoke-runner.ts:236`: pass `renderers`.
   - MCP tools (`mcp/tools/project.ts`, `mcp/brief/adopt.ts`): list renderers.
6. **Shaders: templates map** (owner decision 17a).
   - Add a shader asset type for `.frag`, `.vert` and `.glsl` (`utils/asset-type-inference.ts` EXTENSION_MAP :23, grammar AssetType :227).
   - The bundler and the smoke runner emit those files as a `templates` map for `createImporter` and `EligiusResourceImporter`.
   - The lint `templates` option gets their names.
   - References compile to `'template:<name>'` strings inside `rendererOptions`.
   - Templates are not sanitised and must only reach renderers.
7. **Behaviour change.** Built-in controllers erase their configuration keys after attach (decision 21). Eligian programs whose second `addController` in one action relied on an omitted optional argument leaking from the first now get the default.
8. **LANGUAGE_SPEC.md 3.2.5**
   - The `renderer` declaration.
   - Both controllers, with point and named anchors.
   - Shader imports.
   - Attaching canvases in init actions.
9. **Test doubles**
   - `IEligiusEngine`: `onFrame` and `requestFrame`.
   - `IEngineServices`: `onFrame`, `requestFrame` and `getParameterRegistry`.
   - `ITimelineAction`: `runId`.
   - Phase 3 adds no services member.
10. **Breaking for hosts.** A host controller named `CanvasController` or `PinnedLabelController` must be renamed.


### Internal (not exported)

`src/util/frame-clock.ts` defines:

```ts
class FrameClock {
  constructor(host: IFrameClockHost, scheduler: IFrameScheduler, options: {maxFrameDelta: number});
  subscribe(handler, options): () => void;
  setRunning(running: boolean): void;
  request(cause): void;
  destroy(): void;
}

interface IFrameClockHost {
  readPosition(time): number | undefined; // undefined = hold
  isPlaying(): boolean;
  duration(): number;
  timelineUri(): string;
  progress(name, position): number | undefined;
}
```

`src/util/parameter-registry.ts` holds `ParameterRegistry`.

Nothing new is reachable from `configuration-resolver.ts`, `metadata.ts`, `configuration-api.ts` or `lint.ts` except types and generated metadata.

## Semantics table

`progress` means `getActionProgress(action.duration, frame.position, frame.duration)`. Bindings are F4 `animateParameter` bindings. Frames are delivered on animation frames, never synchronously from a transport call. Transport causes coalesce with the last one winning. `subscribe` and `invalidate` never replace a transport cause.

| Transition / source | Frame clock reports | Action progress and bindings |
|---|---|---|
| **play** (`start()`, autoplay success) | After the active source's `onActivated`: one `'start'` frame, `playing:true`, `deltaTime:0`, `jump` only if the source activated at a position other than the last delivered frame's (the engine passes the activation position with the request; the first frame reads a clock that has moved on). Then one `'frame'` per rAF, with deltaTime capped at maxFrameDelta. A rejected activation delivers nothing. | Continuous. Progress can run ahead of start operations, which dispatch does not await. A binding starts when its start operation runs, up to one dispatch interval after the crossing, and evaluates at the current position (it never replays from 0). |
| **pause** | RAF and video latch the exact position (below the duration) without emitting. The engine dispatches (lastTick, latch] and emits `'time'`, then `'pause'`. One `'pause'` frame at `engine.position`, `playing:false`, `jump:false`. Then idle. | Frozen at `engine.position`. Bindings are evaluated in the pause frame. |
| **resume** | The source re-emits the latch, and the reconcile is a no-op. `'start'` frame with `jump:false`, `deltaTime:0`. Ticks continue from the latch. | Continuous, no jump. |
| **seek forward or backward** (playing or paused) | Held from the `seek()` call until the step settles, including asynchronous end operations and the video `'seeked'`. One `'seek'` frame at the target: `jump:true`, `deltaTime:0`, `positionDelta:0`. When playing, frames continue from the re-anchored source. A superseded seek delivers no frame of its own; the seek, stop or switch that replaced it delivers its own. | Jumps to the value at the target. Bindings of runs that ended are released with the value at the target position: progress 1 gives `to`, progress 0 gives `from`. Restarted actions get a new `runId` and re-bind. |
| **switchTimeline** | Held from just before `previousSource.deactivate()` until `timelineChange`, so no frame for the old timeline at 0. One `'switch'` frame with the new `timelineUri` at the target, `jump:true`. Then `'start'` once the new source activates (a switch starts playback, as it does today). A `pause()` before activation leaves only the `'switch'` frame. Also correct for a shared video source, because the frame reads whichever source is active. | Names resolve on the new timeline. Bindings of the old timeline are released without writing, because `timelineUri` differs. |
| **stop** | One `'stop'` frame at 0, `playing:false`, `jump:true`. Then idle. | Progress at 0. Ended runs are released with the value at 0. |
| **natural end** (clocked source, no loop) | The `'end'` boundary records `_endedAt = duration`, and the source deactivates (`engine.position` becomes 0). The next frame is `'complete'` at the duration, `playing:false`, `jump:false`. Then idle. | 1 for every action ending at or before the duration. Bindings write `to`. |
| **loop wrap** (clocked source) | Frames in the same rAF before the wrap tick are capped at the duration. The next frame is `'loop'` at about 0, `jump:true`. | Old runs are released with the value at about 0 (`from`), and restarted runs re-bind. No flash of `to`. Binding count stays constant. |
| **gap** (hidden tab, long task) | When the raw wall delta exceeds maxFrameDelta: `'gap'`, `jump:true`, `deltaTime:0`. | Correct by position. |
| **destroy** | `clock.destroy()` runs right after `_destroyed = true`: the pending frame is cancelled and subscribers are dropped. No frame afterwards, and `onFrame` returns a no-op. | The registry is disposed with services: nothing more is written. |
| **new subscriber or requestFrame() while idle** | One `'subscribe'` or `'invalidate'` frame at the resting position. It is held until a position exists. | Current values. |
| **source: raf** | `sessionStart + (t - startTime - loopOffset) / 1000`, clamped to `[lastReported, duration]`. It uses the same `start` as animationInterval, so it does not drift and works with any `tickInterval`. | Smooth at display rate. |
| **source: video** | `video.currentTime` while active, not seeking and finite. It stands still while the video buffers. The duration is reported before `'end'`. | Smooth, follows the media. |
| **source: scroll** | `getPosition()`: scroll events run before rAF. Frames arrive every rAF while active (`positionDelta` may be 0 or negative). The `'start'` and `'end'` boundaries create no causes. | Exact for the scroll position. |
| **source: keyboard** | `getPosition()`. Steps, Home and End are ordinary `'frame'` frames with a positionDelta. | Stepwise. |
| **source: custom** | `getPosition()` unless it implements `getFramePosition`. | At the source's update rate. |

## Configuration example

The host registers `GlobeScene` (extends CanvasControllerBase) under `controllers` and a shader under `templates`. LottieController gets a `target`. A timeline action drives both declaratively.

```json
{
  "initActions": [{
    "id": "init-scene", "name": "InitScene", "endOperations": [],
    "startOperations": [
      {"id": "o1", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
      {"id": "o2", "systemName": "getControllerInstance", "operationData": {"systemName": "GlobeScene"}},
      {"id": "o3", "systemName": "addControllerToElement", "operationData": {
        "contextType": "webgl2", "target": "globe", "fragmentShader": "template:shader/globe.frag"}},
      {"id": "o4", "systemName": "selectElement", "operationData": {"selector": "#intro"}},
      {"id": "o5", "systemName": "getControllerInstance", "operationData": {"systemName": "LottieController"}},
      {"id": "o6", "systemName": "addControllerToElement", "operationData": {
        "url": "assets/intro.json", "autoplay": false, "loop": false, "target": "intro"}}
    ]
  }],
  "timelines": [{
    "id": "main", "uri": "main", "type": "animation", "duration": 30, "loop": false, "selector": "#timeline",
    "timelineActions": [{
      "id": "ta1", "name": "OrbitIn", "duration": {"start": 0, "end": 8}, "endOperations": [],
      "startOperations": [
        {"id": "a1", "systemName": "animateParameter", "operationData": {
          "target": "globe", "parameter": "cameraDistance", "from": 12, "to": 4, "easing": "easeInOutCubic"}},
        {"id": "a2", "systemName": "animateParameter", "operationData": {
          "target": "intro", "parameter": "progress", "from": 0, "to": 1}}
      ]
    }]
  }]
}
```

The LottieController data lists the controller's existing properties only partly; fill in the rest (renderer and so on) as today.

```ts
import {
  CanvasControllerBase, EligiusResourceImporter, EngineFactory,
  type ICanvasControllerData, type ICanvasRenderContext, type IFrameInfo, type TParameterValue,
} from 'eligius';
import globeFrag from './shaders/globe.frag?raw';

interface IGlobeData extends ICanvasControllerData { target: string; fragmentShader: string }

export class GlobeScene extends CanvasControllerBase<IGlobeData, WebGL2RenderingContext> {
  name = 'GlobeScene';
  private gl?: WebGL2RenderingContext;
  private cameraDistance = 12;

  protected async setup(ctx: ICanvasRenderContext<WebGL2RenderingContext>) {
    this.gl = ctx.context;
    // compile this.operationData.fragmentShader (resolved GLSL), upload textures ...
    this.addParameterTarget(ctx.services, this.operationData!.target, {
      parameterNames: ['cameraDistance'],
      setParameter: (name: string, value: TParameterValue) => { this.cameraDistance = value as number; },
    });
  }
  protected render(frame: IFrameInfo) {
    if (frame.jump) { /* reset time-integrated state */ }
    // draw with this.cameraDistance, frame.position, frame.progress('OrbitIn')
  }
  protected dispose() { /* delete GL buffers, programs, textures */ }
}

const importer = new EligiusResourceImporter({
  controllers: {GlobeScene},
  templates: {'shader/globe.frag': globeFrag},
});
const {engine} = new EngineFactory(importer, window).createEngine(config);
await engine.init();
const off = engine.onFrame(f => { hud.textContent = f.position.toFixed(2); }, {onlyOnChange: true});
await engine.start();
```

A 2D sketch uses `contextType: '2d'` with `CanvasControllerBase<IData, CanvasRenderingContext2D>`. An SVG morph or audio visualiser needs no canvas: it is a plain `BaseController` subclass using `addFrameListener` and `addParameterTarget`.

## Testing strategy

Read specs/TESTING-GUIDE.md first. Write each spec before its code. Nothing depends on real animation frames.

### Fixtures

- **`src/test/fixtures/frame-scheduler-factory.ts`**
  - `createManualFrameScheduler()` returns `{scheduler, pending(), flush(time), cancelled}`. Callbacks queued during a flush wait for the next one.
  - `createFrameRecorder()` copies each reused frame object.
  - Passed through `engineOptions.frameScheduler`, so no globals are stubbed.
- **`src/test/fixtures/engine-services-factory.ts`** gets:
  - `onFrame` (stores handlers per phase)
  - `requestFrame`
  - `emitFrame(partial)` (fills defaults, runs the phases in order)
  - a real ParameterRegistry from phase 2 on
  - a `currentTimelineUri` option
- **`src/test/fixtures/action-factory.ts`**: mock timeline actions get `runId`.
- **`src/test/fixtures/canvas-factory.ts`** (phase 3)
  - Uses `vi.spyOn(HTMLCanvasElement.prototype, 'getContext')`.
  - Fake `2d`, `webgl` and `webgl2` contexts that record calls, with a `WEBGL_lose_context` spy.
  - Helpers `fireContextLost` and `fireContextRestored`.
- **`src/test/fixtures/observer-factory.ts`** (phase 3)
  - ResizeObserver, IntersectionObserver and matchMedia fakes installed with `vi.stubGlobal`.
  - `unstubGlobals` resets them.

### Unit specs

- **Pure units:** `action-progress`, `frame-clock` (fake host plus manual scheduler; includes the frame-object identity check), `easing`, `parameter-registry` (driven by a fake `onFrame`).
- **Sources:**
  - The RAF spec keeps its `animation-interval` mock, which now returns a start timestamp, and spies on `performance.now`.
  - The video spec uses `video-element-factory`.
  - `animation-interval.spec.ts` keeps its `vi.stubGlobal` rAF pattern.
- **Engine:** new `src/test/unit/eligius-engine-frame.spec.ts`.
  - It uses a mock position source that captures `onPosition`, `onBoundaryReached` and `onActivated`, has an optional `getFramePosition`, a deferred `seek` and a rejectable `activate`.
  - One test per semantics row, plus: pause after a loop wrap, keyboard-like boundaries, seek with asynchronous end operations, a subscriber added during a switch, and two seeks in one rAF.
- **Transport:** `eligius-engine-transport.spec.ts` covers the changed pause order and the zero-length action inside (lastTick, latch].

### Integration and published specs

- `frame-parameters.spec.ts` (phase 2) and `canvas-rendering.spec.ts` (phase 3).
  - Real EngineFactory, importer and RafPositionSource.
  - Ticks come from fake timers plus a stubbed rAF; frames come from the manual scheduler.
- **Long-run counts:**
  - 1000 loop wraps of a short looping timeline leave at most one binding.
  - 1000 subscribe and unsubscribe cycles leave an empty services remover set.
  - 1000 frames with 1000 actions build the progress index once.
  - These check counts, not timings.
- **Published:** `src/test/published/frame-exports.spec.ts` checks the new exports in both `eligius` and `eligius/runtime`, together with `npm run check:types`. The lint node-environment and published lint specs guard the DOM-free entries.

### Manual browser checks (once per phase, Chrome Performance panel, 60 s of playback)

- At most two animation-frame callbacks per frame while ticking.
- No Layout entries inside rAF with canvases and recipe labels.
- No per-frame allocations from Eligius in allocation sampling.
- A flat JS heap after 1000 loop wraps.
- Live WebGL contexts back to baseline after 100 attach and detach cycles.

## Phased plan

### Phase 1: Frame clock and action progress (F1 + F2)

Goal: hosts and controllers draw at display rate in sync with every transport transition and read the progress of any timeline action. This is usable without phases 2 and 3.

Estimate: 6.5 days for one developer with an AI assistant.

#### 1.1 getActionProgress pure function

Create src/action/action-progress.ts exporting getActionProgress(range: IStrictDuration, position: number, timelineDuration: number): number. Rules: a NaN position gives 0; position < start gives 0; a zero-length range (end === start) gives 1 from start on; an open end (end < 0) ends at timelineDuration, and gives 0 when timelineDuration is not finite or not greater than start; otherwise clamp((position - start) / (end - start), 0, 1), so position >= end gives exactly 1 although ranges are half-open. Pure, imports only types. Export it from src/action/index.ts, which src/index.ts and src/runtime.ts already re-export.

Files: src/action/action-progress.ts, src/action/index.ts, src/test/unit/action/action-progress.spec.ts

Tests (write first):
- action-progress.spec.ts: given range [2,4], when position is 3, then progress is 0.5
- given range [2,4], when position is 1, then 0; when position is 4 or 10, then 1
- given zero-length range [2,2], when position is 1.99, then 0; when position is 2, then 1
- given open range [2,-1] and timeline duration 10, when position is 6, then 0.5
- given open range [2,-1] and timeline duration Infinity, when position is 6, then 0
- given a NaN position, then 0

Exit criteria: Spec green; npm run typecheck, npm run lint and npm test -- --run green.

#### 1.2 Frame types and FrameClock core

Add to src/types.ts: TFrameCause, IFrameInfo, TFrameHandler, IFrameSubscriptionOptions and IFrameScheduler exactly as in the roadmap API design. Create src/util/frame-clock.ts (internal, not exported; imports only types, no jquery, lottie-web or engine) with IFrameClockHost and class FrameClock(host, scheduler, {maxFrameDelta}). This increment covers: subscribe(handler, options) returning an idempotent remover; one subscriber array per phase (update, render, overlay), replaced on change (copy-on-write); setRunning(running); destroy(). At most one pending frame handle. A frame is requested only while subscribers exist and the clock is running. Per frame: read host.readPosition(time), fill ONE reused IFrameInfo object (its progress method is bound once in the constructor and calls host.progress(name, frame.position)), set cause 'frame', deltaTime 0 on the first frame of a run and min(raw seconds, maxFrameDelta) afterwards, and call the handlers. Each handler runs in try/catch; a throwing handler is removed and reported once with console.error. The next frame is requested in a finally block. When running and host.isPlaying() is false, the frame is delivered and the clock stops requesting. Removing the last subscriber cancels the pending frame. After destroy() no handler is ever called. Add src/test/fixtures/frame-scheduler-factory.ts: createManualFrameScheduler() returning {scheduler, pending(), flush(time), cancelled} (callbacks queued during a flush wait for the next flush) and createFrameRecorder() (a handler that copies each frame into an array).

Files: src/types.ts, src/util/frame-clock.ts, src/test/fixtures/frame-scheduler-factory.ts, src/test/unit/util/frame-clock.spec.ts

Tests (write first):
- frame-clock.spec.ts: given no subscribers, when setRunning(true), then no frame is requested
- given one subscriber and a running clock, when three frames are flushed 16 ms apart, then the handler receives three frames with cause 'frame' and deltaTime 0, 0.016 and 0.016
- given two flushed frames, then the handler received the same frame object both times
- given two handlers where the first throws, when two frames are flushed, then the second runs twice, the first runs once and console.error is called once
- given handler A removes handler B during a frame, then B is not called in that frame
- given the last subscriber is removed, then the pending frame is cancelled
- given a running clock whose host stops playing, when a frame is flushed, then that frame is delivered with playing false and no further frame is requested
- given destroy(), when a stale frame callback fires, then no handler is called

Exit criteria: frame-clock.spec green; FrameClock imports nothing but types; all gates green.

#### 1.3 FrameClock causes, holds and change flags

Extend FrameClock. request(cause) schedules a frame when none is pending. Coalescing: the transport causes start, pause, seek, switch, stop and loop replace each other (last wins); subscribe and invalidate are only kept when nothing else is pending. A subscribe() while not running requests 'subscribe'. Per frame, in order: (1) position = host.readPosition(time); undefined means hold: no handler runs, the pending cause is kept, and the next frame is requested only while running. (2) cause = the pending cause, else 'complete' when running and not host.isPlaying(), else 'gap' when the raw wall delta exceeds maxFrameDelta, else 'frame'. (3) jump = cause is seek, switch, stop, loop or gap, or cause is start and the activation position passed with request('start', position) differs from the last delivered position. The first subscriber after none resets the last time and position, and a clock still marked running whose host no longer plays becomes idle, so it gets a 'subscribe' frame. (4) deltaTime = 0 for every cause except 'frame'. (5) positionDelta = 0 when jump or on the first delivered frame, else position minus the last delivered position. (6) update handlers run before render handlers, and render handlers before overlay handlers. (7) a handler subscribed with onlyOnChange is skipped when cause is 'frame', positionDelta is 0 and it has already received a frame.

Files: src/util/frame-clock.ts, src/test/unit/util/frame-clock.spec.ts

Tests (write first):
- given an idle clock with a subscriber, when request('seek') then request('pause') happen before one flush, then exactly one frame with cause 'pause' is delivered and nothing more is requested
- given a pending 'stop', when request('invalidate') follows, then the delivered cause is 'stop'
- given an idle clock, when a handler subscribes, then one frame with cause 'subscribe' is delivered
- given readPosition returns undefined on a running clock, when a frame is flushed, then no handler runs and another frame is requested
- given readPosition returns undefined on an idle clock with a pending 'seek', when a frame is flushed, then nothing more is requested and the 'seek' cause is delivered on the next request
- given a running clock with maxFrameDelta 0.1, when 500 ms pass between frames, then the frame has cause 'gap', jump true and deltaTime 0
- given a running clock whose host stops playing with no pending cause, then the last frame has cause 'complete' and jump false
- given a 'seek' frame, then deltaTime is 0, jump is true and positionDelta is 0
- given update, render and overlay handlers subscribed in reverse order, when a frame is flushed, then they run update, render, overlay
- given an onlyOnChange handler and two frames at the same position, then it is called for the first frame only

Exit criteria: All gates green.

#### 1.4 Continuous RAF position

animationInterval (src/util/animation-interval.ts, internal, not exported from index.ts) returns the start timestamp it uses, or undefined when the signal is already aborted. Add IFramePositionSource {getFramePosition(frameTime: number): number} and isFramePositionSource(source) (same pattern as isSeekable) to src/timelineproviders/types.ts. RafPositionSource implements it: _startSession stores _sessionStartTime = the returned start ?? performance.now(); a private _continuousPosition(t) = sessionStartPosition + (t - sessionStartTime - sessionElapsedOffset) / 1000, clamped to [getPosition(), getDuration()]; getFramePosition(t) returns it while active and getPosition() otherwise. There is deliberately NO upper clamp at lastReported + tickInterval: the frame clock's rAF usually runs before the tick's rAF in the same frame, and that clamp would freeze one frame per tick (10 Hz judder). The tick grid, dispatch and every existing test stay unchanged.

Files: src/util/animation-interval.ts, src/timelineproviders/types.ts, src/timelineproviders/position-sources/raf-position-source.ts, src/test/unit/util/animation-interval.spec.ts, src/test/unit/timelineproviders/types.spec.ts, src/test/unit/timelineproviders/position-sources/raf-position-source.spec.ts

Tests (write first):
- animation-interval.spec.ts: given performance.now is 50000 and no document.timeline, when animationInterval starts, then it returns 50000
- animation-interval.spec.ts: given an aborted signal, then it returns undefined
- types.spec.ts: given a RafPositionSource, then isFramePositionSource is true; given a plain IPositionSource object, then false
- raf-position-source.spec.ts: given an active source anchored at t0 with ticks up to 1.0 s, when getFramePosition(t0 + 1050), then it returns 1.05
- given the last reported tick is 1.0 and the next tick is late, when getFramePosition(t0 + 1130), then it returns 1.13
- given duration 60, when getFramePosition is read past 60 s, then it returns 60
- given a looping source that wrapped at 60, when getFramePosition is read 50 ms after the wrap grid point, then it returns 0.05
- given an active source, when seek(30) and getFramePosition(newAnchor + 20), then it returns 30.02
- given a suspended source, then getFramePosition equals getPosition()
- given animationInterval returns undefined, when the session starts, then the anchor is performance.now()

Exit criteria: Existing RAF and animationInterval specs unchanged and green; all gates green.

#### 1.5 Exact pause in RafPositionSource

In RafPositionSource.stopTicking, when this.state === 'suspended' (suspend() sets the state before calling stopTicking, base-position-source.ts:181-190; deactivate() and destroy() call it while the state is still 'active', base-position-source.ts:194-205), compute _continuousPosition(performance.now()), round it to whole milliseconds, clamp it to [getPosition(), getDuration() - 0.001] and call setPosition with it before aborting. It is not emitted because the source is not active. The latch never reaches the duration, so pausing can never complete the timeline without an 'end' boundary. Add a CHANGELOG Unreleased entry: engine.position after pause() is the exact paused time, no longer the last 100 ms tick.

Files: src/timelineproviders/position-sources/raf-position-source.ts, src/test/unit/timelineproviders/position-sources/raf-position-source.spec.ts, CHANGELOG.md

Tests (write first):
- raf-position-source.spec.ts: given an active source whose last tick was 2.0 and performance.now 40 ms later, when suspend(), then getPosition() is 2.04 and no position callback fires
- given a source latched at 2.04, when activated again and 1000 ms elapse, then the reported position is 3.04
- given an active source, when deactivate(), then getPosition() is 0 and no position callback fires
- given an active source, when destroy(), then no position callback fires
- given no wall time passes between the last tick and suspend, then the position equals the last tick
- given duration 10 and a continuous position of 10.05, when suspend(), then getPosition() is 9.999

Exit criteria: All specs green, including the existing suspend and resume tests; all gates green.

#### 1.6 Video frame position, exact pause and natural-end position

VideoPositionSource implements IFramePositionSource: getFramePosition returns video.currentTime while the source is active, the element is not seeking and currentTime is finite, else getPosition(). stopTicking: after video.pause(), when this.state === 'suspended' and currentTime is finite, setPosition(video.currentTime) (not emitted). _handleEnded (video-position-source.ts:695-705): before emitBoundary('end'), when the duration is finite and greater than getPosition(), call setPosition(duration) like RafPositionSource does (raf-position-source.ts:207-211), so actions between the last timeupdate and the end are dispatched and actions ending at the duration are ended. CHANGELOG entries for both behaviour changes.

Files: src/timelineproviders/position-sources/video-position-source.ts, src/test/unit/timelineproviders/position-sources/video-position-source.spec.ts, CHANGELOG.md

Tests (write first):
- video-position-source.spec.ts: given an active source with video.currentTime 3.21 and last timeupdate 3.0, then getFramePosition returns 3.21
- given video.seeking is true, then getFramePosition returns getPosition()
- given currentTime is NaN, then getFramePosition returns getPosition()
- given a playing video with currentTime 5.37 and last timeupdate 5.2, when suspend(), then getPosition() is 5.37 and no position callback fires
- given an active source, when deactivate(), then getPosition() is 0 and nothing is emitted
- given a playing non-looping video whose last timeupdate was 9.8 of 10, when 'ended' fires, then position 10 is emitted before the 'end' boundary

Exit criteria: Video and engine specs green; all gates green.

#### 1.7 Engine dispatches up to the pause position

EligiusEngine.pause() (eligius-engine.ts:579-591): after source.suspend(), call this._onTimeHandler(source.getPosition()) and then emit 'pause'. Effects: actions in (last tick, paused position] are started or ended at pause time (including zero-length actions, which a reconcile can never start because coversPosition is half-open), 'time' is emitted before 'pause', engine.position, timeline-time listeners and the started actions agree while paused, and on resume the source re-emits the same position so the reconcile in _onTimeHandler (eligius-engine.ts:1593-1600) is a no-op. Update the transport and engine specs that assert event order on pause. CHANGELOG: pause emits 'time' before 'pause'; start operations of actions crossed by the latch run at pause time.

Files: src/eligius-engine.ts, src/test/unit/eligius-engine-transport.spec.ts, src/test/unit/eligius-engine.spec.ts, CHANGELOG.md

Tests (write first):
- eligius-engine-transport.spec.ts: given a playing engine whose source latches 3.04 on suspend after a last tick of 3.0, when pause() is called, then 'time' 3.04 is emitted before 'pause'
- given a zero-length action at 3.02, when pause() latches 3.04, then the action is started before 'pause'
- given a paused engine latched at 3.04, when start() resumes and the source re-emits 3.04, then no action is started or ended a second time
- given a source that does not latch (position unchanged), when pause() is called, then no 'time' event is emitted

Exit criteria: Transport, engine, adapter and integration specs green; all gates green.

#### 1.8 Engine onFrame: play, pause, stop, destroy

Add onFrame(handler, options?) => () => void and requestFrame(): void to IEligiusEngine, and frameScheduler?: IFrameScheduler and maxFrameDelta?: number (seconds, default 0.1, validated as a positive finite number like maxCatchUp) to IEligiusEngineOptions. EligiusEngine creates its FrameClock lazily on the first onFrame call; the default scheduler wraps globalThis.requestAnimationFrame and cancelAnimationFrame and is resolved only then, so constructing an engine in Node never touches them. Host: readPosition returns undefined without an active source, else source.getFramePosition(time) for an IFramePositionSource and source.getPosition() otherwise; isPlaying is source.state === 'active'; duration and timelineUri read the active source and URI; progress returns undefined until increment 1.11. Seams: the onActivated callback of the active source (_onFirstFrameCallback) calls setRunning(true) and request('start'); pause() requests 'pause' after emitting 'pause'; stop() requests 'stop'; _destroy() calls clock.destroy() right after _destroyed = true (eligius-engine.ts:1208); requestFrame() requests 'invalidate'. After destroy, onFrame returns a no-op remover and requestFrame does nothing. Update the typed IEligiusEngine doubles: createMockEngine in src/test/unit/adapters/engine-input-adapter.spec.ts:97 and createRejectingEngine in src/test/unit/adapters/engine-eventbus-adapter.spec.ts:532 (the others use 'as unknown as IEligiusEngine'). CHANGELOG: IEligiusEngine.onFrame and requestFrame are required for custom engine classes.

Files: src/types.ts, src/eligius-engine.ts, src/test/unit/eligius-engine-frame.spec.ts, src/test/unit/adapters/engine-input-adapter.spec.ts, src/test/unit/adapters/engine-eventbus-adapter.spec.ts, CHANGELOG.md

Tests (write first):
- eligius-engine-frame.spec.ts: given an engine with a subscriber, when start() resolves and the source fires onActivated, then the next frame has cause 'start', playing true and deltaTime 0
- given a playing engine whose source implements getFramePosition, when frames are flushed, then frame.position equals getFramePosition(frameTime)
- given a source without getFramePosition, then frame.position equals getPosition()
- given a playing engine, when pause() is called, then the next frame has cause 'pause', playing false and position equal to engine.position, and no further frame is requested
- given a playing engine, when stop() is called, then one frame with cause 'stop', position 0 and playing false is delivered
- given a paused engine, when requestFrame() is called, then one frame with cause 'invalidate' at engine.position is delivered
- given a pending frame, when destroy() is called, then the frame is cancelled and no handler runs again
- given no subscribers, when the engine plays, then the scheduler's requestFrame is never called
- given a rejected activation (autoplay blocked), then no 'start' frame is delivered
- given maxFrameDelta 0, when the engine is constructed, then it throws naming options.maxFrameDelta
- given a destroyed engine, when onFrame is called, then it returns a function and the handler is never called

Exit criteria: New spec green; all existing engine, adapter and integration specs green; typecheck, lint and oxlint green.

#### 1.9 Seek and switch holds

Frames are held (readPosition returns undefined) for the whole of a seek and of a timeline switch, not only while _seekDepth > 0, because seekComplete waits for the end operations of the actions the seek ended (eligius-engine.ts:657-668) while a RAF source is already re-anchored at the target. Add _pendingSeeks: incremented in seek() after validation, just before the step is scheduled, and decremented in a finally attached to the scheduled promise, so it settles however the step ends (completed, superseded, destroyed). Call request('seek') next to the 'seekComplete' emit (eligius-engine.ts:667); the decrement runs in a microtask, before the next animation frame. Add _switching: set just before previousSource.deactivate() (eligius-engine.ts:835) together with clock.setRunning(false), cleared when timelineChange is emitted (eligius-engine.ts:868) and in a finally when _switchTimeline returns early; request('switch') right after the timelineChange emit. readPosition returns undefined while _pendingSeeks > 0, _seekDepth > 0 or _switching.

Files: src/eligius-engine.ts, src/test/unit/eligius-engine-frame.spec.ts

Tests (write first):
- given a playing engine whose source seek is deferred, when frames are flushed during the seek, then no handler runs; when it resolves, then the next frame has cause 'seek' at the target with jump true
- given a playing engine and an action whose end operation is async, when seek() ends it, then no frame is delivered until 'seekComplete' and the first frame after it has cause 'seek'
- given a paused engine, when seek(5) completes, then exactly one frame with cause 'seek', playing false and position 5 is delivered
- given seek(5) superseded by seek(7), when both settle, then only a 'seek' frame at 7 is delivered
- given a playing engine on 'a', when switchTimeline('b', 2) completes and the new source activates, then the frames report timelineUri 'b', the first has cause 'switch' or 'start' and none reports timeline 'a' at position 0
- given switchTimeline('b') followed by pause() before activation, then exactly one frame with cause 'switch' and playing false is delivered
- given two timelines sharing one source object, when switching between them, then frames continue with the new timelineUri
- given a subscriber added while a switch awaits old end operations, then its first frame reports the new timeline

Exit criteria: All gates green.

#### 1.10 Loop and natural end causes

Boundaries create frame causes only for clocked sources (isFramePositionSource: RAF and video), because KeyboardStepSource emits 'end' and 'start' for End, Home and wraps (keyboard-step-source.ts:440-491) and ScrollPositionSource at the page edges (scroll-position-source.ts:199-215) while staying active. For a clocked active source: boundary 'end' sets _endedAt = source.getDuration(); boundary 'start' clears _endedAt and requests 'loop' (RAF and video always emit 'end' then 'start' on a wrap, raf-position-source.ts:207-221, video-position-source.ts:700-716). _endedAt is also cleared on activation, seek(), stop(), switchTimeline() and pause(). readPosition returns _endedAt while the active source is 'inactive' and _endedAt is set, so the clock's final 'complete' frame shows the duration while engine.position is 0. Input-driven sources deliver ordinary frames for Home, End and edge scrolls (cause 'frame', a positionDelta of any sign).

Files: src/eligius-engine.ts, src/test/unit/eligius-engine-frame.spec.ts

Tests (write first):
- given a looping clocked source that reports duration, 0, 'end' and 'start' in one tick, when the next frame is flushed, then its cause is 'loop', jump is true and the position is near 0
- given a frame computed in the same rAF before the wrap tick, then its position is at most the duration
- given a non-looping clocked source that emits 'end' and deactivates, when the next frame is flushed, then its cause is 'complete', playing is false, the position equals the duration, engine.position is 0 and no further frame is requested
- given a looping timeline that wrapped, when pause() is called at 12.3, then the 'pause' frame reports 12.3
- given a keyboard-like source without getFramePosition that emits 'end' and stays active, then the next frame has cause 'frame' and playing true
- given a 'complete' frame, when start() is called, then the next frame has cause 'start' at the activated position

Exit criteria: All gates green.

#### 1.11 frame.progress(name)

Implement the host's progress(name, position): build lazily, per timeline URI, a Map<string, ITimelineAction[]> sorted by start from _getTimelineActionsForUri (timeline action names are not unique, configuration-resolver.ts:501-505); pick the action with that name with the greatest start <= position, or the first one when none has started; return getActionProgress(action.duration, position, source.getDuration()). A name missing from the current timeline returns undefined. A name that no timeline has logs one console.warn per name with a did-you-mean hint from findClosestNames (@util/find-closest-names). No allocation per lookup.

Files: src/eligius-engine.ts, src/test/unit/eligius-engine-frame.spec.ts, src/test/unit/performance/frame-progress.spec.ts

Tests (write first):
- given action 'Reveal' [2,6] on the current timeline, when a frame at position 4 is delivered, then frame.progress('Reveal') is 0.5
- given action [2,4] and a frame at exactly 4 (the action has already ended), then progress is 1
- given two actions named 'Pulse' at [1,2] and [5,6], when frames at 0.5, 3 and 5.5 are delivered, then progress is 0, 1 and 0.5
- given 'Intro' exists only on timeline 'b' and the engine is on 'a', then frame.progress('Intro') is undefined and nothing is logged
- given a name on no timeline, when progress is asked twice, then it is undefined and console.warn is called once with a suggestion
- given a paused engine at 3.5, when seek(2.5) completes for action [2,4], then the 'seek' frame reports 0.25
- frame-progress.spec.ts: given 1000 actions and 10000 frames, then the name index is built once per timeline

Exit criteria: All gates green.

#### 1.12 Services and factory wiring

Add onFrame(handler, options?) and requestFrame() to IEngineServices (src/engine-services.ts). EngineServices.setEngine takes Pick<IEligiusEngine, 'engineRoot' | 'onFrame' | 'requestFrame'>; onFrame delegates to the engine and keeps the remover in a Set that it deletes from when the caller unsubscribes, and dispose() runs the remaining removers; both members throw 'the engine was destroyed' after dispose like the other lookups. createUnavailableServices(context) gets throwing members. createMockServices (src/test/fixtures/engine-services-factory.ts) gets an onFrame vi.fn that stores handlers per phase, a requestFrame vi.fn and an emitFrame(partial) helper that fills IFrameInfo defaults and calls the phases in order (extend the returned type, since TMockServices maps every member to a vi.fn). EngineFactory merges frameScheduler: engineOptions?.frameScheduler ?? a scheduler over its windowRef (that window's requestAnimationFrame and cancelAnimationFrame) into the options of every engine it creates, so an engine in an iframe uses that iframe's frames.

Files: src/engine-services.ts, src/engine-factory.ts, src/test/fixtures/engine-services-factory.ts, src/test/unit/engine-services.spec.ts, src/test/unit/engine-factory.spec.ts

Tests (write first):
- engine-services.spec.ts: given services with an engine, when onFrame(handler) is called, then engine.onFrame receives the handler and its remover is returned
- given 1000 subscribe and unsubscribe cycles, then the tracked remover set is empty
- given two live subscriptions, when dispose() is called, then both removers ran
- given disposed services, when onFrame or requestFrame is called, then it throws 'the engine was destroyed'
- given createUnavailableServices('lint'), when onFrame is called, then it throws naming lint
- engine-factory.spec.ts: given a factory window with requestAnimationFrame spies, when an engine subscribes to frames, then that window's requestAnimationFrame is called
- given engineOptions.frameScheduler, when an engine subscribes, then that scheduler is used and the window's is not
- given createMockServices(), when emitFrame({position: 2}) is called, then handlers subscribed with onFrame receive a frame at 2

Exit criteria: Lint node-environment and published lint specs still green; all gates green.

#### 1.13 BaseController.addFrameListener and public BaseController

Add protected addFrameListener(services: IEngineServices, handler: TFrameHandler, options?: IFrameSubscriptionOptions): void to BaseController (src/controllers/base-controller.ts); it pushes the remover into the listener list, so detach() and the detach inside beginAttach release it. BaseController is not exported today (src/index.ts:1-32), so host controllers cannot extend it: export it from src/index.ts and src/runtime.ts directly, NOT from src/controllers/index.ts, because EligiusResourceImporter imports that barrel as the built-in controller set (eligius-resource-importer.ts:1). ctrls-metadata-generator already skips base-controller.ts (ctrls-metadata-generator.ts:273). TypeDoc with @example.

Files: src/controllers/base-controller.ts, src/index.ts, src/runtime.ts, src/test/unit/controllers/BaseController.spec.ts, src/test/integration/custom-registrations.spec.ts

Tests (write first):
- BaseController.spec.ts: given an attached controller, when addFrameListener is used and the mock emits a frame, then the handler receives it
- given a frame listener, when detach() is called, then the remover returned by services.onFrame is called
- given an attached controller with a frame listener, when attach runs again, then the first subscription is removed before the new one is added
- custom-registrations.spec.ts: given a host class extending BaseController, when it is registered under controllers, then registration succeeds (inherited init, attach and detach pass registration-shape.ts:43)

Exit criteria: npm run ctrls-metadata output unchanged; BaseController is not a built-in controller name; all gates green.

#### 1.14 Phase 1 documentation and export check

README: section 'Frame clock and action progress' with onFrame, IFrameInfo, the causes, the semantics table of this roadmap, the pause behaviour, maxFrameDelta, onlyOnChange, requestFrame, the 16 ms budget shared by subscribers, and a Lottie scrubbing example written as a host controller with addFrameListener. CLAUDE.md: engine lifecycle (onFrame, requestFrame, frame options), Engine services (onFrame, requestFrame), Timeline providers (IFramePositionSource; clocked sources implement getFramePosition), Controllers (addFrameListener, BaseController public). CHANGELOG Unreleased complete for phase 1. Fix the comment in src/controllers/progressbar-controller.ts that claims timeline-time arrives every frame. Add src/test/published/frame-exports.spec.ts asserting that getActionProgress, isFramePositionSource and BaseController are exported from both eligius and eligius/runtime.

Files: README.md, CLAUDE.md, CHANGELOG.md, src/controllers/progressbar-controller.ts, src/test/published/frame-exports.spec.ts

Tests (write first):
- frame-exports.spec.ts: given the built package, when importing eligius and eligius/runtime, then getActionProgress, isFramePositionSource and BaseController are functions in both

Exit criteria: npm run build, npm run test:published and npm run check:types green; all gates green.

### Phase 2: Declarative frame parameters (F4)

Goal: configuration and the Eligian DSL drive any host object, or the built-in LottieController, frame by frame with setParameter and animateParameter. Bindings are tied to action runs, so they never leak across loop wraps or scrubs.

Estimate: 4 days for one developer with an AI assistant.

#### 2.1 Operation scope action and TimelineAction.runId

Add action?: IAction to IOperationScope (src/operation/types.ts) with TypeDoc; set it in Action._createScopeStack (src/action/action.ts) and add an action getter to _pushScope next to the existing currentIndex, eventbus, services and operations getters, so when and forEach scopes see it. Add readonly runId: number to ITimelineAction (src/action/types.ts:17-20) and TimelineAction: it starts at 0 and is incremented in start() at the moment active becomes true (timeline-action.ts:56-63), so an action ended and restarted inside one tick (a loop wrap, two seeks) has a new runId before any frame runs. Update the mock timeline actions in src/test/fixtures/action-factory.ts. Do not touch src/test/differential/reference-interpreter.

Files: src/operation/types.ts, src/action/action.ts, src/action/types.ts, src/action/timeline-action.ts, src/test/fixtures/action-factory.ts, src/test/unit/action/action.spec.ts, src/test/unit/action/timeline-action.spec.ts

Tests (write first):
- action.spec.ts: given an action whose start operation records this.action, when started, then this.action is the action
- given an operation inside a when block and one inside a forEach loop, when executed, then both see this.action as the owning action
- given createDefaultScope, when applyOperation runs, then this.action is undefined
- timeline-action.spec.ts: given a new TimelineAction, then runId is 0; when start() is called, then runId is 1 synchronously
- given an active action, when end() and start() are called back to back, then runId is 2 and active is true
- given an active action, when start() is called again, then runId does not change

Exit criteria: Action specs and the differential suite green; all gates green.

#### 2.2 Easing and interpolation

Create src/util/easing.ts: TEasingName (linear, easeInQuad, easeOutQuad, easeInOutQuad, easeInCubic, easeOutCubic, easeInOutCubic, easeInSine, easeOutSine, easeInOutSine, easeInExpo, easeOutExpo, easeInOutExpo), easings: Readonly<Record<TEasingName, (t: number) => number>> with f(0) = 0 and f(1) = 1, and interpolateValue(from, to, t, out?) for a number or equal-length readonly number[] (writes into out when given; throws 'interpolateValue: from and to must have the same length'). Export TEasingName, easings and interpolateValue from src/index.ts and src/runtime.ts.

Files: src/util/easing.ts, src/index.ts, src/runtime.ts, src/test/unit/util/easing.spec.ts

Tests (write first):
- easing.spec.ts: given every easing, when evaluated at 0 and 1, then it returns 0 and 1
- given easeInOutCubic, when evaluated at 0.5, then it returns 0.5
- given from [0,0], to [2,4], t 0.5 and an out array, then out is [1,2] and the same array is returned
- given arrays of different length, then it throws naming interpolateValue

Exit criteria: All gates green.

#### 2.3 ParameterRegistry with run-keyed bindings

Add public types to src/types.ts: TParameterValue, IParameterTarget, IParameterBindingInput and IParameterRegistry as in the roadmap API design. Create src/util/parameter-registry.ts (internal class ParameterRegistry, DOM-free) constructed with {onFrame, requestFrame, getTimelineUri}. register throws on a duplicate name or a target without setParameter; set throws on an unknown name with a did-you-mean hint (findClosestNames) and on an unknown parameter when parameterNames is given. bind records getTimelineUri() and a fresh flag, subscribes to frames with phase 'update' on the first binding, unsubscribes after the last, and calls requestFrame() so a paused engine applies the value. Per frame: (1) release every binding whose action.runId !== binding.runId or whose action is not active: when frame.timelineUri equals the binding's URI and the target exists, write the value at getActionProgress(action.duration, frame.position, frame.duration) once, then drop it; (2) when cause !== 'frame', positionDelta !== 0 or the binding is fresh, evaluate the remaining bindings: progress, then easing, then interpolateValue into a per-binding reused buffer; (3) per (target, parameter) only the last-registered binding writes; (4) a missing target is skipped and logged once per name; an unknown parameter drops the binding with one console.error. dispose() drops all bindings and targets without writing.

Files: src/types.ts, src/util/parameter-registry.ts, src/test/unit/util/parameter-registry.spec.ts

Tests (write first):
- parameter-registry.spec.ts: given a target and a binding 0 to 10 over [0,10) with linear easing, when a frame at 5 is emitted, then setParameter receives 5
- given no bindings, when a binding is added and later removed, then onFrame was subscribed once with phase 'update' and its remover was called once
- given bind() while nothing plays, then requestFrame is called
- given a binding whose action was ended and restarted before a frame (runId changed), when the next frame arrives, then the old binding is dropped and only the new binding writes
- given 1000 end-and-restart cycles each followed by a re-bind and a frame, then the registry holds one binding
- given a binding whose action ended on the same timeline at position 12 for range [0,10), when the next frame arrives, then setParameter receives the to value once and the binding is dropped
- given a binding whose action ended through a switch, when the next frame has another timelineUri, then nothing is written and the binding is dropped
- given a frame with cause 'frame' and positionDelta 0 after the first evaluation, then nothing is written
- given two active bindings on the same target and parameter, when a frame arrives, then setParameter is called once with the later binding's value
- given a binding whose target registers later, when the next frame arrives, then writes start
- given a target with parameterNames ['a'], when set('t', 'b', 1) is called, then it throws suggesting 'a'
- given register('x') twice, then the second throws naming x
- given dispose(), then later frames write nothing

Exit criteria: All gates green; the module imports no jquery or lottie-web.

#### 2.4 Services wiring and BaseController.addParameterTarget

Add getParameterRegistry(): IParameterRegistry to IEngineServices. EngineServices creates one ParameterRegistry lazily, wired to its own onFrame and requestFrame and to engine.currentTimelineUri (setEngine's Pick gains 'currentTimelineUri'), and disposes it in dispose(). createUnavailableServices gets a throwing member. createMockServices returns a real ParameterRegistry driven by emitFrame and accepts a currentTimelineUri option (default 'timeline'). BaseController gains protected addParameterTarget(services, name, target): void, which registers the target and pushes the remover into the listener list.

Files: src/engine-services.ts, src/controllers/base-controller.ts, src/test/fixtures/engine-services-factory.ts, src/test/unit/engine-services.spec.ts, src/test/unit/controllers/BaseController.spec.ts

Tests (write first):
- engine-services.spec.ts: given services, when getParameterRegistry() is called twice, then the same registry is returned
- given two engines' services, when one registers target 'x', then the other cannot find it
- given disposed services, when getParameterRegistry() is called, then it throws 'the engine was destroyed'
- BaseController.spec.ts: given a controller that called addParameterTarget, when detached, then the target is unregistered
- given createMockServices(), when a target is registered, a binding added and emitFrame called, then the target receives the value

Exit criteria: Operation and controller specs compile and pass; all gates green.

#### 2.5 setParameter operation

Write ISetParameterOperationData first (target: string @required, parameter: string @required, value: TParameterValue @required; all three @erased) in src/operation/set-parameter.ts with @category Animation, export it from src/operation/index.ts and run npm run opers-metadata BEFORE implementing: property-type.ts maps a union to a '|' list of parameter types, and a union containing boolean (true | false members) must be checked; if generation fails, declare value as number | number[] | string and document booleans as 0 and 1, or add an explicit @type tag. Then implement: this.services.getParameterRegistry().set(target, parameter, value) with errors prefixed 'setParameter:'; erase the keys; return the operation data. Run npm run generate-schema. The fields are not chain-resolved, so src/lint/resolving-fields.ts is unchanged.

Files: src/operation/set-parameter.ts, src/operation/index.ts, src/test/unit/operation/set-parameter.spec.ts

Tests (write first):
- set-parameter.spec.ts: given a registered target, when setParameter runs with parameter 'speed' and value 2, then target.setParameter('speed', 2) is called and target, parameter and value are erased
- given an unknown target, then it throws starting with 'setParameter:' and a did-you-mean hint
- given a target with parameterNames ['speed'], when parameter 'sped' is set, then it throws suggesting 'speed'

Exit criteria: npm run metadata and npm run generate-schema succeed; lint conformance spec green; all gates green.

#### 2.6 animateParameter operation

Write IAnimateParameterOperationData first (target: string @required, parameter: string @required, from: number | number[] @required, to: number | number[] @required, easing?: TEasingName; all @erased) with @category Animation, export it, run npm run opers-metadata and check that easing is emitted as a literal list (so E120 checks it) and from and to map to number|array. Implement: throw 'animateParameter: only works in the start operations of a timeline action' unless this.action has a duration and a numeric runId; validate that from and to are both numbers or equal-length number arrays; call getParameterRegistry().bind({target, parameter, from, to, easing: easing ?? 'linear', action, runId: action.runId}). It does not check action.active: the registry releases a binding whose run ended before the next frame and writes the value for the current position, so a start chain that finished late still leaves the right value. Run npm run generate-schema.

Files: src/operation/animate-parameter.ts, src/operation/index.ts, src/test/unit/operation/animate-parameter.spec.ts, src/test/unit/lint/lint-configuration.spec.ts

Tests (write first):
- animate-parameter.spec.ts: given an active timeline action [0,4) and a registered target, when animateParameter runs and a frame at 1 is emitted, then the target receives from + 0.25 * (to - from)
- given easing 'easeInQuad', when a frame at 2 of [0,4) is emitted, then the target receives from + 0.25 * (to - from)
- given a scope without an action (event action or createDefaultScope), then it throws naming animateParameter
- given from [0,0] and to [1], then it throws about equal lengths
- lint-configuration.spec.ts: given animateParameter with easing 'easeInOutQuart', when linted, then E120 lists the allowed easings

Exit criteria: Metadata and schema contain animateParameter; all gates green.

#### 2.7 LottieController as a parameter target

Append target?: string as the last declared property of ILottieControllerMetadata (lottie-controller.ts:85-93; the interface extends IInnerMetadata, so run npm run ctrls-metadata first and check that target is last in the generated properties, because that order is Eligian's positional argument order). When target is set, attach calls addParameterTarget(services, target, adapter) with parameterNames ['progress', 'frame']: 'progress' v calls goToAndStop(Math.round(v * (totalFrames - 1)), true), 'frame' v calls goToAndStop(v, true). A value set before the animation item exists (dynamic lottie-web import pending) is stored and applied once the item is created; detach unregisters through the listener list. goToAndStop stops autoplay playback, which is the intended effect of driving the animation from the timeline; document it in the TypeDoc. Regenerate controller metadata.

Files: src/controllers/lottie-controller.ts, src/test/unit/controllers/LottieController.spec.ts

Tests (write first):
- LottieController.spec.ts: given target 'intro', when attached, then services.getParameterRegistry().find('intro') is defined
- given an attached controller with totalFrames 101, when the registry sets progress 0.5, then goToAndStop(50, true) is called
- given a pending lottie import, when frame 10 is set before the item exists, then goToAndStop(10, true) runs once the item is created
- given an attached controller with a target, when detached, then find('intro') is undefined
- given no target, when attached, then nothing is registered

Exit criteria: Generated controller metadata lists target last; all gates green.

#### 2.8 Long-run integration spec and phase 2 docs

Add src/test/integration/frame-parameters.spec.ts: a real EngineFactory and EligiusResourceImporter with a host controller (extends BaseController, registers itself with addParameterTarget) and a RafPositionSource whose ticks are driven by fake timers plus a stubbed requestAnimationFrame (pattern of animation-interval.spec.ts) and whose frames come from the manual frame scheduler (engineOptions.frameScheduler). Docs: README 'Declarative frame parameters' (setParameter, animateParameter, easings, parameter targets, release rules, and the start-latency note: a binding starts when its action's start operations run, so up to one dispatch interval of a ramp is skipped, never replayed), CLAUDE.md (operations list, IOperationScope.action, TimelineAction.runId, services.getParameterRegistry, addParameterTarget), CHANGELOG.

Files: src/test/integration/frame-parameters.spec.ts, README.md, CLAUDE.md, CHANGELOG.md

Tests (write first):
- frame-parameters.spec.ts: given animateParameter in an action [2,6) and a playing engine, when frames are flushed between ticks, then the target receives strictly increasing values between ticks
- given a looping 0.5 s timeline with an action [0,0.5) that animates a parameter, when it loops 1000 times with a frame after each wrap, then the registry holds at most one binding and no wrap frame writes the to value
- given a paused engine at 3, when seek(5) and then seek(2.5) run, then the target ends at the value for 2.5 and the registry holds one binding
- given switchTimeline to another timeline, when the next frame arrives, then nothing is written for the old timeline's binding
- given pause(), then the 'pause' frame writes the value for engine.position
- given destroy(), then later frame callbacks write nothing

Exit criteria: All gates green; README, CLAUDE.md and CHANGELOG updated.

### Phase 3: Built-in canvas rendering and pinned labels on a 'renderers' kind, controller key erasure, E320, shader templates and release 4.4.0 (F3, F6, F7; F5 recipe)

Goal: Hosts register renderer classes under a new 'renderers' kind: raw WebGL or WebGL2, canvas 2D, or a library such as three.js that creates its own context. Configuration and the Eligian DSL attach them with the built-in CanvasController. CanvasController owns the canvas: layout, device pixel ratio, resize, the off-screen skip, context loss and restore, and teardown. It drives the renderer from the frame clock and redraws after parameter writes, also while paused. The built-in PinnedLabelController pins translated, sanitised DOM labels to world points or to named anchors that the renderer projects, follows moving anchors, and writes only transform and visibility, with no layout reads per frame. Built-in controllers stop leaking their configuration keys to later operations. The linter checks CanvasController renderer names (E320). Shaders stay template: resources, locked by tests, and asset preloading is a documented recipe. The phase ends with the 4.4.0 release and the Eligian hand-off.

Estimate: 7 days for one developer with an AI assistant: 3.1 0.5 d, 3.2 0.5 d, 3.3 0.5 d, 3.4 0.5 d, 3.5 0.25 d, 3.6 0.5 d, 3.7 0.5 d, 3.8 0.5 d, 3.9 0.5 d, 3.10 0.5 d, 3.11 0.5 d, 3.12 0.5 d, 3.13 0.5 d, 3.14 0.5 d, 3.15 0.25 d

#### 3.1 Redraw fixes in the frame clock and the parameter registry

Two defects in the phase 1 and 2 code that the canvas depends on, plus one wrong message. Fix them before any canvas code.
1. src/util/frame-clock.ts request() (:268-277): when the cause is 'subscribe' or 'invalidate' (not a transport cause) and the clock is running, only call _schedule() and leave _pendingCause unchanged.
   - Today _resolveCause (:404-418) returns a pending 'invalidate' while the clock runs, and _deliver gives every cause except 'frame' deltaTime 0. So every requestFrame() during playback costs each subscriber that integrates over time one frame.
   - Idle behaviour is unchanged.
   - Update the TypeDoc of request(), IEligiusEngine.requestFrame (src/types.ts) and IEngineServices.requestFrame (src/engine-services.ts): while playing, the next frame comes anyway as a plain 'frame'.
   - Review fix: the request sets a one-shot flag that makes that frame count as changed for onlyOnChange subscribers (cause and deltaTime unchanged), so item 2 also redraws them while a scroll or keyboard timeline rests.
2. src/util/parameter-registry.ts set() (:190-208): after the target's setParameter returns, call this._options.requestFrame() unless this._inFrame is true.
   - A setParameter operation (for example in an event action) then redraws a paused engine, and also an unchanged scroll or keyboard frame.
   - Binding writes inside the registry's own frame never request one, so nothing loops.
   - Document on IParameterRegistry.set that a set() from a render or overlay handler requests another frame each time.
   - Review fix: a set() on a parameter an active binding drives holds it until the position next moves (positionDelta not 0, or a jump) or a new binding of it writes, so the 'invalidate' frame the set() requested while paused does not undo it.
3. getParameterProblem: an empty parameterNames list gives "Parameter target 'x' has no parameters." instead of "Its parameters are ."
CHANGELOG Unreleased: Changed entries for 1 and 2, and a Fixed entry for 3.

Files: src/util/frame-clock.ts, src/util/parameter-registry.ts, src/types.ts, src/engine-services.ts, src/test/unit/util/frame-clock.spec.ts, src/test/unit/util/parameter-registry.spec.ts, CHANGELOG.md

Tests (write first):
- frame-clock.spec.ts: given a running clock that delivered a frame at t, when request('invalidate') is called and the next frame runs at t + 16 ms, then that frame has cause 'frame' and deltaTime 0.016 (replaces the existing test that expects cause 'invalidate' while running)
- frame-clock.spec.ts: given a running clock whose host stops playing, when request('invalidate') was made before that frame, then the frame still has cause 'complete'
- frame-clock.spec.ts: given an idle clock, when request('invalidate') is called, then exactly one frame with cause 'invalidate' is delivered
- parameter-registry.spec.ts: given a registered target and no frame in progress, when set() writes a value, then requestFrame is called once, after setParameter
- parameter-registry.spec.ts: given a binding whose target forwards each write to registry.set on a second target, when a frame is emitted, then that set does not call requestFrame
- parameter-registry.spec.ts: given a target with parameterNames [], when set('t', 'x', 1) is called, then it throws "Parameter target 't' has no parameters."

Exit criteria: frame-clock, parameter-registry and frame-parameters integration specs green; all gates green.

#### 3.2 Built-in controllers keep their configuration keys to themselves (decision 21)

src/action/action.ts (:194) merges every operation's configured data into one accumulating object (Object.assign), and addControllerToElement erases nothing. A controller's configuration keys therefore reach the next controller in the same operation list:
- a second LottieController without a target inherits the first one's, and its registration throws 'already registered';
- a CanvasController after a LottieController inherits renderer 'svg';
- a LabelController without attributeName inherits the previous label's.
Fix it once for every built-in controller:
1. Give every built-in controller class `static readonly configurationKeys = [...] as const satisfies readonly (keyof <its data interface>)[]`. It lists the keys a configuration sets for that controller, and never a @dependency key:
   - DOMEventListenerController: eventName, actions, actionOperationData
   - KeyboardController: keys, actions, actionOperationData, scope
   - LabelController: translationKey, attributeName
   - LottieController: url, target, renderer, loop, autoplay, animationData, json, labelIds, viewBox, iefallback
   - MutationObserverController: observeAttributes, observeChildList, observeCharacterData, observeSubtree, attributeOldValue, characterDataOldValue, attributeFilter
   - NavigationController: json
   - ProgressbarController: none (empty list)
   - RoutingController: json
   - SubtitlesController: language, subtitleData
   The lists live on the classes. The runtime bundle gains a few strings and no generated metadata, and src/metadata.ts, src/configuration-api.ts and src/lint.ts are untouched.
2. src/types.ts: TControllerClass becomes `(new (...args: any[]) => IController<TOperationData>) & {readonly configurationKeys?: readonly string[]}`, with TypeDoc: a host controller may declare the same static to opt in, and without it nothing changes.
3. src/operation/add-controller-to-element.ts: after a successful attach, read `(controllerInstance.constructor as {configurationKeys?: unknown}).configurationKeys`. When it is an array, delete each string key from operationData.
   - A successful attach is a synchronous return, or the attach promise resolving. Erase before internalResolve merges the attach result.
   - selectedElement and controllerInstance are never in a list.
   - Nothing is erased when init or attach fails: the operation rejects and the list stops anyway.
   - Update the operation's TypeDoc.
4. NavigationController (:67), ProgressbarController (:33) and RoutingController (:52) keep a reference to the passed object. Change them to a shallow copy, so their public operationData keeps its keys after the erasure. The other controllers already copy, for example label-controller.ts:67 and lottie-controller.ts:182.
5. Add src/test/unit/controllers/configuration-keys.spec.ts to keep the lists in sync with the generated metadata (src/controllers/metadata/index.ts). For every class exported by src/controllers/index.ts:
   - configurationKeys exists;
   - it holds no key from dependentProperties;
   - it equals Object.keys(metadata().properties ?? {}).
   LottieController is the one exception. The generator reads only an interface's own properties (src/tools/code-generator/shared.ts:171-186), so its metadata lists only url and target. For it, the spec checks that the metadata keys are a subset of the list, and that the list equals the literal list above.
6. CHANGELOG Unreleased, Changed: built-in controllers no longer pass their configuration keys on to later operations in the same list. A configuration that relied on the leak must repeat the value.

Files: src/types.ts, src/operation/add-controller-to-element.ts, src/controllers/dom-event-listener-controller.ts, src/controllers/keyboard-controller.ts, src/controllers/label-controller.ts, src/controllers/lottie-controller.ts, src/controllers/mutation-observer-controller.ts, src/controllers/navigation-controller.ts, src/controllers/progressbar-controller.ts, src/controllers/routing-controller.ts, src/controllers/subtitles-controller.ts, src/test/unit/operation/add-controller-to-element.spec.ts, src/test/unit/controllers/configuration-keys.spec.ts, src/test/unit/controllers/NavigationController.spec.ts, src/test/unit/controllers/RoutingController.spec.ts, CHANGELOG.md

Tests (write first):
- add-controller-to-element.spec.ts: given a controller class with static configurationKeys ['a', 'b'] and operation data {selectedElement, controllerInstance, a: 1, b: 2, c: 3}, when the operation succeeds, then the returned data has c, selectedElement and controllerInstance and has neither a nor b
- add-controller-to-element.spec.ts: given that controller with an attach that returns a pending promise, when the operation runs, then a and b are present until the promise resolves and gone after the operation's promise resolved
- add-controller-to-element.spec.ts: given a controller class without configurationKeys, when the operation succeeds, then every key stays
- add-controller-to-element.spec.ts: given an attach that throws, when the operation runs, then it throws and a and b are still in the data
- add-controller-to-element.spec.ts: given two LabelControllers run in sequence on one accumulating data object, the first with attributeName 'title' and the second without, when both attach, then the second controller has no attributeName and writes its text as HTML
- add-controller-to-element.spec.ts: given two LottieControllers run in sequence on one accumulating data object with createMockServices, the first with target 'intro' and the second without, when both attach, then only 'intro' is registered and the second attach does not throw
- configuration-keys.spec.ts: given every class exported from src/controllers/index.ts, then each has configurationKeys, none of them is in its metadata dependentProperties, and they equal its generated metadata property names (LottieController excepted)
- configuration-keys.spec.ts: given LottieController, then its generated metadata property names are a subset of configurationKeys and configurationKeys equals url, target, renderer, loop, autoplay, animationData, json, labelIds, viewBox, iefallback
- NavigationController.spec.ts: given init with operation data, when json is later deleted from that object, then controller.operationData still has json
- RoutingController.spec.ts: given init with operation data, when json is later deleted from that object, then controller.operationData still has json

Exit criteria: All gates green; npm run ctrls-metadata output unchanged; existing controller specs unchanged and green.

#### 3.3 Renderer contract and the 'renderers' registration kind

1. src/controllers/types.ts: add TCanvasContextType, TCanvasContext, ICanvasSize, IRendererContext, TProjectionAnchor, IProjectedPoint, IRenderer and IProjectionTarget exactly as in the 'Phase 3 additions' API section.
   - These are types only, already re-exported by src/index.ts and src/runtime.ts.
   - IRenderer.project takes `anchor: TProjectionAnchor` (readonly number[] | string) and returns boolean, where false means it does not know the anchor.
   - Its TypeDoc states the motion rule: projectionVersion is bumped after every render, so labels follow moving named anchors with no extra renderer work.
   - Nothing is value-exported from the controllers barrel, because the barrel is the built-in controller set.
2. src/types.ts:
   - add TRendererClass beside TControllerClass;
   - add renderers?: Readonly<Record<string, TRendererClass>> to IEligiusResourceRegistrations, with TypeDoc and an extended @example (IImporterResources inherits it);
   - add 'renderer' to TRegisteredResourceKind;
   - add an optional getRendererNames?(): string[] to IResourceImporter, documented like getFunctionNames.
3. src/importer/registration-shape.ts: add case 'renderer'. The switch must stay exhaustive for oxlint.
   - A value that is not a class gives 'must be a renderer class, got <describeKind>.'
   - A class whose prototype lacks setup, render or dispose gives "must implement IRenderer: it has no '<method>' method." It names the first missing one, in that order.
   - Inherited methods count; arrow-function class fields do not.
4. src/importer/eligius-resource-importer.ts:
   - add ['renderers', 'renderer'] to REGISTRATION_KINDS;
   - add getRendererNames(), returning this._listNames([], 'renderer');
   - reject a renderer registered under a built-in name even with override: true: "registrations.renderers.X uses the built-in name 'X'; override does not apply to renderers, rename it." Otherwise override would replace a built-in controller, and NavigationController's createInstance('LabelController') would build a renderer;
   - update the class TypeDoc.
5. src/importer/create-importer.ts: add ['renderers', 'renderer'] to RESOURCE_KINDS after controllers, return getRendererNames: () => namesOf('renderer'), and update the TypeDoc.
6. src/configuration/configuration-resolver.ts:
   - describeNonOperation gets a branch before the class check: "'X' is a renderer, not an operation: name it in the renderer property of a CanvasController.", used when getImporterNames(importer, 'getRendererNames') lists the name;
   - the provider check also rejects names listed as renderers.
7. CHANGELOG Unreleased:
   - Added: the renderers kind, the renderer types and getRendererNames.
   - Breaking: TRegisteredResourceKind gains 'renderer'.
The lint support comes in 3.12.

Files: src/controllers/types.ts, src/types.ts, src/importer/registration-shape.ts, src/importer/eligius-resource-importer.ts, src/importer/create-importer.ts, src/configuration/configuration-resolver.ts, src/test/unit/importer/eligius-resource-importer.spec.ts, src/test/unit/importer/create-importer.spec.ts, src/test/unit/configuration/configuration-resolver.spec.ts, src/test/integration/custom-registrations.spec.ts, CHANGELOG.md

Tests (write first):
- eligius-resource-importer.spec.ts: given renderers {Globe: a class with setup, render and dispose}, when the importer is constructed, then getRendererNames() is ['Globe'] and import('Globe') returns {Globe: thatClass}
- eligius-resource-importer.spec.ts: given renderers {Globe: a class without render}, when constructed, then it throws "EligiusResourceImporter: registrations.renderers.Globe must implement IRenderer: it has no 'render' method."
- eligius-resource-importer.spec.ts: given renderers {Globe: a plain function}, when constructed, then it throws 'registrations.renderers.Globe must be a renderer class, got a function.'
- eligius-resource-importer.spec.ts: given 'Globe' under controllers and under renderers, when constructed, then it throws that 'Globe' is registered more than once (as a controller and as a renderer)
- eligius-resource-importer.spec.ts: given renderers {LabelController: a renderer class} and override true, when constructed, then it throws that override does not apply to renderers
- eligius-resource-importer.spec.ts: given a registered renderer, then neither getControllerNames() nor getOperationNames() lists it
- create-importer.spec.ts: given resources.renderers {Globe}, when createImporter runs, then getRendererNames() is ['Globe'] and import('Globe') returns the class
- create-importer.spec.ts: given a renderer class without dispose, when createImporter runs, then it throws "createImporter: resources.renderers.Globe must implement IRenderer: it has no 'dispose' method."
- create-importer.spec.ts: given an operation and a renderer both named 'Globe', when createImporter runs, then it throws that it is provided more than once (as an operation and as a renderer)
- configuration-resolver.spec.ts: given an importer listing renderer 'Globe' and an operation with systemName 'Globe', when resolved, then the error names the JSON path and says 'Globe' is a renderer, not an operation
- custom-registrations.spec.ts: given a renderer class whose setup, render and dispose are inherited from a base class, when registered, then registration succeeds

Exit criteria: All gates green; npm run ctrls-metadata output unchanged; a custom IResourceImporter without getRendererNames still type-checks.

#### 3.4 Canvas and observer test fixtures

src/test/fixtures/canvas-factory.ts:
- installFakeContexts() spies with vi.spyOn(HTMLCanvasElement.prototype, 'getContext') and returns one recording fake per (canvas, type).
  - The 2D fake has vi.fn clearRect, fillRect, drawImage and setTransform.
  - The webgl and webgl2 fakes have vi.fn viewport, clear, drawArrays and isContextLost. getExtension('WEBGL_lose_context') returns one {loseContext, restoreContext} spy object per context.
  - It returns {getContextSpy, contextFor(canvas), failNext(type)}. failNext makes the next getContext of that type return null.
- fireContextLost(canvas, type) and fireContextRestored(canvas, type) dispatch a cancelable 'webglcontextlost' or 'webglcontextrestored' Event ('contextlost' or 'contextrestored' for '2d') and return it, so specs can assert defaultPrevented.
- setElementSize(element, width, height) defines clientWidth and clientHeight with Object.defineProperty (configurable), because jsdom reports 0.
- createRecordingRendererClass(options?) returns a class whose setup, render, dispose, resize, setParameter, project, contextLost and contextRestored are PROTOTYPE methods. Each delegates to a vi.fn spy and appends to a shared, ordered calls log. Registration checks the prototype, so vi.fn instance fields would be rejected. The class also has:
  - a static instances list;
  - configurable contextType, contextAttributes, continuous and parameterNames;
  - an optional deferred setup that exposes resolve and reject;
  - an option to leave out each optional hook;
  - a configurable projector. The default writes {x: 0, y: 0, visible: true} and returns true. An anchors option ({[name]: [x, y]}) makes project resolve those names and return false for any other string.
src/test/fixtures/observer-factory.ts installs everything through vi.stubGlobal, and unstubGlobals resets it:
- stubResizeObserver() returns {instances, trigger(target, {width, height})}. trigger calls the callback with entries carrying contentRect. observe, unobserve and disconnect are spies.
- stubIntersectionObserver() returns {instances, setIntersecting(target, boolean)}.
- stubMatchMedia() records addEventListener and removeEventListener on one MediaQueryList fake per query. It returns {queries(), setPixelRatio(n)}. setPixelRatio stubs devicePixelRatio and fires 'change' on the query for the old ratio.
CanvasController reads constructors from element.ownerDocument.defaultView, so the fixture spec first asserts that document.defaultView sees the stubs under pool vmThreads. If it does not, the fixtures also define the fakes on document.defaultView and restore them in an afterEach they register.
Document both fixtures in specs/TESTING-GUIDE.md and in the fixture list of CLAUDE.md.

Files: src/test/fixtures/canvas-factory.ts, src/test/fixtures/observer-factory.ts, src/test/unit/fixtures/canvas-observer-fixtures.spec.ts, specs/TESTING-GUIDE.md, CLAUDE.md

Tests (write first):
- canvas-observer-fixtures.spec.ts: given installFakeContexts(), when a canvas calls getContext('webgl2') twice, then the same fake is returned and its getExtension('WEBGL_lose_context').loseContext is a spy
- canvas-observer-fixtures.spec.ts: given failNext('webgl2'), then the next getContext('webgl2') returns null and the one after returns the fake
- canvas-observer-fixtures.spec.ts: given a listener that calls preventDefault, when fireContextLost(canvas, 'webgl2') runs, then the returned event is defaultPrevented
- canvas-observer-fixtures.spec.ts: given createRecordingRendererClass(), then checkShape('renderer', thatClass) returns undefined
- canvas-observer-fixtures.spec.ts: given createRecordingRendererClass({anchors: {ISS: [5, 6]}}), when an instance projects 'ISS' and 'Mars', then 'ISS' returns true with x 5 and y 6 and 'Mars' returns false
- canvas-observer-fixtures.spec.ts: given stubResizeObserver(), then document.defaultView.ResizeObserver is the stub and trigger(target, {width: 10, height: 5}) calls the callback with that contentRect
- canvas-observer-fixtures.spec.ts: given stubIntersectionObserver(), when setIntersecting(target, false) runs, then the callback receives isIntersecting false
- canvas-observer-fixtures.spec.ts: given stubMatchMedia() at ratio 1, when setPixelRatio(2) runs, then devicePixelRatio is 2 and the '(resolution: 1dppx)' query fired change
- canvas-observer-fixtures.spec.ts: given setElementSize(div, 400, 300), then div.clientWidth is 400 and div.clientHeight is 300

Exit criteria: Fixture spec green; TESTING-GUIDE lists both fixtures; all gates green.

#### 3.5 CanvasController data, metadata and init

Create src/controllers/canvas-controller.ts. It must contain exactly one exported class, because the generator takes the first exported class per file. Its data interface ICanvasControllerOperationData is flat: no extends, no tuple and no DOM type. Properties in this order, which becomes the Eligian positional order:
1. selectedElement (@dependency)
2. renderer: string (@required)
3. target?: string
4. rendererOptions?: Record<string, unknown>
5. maxPixelRatio?: number
6. renderWhenHidden?: boolean
Write the interface first, then a minimal export class CanvasController extends BaseController<ICanvasControllerOperationData>:
- name 'CanvasController';
- static readonly configurationKeys = ['renderer', 'target', 'rendererOptions', 'maxPixelRatio', 'renderWhenHidden'] as const satisfies readonly (keyof ICanvasControllerOperationData)[];
- an attach that only calls beginAttach, and the base detach.
Export the class and the type from src/controllers/index.ts. Then run npm run ctrls-metadata and npm run generate-schema BEFORE writing init, and lock the generated order and types in a spec.
init(operationData):
- validates, with errors prefixed 'CanvasController:':
  - renderer is a non-empty string;
  - target, when given, is a non-empty string;
  - rendererOptions, when given, is a plain object (isPlainObject);
  - maxPixelRatio, when given, is a positive finite number;
- stores a copy with the defaults maxPixelRatio 2, renderWhenHidden false and rendererOptions {}.
The keys are erased from the shared operation data by addControllerToElement (3.2), not by init.
Class TypeDoc with an @example: attach in an init action, and let the renderer declare its context.

Files: src/controllers/canvas-controller.ts, src/controllers/index.ts, src/test/unit/controllers/CanvasController.spec.ts, src/test/unit/importer/eligius-resource-importer.spec.ts

Tests (write first):
- CanvasController.spec.ts: given the generated metadata CanvasController(), then its properties are renderer, target, rendererOptions, maxPixelRatio and renderWhenHidden in that order; renderer is required and ParameterType:string, rendererOptions is ParameterType:object, maxPixelRatio is ParameterType:number, renderWhenHidden is ParameterType:boolean, and dependentProperties is ['selectedElement']
- CanvasController.spec.ts: given operation data without renderer or with renderer '', when init runs, then it throws naming renderer
- CanvasController.spec.ts: given maxPixelRatio 0, -1 or Infinity, when init runs, then it throws naming maxPixelRatio
- CanvasController.spec.ts: given rendererOptions [1, 2], when init runs, then it throws naming rendererOptions
- CanvasController.spec.ts: given valid data, when init runs and the original object is changed afterwards, then the controller keeps the copied values with the defaults maxPixelRatio 2 and renderWhenHidden false
- CanvasController.spec.ts: given valid data, when addControllerToElement runs with the stub controller, then the returned operation data no longer has renderer, target, rendererOptions, maxPixelRatio or renderWhenHidden and still has selectedElement
- eligius-resource-importer.spec.ts: given a default importer, then getControllerNames() contains CanvasController, and registering a controller named CanvasController without override throws the shadow error

Exit criteria: npm run metadata and npm run generate-schema succeed; configuration-keys spec green with CanvasController; lint conformance spec green (CanvasController is a built-in name in both the importer and the lint metadata); all gates green.

#### 3.6 CanvasController lifecycle: renderer, layout, context, setup and teardown

attach(eventbus, services) is async and resolves after renderer.setup, so an init action, and engine.init(), wait for shader compilation and texture loads. There is no timeout (decision 19); document that a load that never settles holds engine.init(). Every failure is a rejection, which addControllerToElement turns into a detach. Steps:
1. beginAttach(eventbus); gen = ++this._generation; create an AbortController.
2. host = selectedElement[0]; with none, throw 'CanvasController: no element selected'. win = host.ownerDocument.defaultView.
3. Renderer class:
   - lookupNamedEntry('CanvasController', renderer, n => services.getImport(n), 'renderer');
   - then checkShape('renderer', value) from @importer/registration-shape.ts. A problem throws "CanvasController: '<name>' is not a renderer: <problem> Register renderer classes under renderers." A class that is not a renderer is never constructed;
   - then new RendererClass(eventbus).
4. contextType = renderer.contextType ?? 'webgl2' (decision 22), validated against '2d', 'webgl', 'webgl2' and 'none'. The error lists them.
5. Host position, read once: when win.getComputedStyle(host).position is 'static', set host.style.position = 'relative' and remember the old inline value for detach.
6. Canvas:
   - create it from host.ownerDocument with class 'eligius-canvas' and the inline style position absolute, left 0, top 0, width 100%, height 100%, display block. It fills the host's padding box, which is also the origin of absolutely positioned label children, and its CSS size never depends on its backing store or its siblings;
   - context: null for 'none', else canvas.getContext(contextType, renderer.contextAttributes). Null throws "CanvasController: could not create a '<type>' context for renderer '<name>'. The browser or device may not support it." This happens before the canvas is inserted;
   - then host.prepend(canvas), so positioned siblings such as pinned labels paint above it.
7. Size:
   - cssWidth/cssHeight = canvas.clientWidth/clientHeight;
   - pixelRatio = min(win.devicePixelRatio || 1, maxPixelRatio);
   - width/height = max(1, round(css * pixelRatio)), assigned to canvas.width and canvas.height;
   - one ICanvasSize object per attachment, updated in place later.
8. Build one IRendererContext {canvas, context, contextType, size, options: rendererOptions, services, eventbus, signal}. Keep the renderer in a local as well as in a field. Set state 'setting-up' and await renderer.setup(ctx).
9. After the await:
   - when gen !== this._generation, the controller was detached or attached again in the meantime:
     - dispose THIS attach's renderer (the local) in try/catch, logging with console.error;
     - if the controller is not attached (isAttached false), throw new Error('CanvasController: detached before renderer setup finished'), so addControllerToElement rejects and the operation list stops. An init action then does not run on after engine.destroy();
     - if a newer attach is running, resolve without doing anything else;
   - when setup rejected, set state 'failed' and rethrow;
   - otherwise set state 'ready'. Frames come in 3.7.
detach(eventbus) is idempotent and safe after any partial attach:
- ++generation; abort the signal;
- super.detach (listeners, frame subscription, parameter target);
- dispose the renderer when its state is 'ready' or 'failed'. A renderer still in 'setting-up' is disposed by the attach continuation, so every setup call is matched by exactly one dispose after it settled;
- WEBGL_lose_context.loseContext(), only for a 'webgl' or 'webgl2' context this controller created;
- remove the canvas, restore the host's inline position and clear the fields.
Every step runs in try/catch. The first error is rethrown at the end, or an AggregateError when there are several. The renderer and canvas getters return null outside an attachment.

Files: src/controllers/canvas-controller.ts, src/test/unit/controllers/CanvasController.spec.ts, src/test/unit/operation/add-controller-to-element.spec.ts

Tests (write first):
- CanvasController.spec.ts: given renderer 'Globe' provided through createMockServices({imports}) and rendererOptions {a: 1}, when attached, then the host's first child is a canvas with class eligius-canvas and position absolute, getContext('webgl2', contextAttributes) was called, and setup received that canvas, the fake context, contextType 'webgl2', options {a: 1}, the services, the eventbus and an unaborted signal
- CanvasController.spec.ts: given a renderer declaring contextType '2d', when attached, then setup receives the fake 2D context
- CanvasController.spec.ts: given a renderer declaring contextType 'none', when attached, then getContext is never called and setup receives context null
- CanvasController.spec.ts: given a renderer declaring contextType 'webgpu', when attached, then attach rejects listing 2d, webgl, webgl2 and none
- CanvasController.spec.ts: given getContext returns null, when attached, then attach rejects naming 'webgl2' and 'Globe' and the host has no canvas
- CanvasController.spec.ts: given renderer 'LabelController', when attached, then attach rejects with "CanvasController: 'LabelController' is not a renderer" and no LabelController was constructed
- CanvasController.spec.ts: given renderer 'Glob' that nothing provides, when attached, then attach rejects starting with "CanvasController: could not retrieve renderer 'Glob'."
- CanvasController.spec.ts: given a host whose computed position is static, when attached and then detached, then the host was position relative while attached and its original inline position is restored
- CanvasController.spec.ts: given canvas clientWidth 400, clientHeight 300 and devicePixelRatio 3, when attached, then canvas.width is 800, canvas.height is 600 and setup's size is {width 800, height 600, cssWidth 400, cssHeight 300, pixelRatio 2}
- CanvasController.spec.ts: given a pending setup, when detach runs and setup then resolves, then dispose runs once after setup settled, the attach promise rejects with 'detached before renderer setup finished' and the signal was aborted
- CanvasController.spec.ts: given a pending setup, when attach is called again, then the first attach resolves without error, its renderer is disposed once and only one canvas remains
- CanvasController.spec.ts: given an attached webgl2 controller, when detach runs twice, then dispose, loseContext and the canvas removal each happen once
- CanvasController.spec.ts: given contextType '2d' or 'none', when detached, then loseContext is never called
- CanvasController.spec.ts: given dispose throws, when detached, then the canvas is removed, loseContext ran and detach rethrows the dispose error
- add-controller-to-element.spec.ts: given a CanvasController whose renderer setup rejects, when the operation runs, then it rejects with the setup error, dispose ran once, the controller is not registered on the element, no canvas remains and the CanvasController keys are still in the data

Exit criteria: All gates green; every lifecycle spec asserts that no canvas remains after detach.

#### 3.7 Frame-driven rendering, redraw on change, error containment and the projection target

After a successful setup in the same generation:
1. addFrameListener(services, this._handleFrame) in the default 'render' phase, without onlyOnChange; the controller filters frames itself.
2. When target is set, addParameterTarget(services, target, adapter). The adapter implements IProjectionTarget:
   - parameterNames: renderer.parameterNames when renderer.setParameter exists, else []. With [], every set fails with 'has no parameters' (3.1);
   - setParameter(name, value): calls renderer.setParameter and sets dirty;
   - element: the host;
   - projectionVersion: a counter;
   - project(anchor, out):
     - returns false when the renderer has no project;
     - sets out.visible = false and returns true while the controller is not ready or the context is lost;
     - otherwise calls renderer.project(anchor, out) and returns false when that returns false;
     - otherwise sets out.visible = false when out.x or out.y lies outside [0, cssWidth] x [0, cssHeight], and returns true.
     The anchor, an array or a string, is passed through unchanged.
3. Set dirty = true and call this._invalidate(). _invalidate is a private helper that calls services.requestFrame() inside try/catch. It ignores the error the services throw after the engine was destroyed, because destroy does not detach a canvas outside the engine container.
Add the internal guard src/util/guards/is-projection-target.ts (setParameter and project functions, numeric projectionVersion). It is not exported.
_handleFrame(frame) returns without rendering when any of these holds:
- state is not 'ready';
- the context is lost or the canvas is off screen (flags filled in 3.9, false until then);
- size.cssWidth or size.cssHeight is 0;
- rendering is suspended after an error;
- !renderer.continuous && !dirty && frame.cause === 'frame' && frame.positionDelta === 0.
Otherwise it calls renderer.render(frame) in try/catch, clears dirty and increments projectionVersion. The increment after every render is what makes labels follow moving named anchors (IRenderer.project contract).
On a throw (decision 18):
- report the error once per failure streak through eventbus.reportError?.(new Error("CanvasController: renderer '<name>' threw in render", {cause: error}), {source: 'CanvasController'}), or through console.error when the eventbus has no reportError;
- suspend rendering. A frame whose cause is not 'frame', a resize (3.8) or a context restore (3.9) ends the suspension, and render is tried again; a new throw starts a new streak.
The handler never throws, so the frame clock never removes it.
TypeDoc covers:
- continuous;
- the redraw rule: a changed position, a transport frame, a parameter write, a resize;
- the error policy;
- the target and the anchor forms.

Files: src/controllers/canvas-controller.ts, src/util/guards/is-projection-target.ts, src/test/unit/controllers/CanvasController.spec.ts, src/test/unit/util/guards/is-projection-target.spec.ts

Tests (write first):
- CanvasController.spec.ts: given an attached controller, when emitFrame({cause: 'frame', positionDelta: 0.016}) runs, then render receives that frame
- CanvasController.spec.ts: given a rendered frame, when a 'frame' frame with positionDelta 0 follows, then render is not called again; given continuous true, then it is
- CanvasController.spec.ts: given a 'pause', 'seek' or 'invalidate' frame with positionDelta 0, then render runs
- CanvasController.spec.ts: given setup resolved, then services.requestFrame was called once after setup and not before
- CanvasController.spec.ts: given target 'globe' and parameterNames ['cameraDistance'], when registry.set('globe', 'cameraDistance', 4) runs and a 'frame' frame with positionDelta 0 follows, then renderer.setParameter received ('cameraDistance', 4) and render runs once
- CanvasController.spec.ts: given an animateParameter-style binding on 'globe', when a frame is emitted, then setParameter is called before render in that frame
- CanvasController.spec.ts: given a renderer without setParameter, when registry.set('globe', 'x', 1) runs, then it throws "Parameter target 'globe' has no parameters."
- CanvasController.spec.ts: given target 'globe' and a pending setup, then registry.find('globe') is undefined until setup resolves
- CanvasController.spec.ts: given target 'globe', then isProjectionTarget(registry.find('globe')) is true, and project forwards [1, 2, 3] and the string 'ISS' unchanged with the same out object to renderer.project
- CanvasController.spec.ts: given a renderer whose project returns false for 'Mars', then the target's project('Mars', out) returns false; given a renderer without project, then the target's project returns false
- CanvasController.spec.ts: given a projected x of -1 or above cssWidth, then the target's project returns true with visible false
- CanvasController.spec.ts: given a rendered frame, then the target's projectionVersion increased by one; given a skipped frame, then it is unchanged
- CanvasController.spec.ts: given render throws on two consecutive changed 'frame' frames, then render was called once and reportError once; when a 'seek' frame follows, then render is called again
- CanvasController.spec.ts: given an eventbus without reportError, when render throws, then console.error is called once
- CanvasController.spec.ts: given target 'globe' already registered by another controller, when attached through addControllerToElement, then the operation rejects naming 'globe', dispose ran and no canvas remains
- CanvasController.spec.ts: given a detached controller, then registry.find('globe') is undefined and frames no longer call render
- is-projection-target.spec.ts: given an object with setParameter, project and projectionVersion, then true; given a plain parameter target, then false

Exit criteria: All gates green; detaching unregisters the target.

#### 3.8 Resize and device pixel ratio

A private _measure() does the following:
- reads canvas.clientWidth and clientHeight. This is the only layout read, and it never runs in the frame path;
- pixelRatio = min(win.devicePixelRatio || 1, maxPixelRatio);
- width/height = max(1, round(css * pixelRatio)). Assign them to canvas.width/height only when they differ, because assigning clears the canvas;
- updates the shared ICanvasSize in place;
- when anything changed:
  - projectionVersion++, dirty = true, and the error suspension ends;
  - when state is 'ready', renderer.resize?.(size) in try/catch, reported once like render errors;
  - then this._invalidate().
Triggers, installed in attach before setup so that no change is missed:
- a ResizeObserver on the canvas when win.ResizeObserver exists. Its first notification arrives right after observe(), usually during setup;
- otherwise addListener(eventbus, 'timeline-resize', ...), which fires on window resize, 200 ms debounced, only with input.resize;
- when win.matchMedia exists, a 'change' listener on win.matchMedia(`(resolution: ${win.devicePixelRatio}dppx)`). After each change it is registered again for the new ratio, and the old listener is removed.
All three call _measure.
During setup, _measure still updates the canvas and the size object, but resize() is not called. After setup, compare the size with a snapshot taken before setup (width, height, cssWidth, cssHeight, pixelRatio). When it differs, call renderer.resize?.(size) once, before the first frame.
Observer and media-query releases go into a release list that detach runs inside its try/catch.

Files: src/controllers/canvas-controller.ts, src/test/unit/controllers/CanvasController.spec.ts

Tests (write first):
- CanvasController.spec.ts: given an attached controller and a ResizeObserver, when the canvas becomes 500 by 250 at devicePixelRatio 2 and the observer triggers, then the canvas is 1000 by 500, renderer.resize receives the same size object, projectionVersion increased and requestFrame was called
- CanvasController.spec.ts: given the observer triggers with an unchanged size, then canvas.width is not assigned (setter spy) and resize is not called
- CanvasController.spec.ts: given the ResizeObserver triggers with a new size while setup is pending, when setup resolves, then setup's size object shows the new size and resize is called exactly once after setup
- CanvasController.spec.ts: given no ResizeObserver on the window, when timeline-resize is broadcast after the canvas grew, then the canvas is measured again
- CanvasController.spec.ts: given matchMedia, when the pixel ratio changes from 1 to 2, then the backing size doubles, the old query's listener was removed and a listener on '(resolution: 2dppx)' was added
- CanvasController.spec.ts: given a paused, rendered canvas, when a resize happens, then the next 'invalidate' frame renders although positionDelta is 0
- CanvasController.spec.ts: given a canvas of CSS size 0 by 0, when changed frames arrive, then render is not called; when the observer reports 200 by 100, then the next frame renders
- CanvasController.spec.ts: given 100 emitted frames, then the canvas clientWidth getter is never read during a frame
- CanvasController.spec.ts: given services that were disposed, when the ResizeObserver triggers, then nothing throws
- CanvasController.spec.ts: given detach, then the ResizeObserver was disconnected, no matchMedia listener remains and timeline-resize no longer measures

Exit criteria: No layout read in the per-frame path (getter spies); all gates green.

#### 3.9 Off-screen skip, context loss and restore, long-run cycles

1. Off screen: unless renderWhenHidden is true, and when win.IntersectionObserver exists, observe the canvas.
   - visible starts true and follows isIntersecting.
   - While not visible, frames skip render.
   - Becoming visible sets dirty, increments projectionVersion and calls _invalidate().
2. Context loss. Listeners are added with {signal}, so the abort in detach removes them:
   - 'webglcontextlost' and 'webglcontextrestored' for 'webgl', 'webgl2' and 'none' (a library renderer's own WebGL context fires them on this canvas);
   - 'contextlost' and 'contextrestored' for '2d'.
   On lost: event.preventDefault() (needed for the browser to restore the context), lost = true, projectionVersion++, then renderer.contextLost?.() in try/catch, reported once.
   On restored, capture gen and set state 'setting-up':
   - for 'none': await renderer.contextRestored?.(ctx). Never dispose, because the library restores its own resources and its dispose may force a context loss;
   - for '2d', 'webgl' and 'webgl2': await renderer.contextRestored(ctx) when the renderer has it. Otherwise call renderer.dispose() and then await renderer.setup(ctx) again, because every GPU resource is invalid after a loss;
   - afterwards, when gen changed: dispose as in 3.6 and stop;
   - on success: state 'ready', lost = false, the error suspension ends, dirty, projectionVersion++, _invalidate();
   - on failure: report once, stay lost, and set state 'ready' so detach disposes.
   While lost, frames skip render and the target's project reports visible false.
3. Add the long-run count test: 1000 attach and detach cycles through addControllerToElement and removeControllerFromElement, with a target.

Files: src/controllers/canvas-controller.ts, src/test/unit/controllers/CanvasController.spec.ts

Tests (write first):
- CanvasController.spec.ts: given an IntersectionObserver reporting not intersecting, when changed frames arrive, then render is not called
- CanvasController.spec.ts: given an off-screen canvas, when it becomes intersecting, then requestFrame is called and the next unchanged frame renders
- CanvasController.spec.ts: given renderWhenHidden true, then no IntersectionObserver is created and frames render
- CanvasController.spec.ts: given a webgl2 canvas, when webglcontextlost fires, then the event is defaultPrevented, contextLost was called, later frames do not render and the target's project reports visible false
- CanvasController.spec.ts: given a lost webgl2 context and a renderer with an async contextRestored, when webglcontextrestored fires, then render stays skipped until contextRestored resolves, then requestFrame is called and frames render again
- CanvasController.spec.ts: given a lost webgl2 context and a renderer without contextRestored, when the context is restored, then dispose and then setup run again with the same canvas and context, and after detach the setup and dispose counts are equal
- CanvasController.spec.ts: given contextType 'none' and a renderer without contextRestored, when the context is lost and restored, then dispose is not called and rendering resumes
- CanvasController.spec.ts: given a '2d' canvas, when contextlost fires, then render stops until contextrestored fires
- CanvasController.spec.ts: given a renderer whose render threw (suspended), when the context is restored, then rendering resumes
- CanvasController.spec.ts: given a pending contextRestored, when detach runs, then no frame renders afterwards and dispose runs exactly once after contextRestored settled
- CanvasController.spec.ts: given contextRestored rejects, then the error is reported once and frames keep skipping render
- CanvasController.spec.ts: given detach, then a later webglcontextlost calls nothing and the IntersectionObserver was disconnected
- CanvasController.spec.ts: given 1000 attach and detach cycles with target 'globe', then the host has no canvas, the mock services hold no frame subscriber, registry.find('globe') is undefined, every ResizeObserver and IntersectionObserver was disconnected, no matchMedia listener remains and loseContext was called as often as getContext

Exit criteria: All gates green; the long-run spec checks counts only.

#### 3.10 PinnedLabelController data, metadata, styles and translated text

Create src/controllers/pinned-label-controller.ts with one exported class and the flat IPinnedLabelControllerOperationData. Properties in this order (the Eligian positional order):
1. selectedElement (@dependency)
2. target: string (@required), the CanvasController target that projects the anchor
3. anchor: number[] | string (@required, @type=ParameterType:array|ParameterType:string). Either a world point passed unchanged to the renderer's project, for example [x, y, z], or the name of an anchor the renderer resolves, for example 'ISS' (decision 16)
4. translationKey?: string (@type=ParameterType:labelId)
Verify the union BEFORE relying on it. Write the interface and a stub class first, with name 'PinnedLabelController' and static readonly configurationKeys = ['target', 'anchor', 'translationKey'] as const satisfies readonly (keyof IPinnedLabelControllerOperationData)[]. Export both from src/controllers/index.ts. Run npm run ctrls-metadata and npm run generate-schema, then lock the result in a spec:
- the generated anchor type is exactly 'ParameterType:array|ParameterType:string'. That is the text forEach's collection already gets (src/operation/metadata/for-each.ts:23). The explicit @type tag fixes the member order, which would otherwise follow TypeScript's union order (src/tools/code-generator/property-type.ts:76-83). Eligian's metadata-converter.ts:30-44 splits it into two types;
- jsonschema/operations/add-controller-to-element.json still has operationData with additionalProperties true. The schema does not describe controller data, so the union needs no schema change.
If the generator rejects the tag, stop and fix the generator in this increment before going on.
init:
- validates, with errors prefixed 'PinnedLabelController:':
  - target is a non-empty string;
  - anchor is either a non-empty array of finite numbers or a non-empty string;
- stores a copy, with a frozen copy of an array anchor.
The keys are erased from the shared operation data by addControllerToElement (3.2).
attach(eventbus, services):
- beginAttach;
- remember the element's inline position, left, top, transform and visibility, then set position absolute, left 0, top 0 and visibility hidden. The label shows once a projection places it (3.11);
- with a translationKey, create new LabelController(), imported from ./label-controller.ts so a createImporter bundle needs no LabelController registration. Track it before calling init({selectedElement, translationKey}) and attach(eventbus), so detach can release it even when its attach throws. The text is then translated, re-rendered on language-change and sanitised exactly as LabelController does it.
detach is idempotent: super.detach, detach the inner LabelController in try/catch, restore the remembered inline styles, then rethrow the first error.
TypeDoc covers:
- the placement rule: the label must be a descendant of the CanvasController's element, with no other positioned element in between, because the label's left/top 0 and the canvas share that element's padding box;
- the label is centred on the anchor, and offsets go in CSS margins;
- the anchor forms: a point, or a named anchor the renderer resolves and the label follows.

Files: src/controllers/pinned-label-controller.ts, src/controllers/index.ts, src/test/unit/controllers/PinnedLabelController.spec.ts

Tests (write first):
- PinnedLabelController.spec.ts: given the generated metadata PinnedLabelController(), then its properties are target, anchor and translationKey in that order, target and anchor are required, anchor is 'ParameterType:array|ParameterType:string', translationKey is ParameterType:labelId and dependentProperties is ['selectedElement']
- PinnedLabelController.spec.ts: given anchor [1, 2, 3] or 'ISS', when init runs, then it accepts, and an array anchor is stored as a frozen copy
- PinnedLabelController.spec.ts: given anchor [], [1, 'a'], [NaN], '' or 5, or a missing target, when init runs, then it throws naming the property
- PinnedLabelController.spec.ts: given valid data, when addControllerToElement runs, then the returned operation data no longer has target, anchor or translationKey
- PinnedLabelController.spec.ts: given translationKey 'labels.paris' and a request-translation responder returning 'Paris<script>x()</script>', when attached, then the element's html is 'Paris'; when language-change is broadcast and the responder returns a new text, then the new text is rendered
- PinnedLabelController.spec.ts: given no translationKey, when attached, then the element's content is unchanged
- PinnedLabelController.spec.ts: given an element with inline style 'position: relative; top: 4px', when attached, then position is absolute, left and top are 0 and visibility is hidden; when detached, then the original inline styles are restored
- PinnedLabelController.spec.ts: given an attached label with a translationKey, when detached twice, then language-change no longer renders and nothing throws

Exit criteria: npm run metadata and npm run generate-schema succeed with the anchor union; configuration-keys spec and lint conformance spec green with the new built-in name; all gates green.

#### 3.11 Pinned label placement in the overlay phase

In attach, call addFrameListener(services, this._place, {phase: 'overlay'}), so labels run after every render handler of the same frame.
_place(frame):
1. target = services.getParameterRegistry().find(name). This is a Map lookup, not cached, so a re-attached canvas is picked up. When target is undefined or fails isProjectionTarget(target), hide the label (written only on change). A target that exists but is not a projection target logs console.warn once.
2. When target differs from the last one seen, check once that target.element.contains(element). This is a DOM walk, not a layout read. When it does not, console.warn once: 'the label is not inside the CanvasController element; its position will be offset'.
3. Skip the projection when target is the same object and target.projectionVersion equals the last version seen, because nothing was drawn or resized since. CanvasController bumps the version after every render, so a named anchor that moves is re-projected in the same frame as the render that drew it (the IRenderer.project motion rule).
4. Otherwise call target.project(anchor, out) on one reused {x, y, visible} object, in try/catch.
   - A throw hides the label and is reported once through eventbus.reportError?.(error, {source: 'PinnedLabelController'}), or console.error.
   - A false result hides the label. It is reported once per attachment through eventbus.reportError, or console.warn when there is none: "PinnedLabelController: target '<target>' cannot project anchor '<anchor>': its renderer has no project method or does not know this anchor." Projection keeps running on later versions, so an anchor the renderer learns later (a model that finished loading) shows the label without a re-attach.
5. Round x and y to device pixels: Math.round(v * dpr) / dpr, with dpr = the devicePixelRatio of the element's window, or 1.
6. Write style.visibility only when it changes. When visible and x or y changed, write style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`. No layout reads, no will-change, and nothing is allocated when nothing changed.

Files: src/controllers/pinned-label-controller.ts, src/test/unit/controllers/PinnedLabelController.spec.ts

Tests (write first):
- PinnedLabelController.spec.ts: given a projection target 'globe' (registered by hand in the real registry, with an element that contains the label) whose project writes {x: 120, y: 40.3, visible: true} and returns true, when a frame is emitted at devicePixelRatio 2, then transform is 'translate(120px, 40.5px) translate(-50%, -50%)' and visibility is 'visible'
- PinnedLabelController.spec.ts: given the projection reports visible false, then visibility is 'hidden'
- PinnedLabelController.spec.ts: given no target registered, when a frame is emitted, then the label stays hidden; when the target registers, then the next frame places it
- PinnedLabelController.spec.ts: given projectionVersion unchanged over 100 frames, then project was called once
- PinnedLabelController.spec.ts: given projectionVersion incremented between frames with an unchanged projection, then project is called again and style.transform was written once in total (setter spy)
- PinnedLabelController.spec.ts: given anchor 'ISS' and a target whose project receives the string 'ISS' and writes a new x on each version, when three frames with new versions are emitted, then the transform follows each new x
- PinnedLabelController.spec.ts: given anchor 'Mars' and a target whose project returns false, when three frames with new versions are emitted, then the label stays hidden and reportError is called once naming 'Mars' and the target; when project starts returning true, then the next frame with a new version shows the label
- PinnedLabelController.spec.ts: given an eventbus without reportError and a project that returns false, then console.warn is called once
- PinnedLabelController.spec.ts: given a plain parameter target 'intro' without project, when frames are emitted, then the label stays hidden and console.warn is called once
- PinnedLabelController.spec.ts: given a target whose element does not contain the label, then console.warn is called once naming the CanvasController element
- PinnedLabelController.spec.ts: given a render-phase subscriber that changes the projected point and bumps projectionVersion, when a frame is emitted, then the label shows the new point in that same frame
- PinnedLabelController.spec.ts: given project throws, when three frames with new versions are emitted, then the label is hidden and the error is reported once
- PinnedLabelController.spec.ts: given frames are emitted, then getBoundingClientRect, offsetLeft and clientWidth of the label are never read
- PinnedLabelController.spec.ts: given 1000 attach and detach cycles, then no frame subscriber, no language-change handler and no inline style written by the controller remains

Exit criteria: All gates green.

#### 3.12 Lint: customRenderers and E320 (decision 20)

1. src/lint/types.ts: add customRenderers?: readonly string[] to ILintOptions. TypeDoc: the names of the renderer classes the host registers under renderers. When given, a CanvasController renderer outside this list is E320; when left out, renderer names are not checked.
2. src/lint/lint-importer.ts:
   - renderers = [...(options.customRenderers ?? [])];
   - return getRendererNames: () => [...renderers];
   - import() serves a StubRenderer class for those names, after functions and before placeholders. Its prototype setup, render and dispose do nothing;
   - add the renderers to the unknown-name did-you-mean list.
   With that, a declared renderer named as an operation systemName gets the resolver's "'X' is a renderer, not an operation" message (3.3) as E001, as at runtime.
3. src/lint/rules.ts:
   - ILintContext gains customRenderers: ReadonlySet<string> | undefined (undefined when the option is left out).
   - lintOperationList tracks the controller of the list, last one wins:
     - a getControllerInstance whose operationData.systemName is a literal string (getParsedChain === null) sets it;
     - a getControllerInstance with any other systemName clears it.
   - On an addControllerToElement, call a new lintCanvasRenderer when all of these hold:
     - the tracked controller equals CANVAS_CONTROLLER_NAME, a string constant 'CanvasController' in rules.ts. The constant avoids importing the controller, so the lint entry stays free of jquery and lottie-web;
     - context.customRenderers is defined;
     - operationData.renderer is a literal string (not a chain) that is not in the set.
   - lintCanvasRenderer reports E320 (error) at <dataPath>.renderer: "addControllerToElement: CanvasController renderer 'Glob' is not in the customRenderers lint option. Did you mean 'Globe'?" (findClosestNames, formatDidYouMean). Without a suggestion the message ends "Register it under renderers and add it to customRenderers."
   - A missing renderer, a non-string renderer or a chain is not reported. LottieController's own renderer property never matches, because the rule is keyed on the controller name.
4. src/lint/lint-configuration.ts: fill customRenderers in the context, and add E320 to the code list in the TypeDoc.
5. README: the lint code table and the lint options list. CLAUDE.md: the Linting paragraph's code list. CHANGELOG Unreleased, Added: customRenderers and E320.

Files: src/lint/types.ts, src/lint/lint-importer.ts, src/lint/rules.ts, src/lint/lint-configuration.ts, src/test/unit/lint/lint-configuration.spec.ts, src/test/unit/lint/seeded-corpus.spec.ts, src/test/unit/lint/conformance.spec.ts, src/test/unit/lint/resolver-parity.spec.ts, README.md, CLAUDE.md, CHANGELOG.md

Tests (write first):
- lint-configuration.spec.ts: given customRenderers ['Globe'] and a CanvasController with renderer 'Glob', when linted, then E320 is reported at ...operationData.renderer and suggests Globe
- lint-configuration.spec.ts: given no customRenderers option, when a CanvasController names any renderer, then there is no E320
- lint-configuration.spec.ts: given customRenderers ['Globe'] and a LottieController with renderer 'svg', when linted, then there is no E320
- lint-configuration.spec.ts: given customRenderers ['Globe'] and a CanvasController renderer '$operationdata.rendererName', when linted, then there is no E320
- lint-configuration.spec.ts: given a list with getControllerInstance CanvasController then getControllerInstance LabelController before an addControllerToElement with renderer 'Glob', when linted with customRenderers ['Globe'], then there is no E320 (last one wins)
- lint-configuration.spec.ts: given customRenderers ['Globe'] and 'Globe' as an operation systemName, when linted, then E001 says 'Globe' is a renderer, not an operation
- seeded-corpus.spec.ts: given the valid configuration with a CanvasController renderer 'Glob' and __options {customRenderers: ['Globe']}, then E320 is reported at ...operationData.renderer
- conformance.spec.ts: given the generated CanvasController metadata, then it has a required property named renderer, and src/controllers/index.ts exports a class whose name is the rule's CANVAS_CONTROLLER_NAME
- conformance.spec.ts: given customRenderers ['Globe'] for the lint importer and renderers {Globe} for the runtime importer, then both getRendererNames() equal ['Globe']; given neither, then both are empty
- resolver-parity.spec.ts: given a renderer 'Globe' named as an operation systemName, when linted with customRenderers ['Globe'] and resolved at runtime with EligiusResourceImporter({renderers: {Globe}}), then the E001 message equals the runtime error

Exit criteria: Lint specs, seeded corpus, conformance and resolver parity green; src/test/unit/lint/node-environment.spec.ts and src/test/published/lint-entry.spec.ts green (no jquery or lottie-web reached); all gates green.

#### 3.13 End to end: canvas, parameters, labels, key erasure and shader templates (F7 locked)

Add src/test/integration/canvas-rendering.spec.ts, using the harness of frame-parameters.spec.ts:
- a real EngineFactory, EligiusResourceImporter({renderers: {Globe, Sketch}, templates: {'shader/globe.frag': 'void main() {}'}}) and RafPositionSource;
- ticks from fake timers plus a stubbed requestAnimationFrame, and frames from createManualFrameScheduler() through engineOptions.frameScheduler;
- the canvas and observer fixtures installed and element sizes stubbed.
Globe and Sketch are defined in the spec with prototype methods.
- Globe is webgl2 with parameterNames ['cameraDistance'] and a project that understands points and the named anchor 'ISS'. The position of 'ISS' moves with frame.position in render.
- Sketch is '2d'.
- Both record into one ordered call log: setParameter, render, and the label transform writes through a style setter spy.
The configuration has:
- ONE init action that attaches:
  - a LottieController with target 'intro' (lottie-web is mocked by src/test/setup.ts);
  - a CanvasController for Globe {renderer: 'Globe', target: 'globe', rendererOptions: {fragmentShader: 'template:shader/globe.frag'}};
  - a PinnedLabelController with a point anchor and one with anchor 'ISS', both on children of the globe host;
  - a second CanvasController for Sketch with neither target nor maxPixelRatio. Together with the Lottie before it, this proves that no key leaks from one controller to the next (3.2);
- a timeline action [2, 6) that runs animateParameter on globe.cameraDistance;
- an event action that runs setParameter on globe.cameraDistance.
Add the F7 lock to src/test/unit/lint/lint-configuration.spec.ts.
No source changes are expected. A failure here is fixed in the code of the increment that owns the behaviour.

Files: src/test/integration/canvas-rendering.spec.ts, src/test/unit/lint/lint-configuration.spec.ts

Tests (write first):
- canvas-rendering.spec.ts: given Globe attached in an init action, when engine.init() resolves, then setup has completed, saw options.fragmentShader equal to the registered template source, and the renderer was constructed with the engine's eventbus
- canvas-rendering.spec.ts: given the init action with a Lottie, two canvases and two labels, then the Lottie registered 'intro', Globe registered 'globe', the Sketch canvas registered no parameter target and has the default maxPixelRatio, and each label is placed from its own anchor
- canvas-rendering.spec.ts: given animateParameter on 'globe' over [2, 6), when frames at 3 and 4 are flushed, then each frame logs setParameter, then render, then the label transform writes
- canvas-rendering.spec.ts: given the label on anchor 'ISS', when frames at changing positions are flushed, then its transform follows the moving anchor in the same frame as each render
- canvas-rendering.spec.ts: given a paused engine, when the event action's setParameter runs and one frame is flushed, then Globe renders exactly once more and the labels are projected again
- canvas-rendering.spec.ts: given a playing scene, when requestFrame() is called between two frames, then the next frame's deltaTime equals the wall delta
- canvas-rendering.spec.ts: given a playing scene, when pause() is called and three more frames are flushed, then exactly one more render happens, at engine.position
- canvas-rendering.spec.ts: given the Sketch renderer, when the engine plays, then its fake 2D context records one draw per changed frame
- canvas-rendering.spec.ts: given destroy() while Globe's setup is still pending in the init action, when setup resolves, then no later operation of that init action ran (no label attached), dispose ran once and engine.init() rejects
- canvas-rendering.spec.ts: given destroy(), then both renderers' dispose ran once, loseContext ran for the webgl2 context only, both canvases are gone and the labels' inline styles are restored
- canvas-rendering.spec.ts: given two engines on one page, each with a CanvasController target 'globe' and a label, then each label is placed from its own engine's renderer, and destroying one engine releases only its own canvas and context
- canvas-rendering.spec.ts: given createImporter({operations, providers, controllers: {CanvasController, PinnedLabelController, LottieController}, renderers: {Globe, Sketch}, templates}), when the same configuration plays, then the same draws happen
- lint-configuration.spec.ts: given templates ['shader/a.frag'], when CanvasController rendererOptions reference 'template:shader/b.frag', then E001 suggests shader/a.frag
- lint-configuration.spec.ts: given the canvas and pinned-label configuration with customRenderers ['Globe', 'Sketch'] and templates ['shader/globe.frag'], when linted, then there are no diagnostics

Exit criteria: All gates green; no WebGL, canvas or 3D library added to package.json.

#### 3.14 Documentation and published exports

README:
- 'Canvas rendering':
  - the IRenderer contract:
    - setup is awaited by attach, so init actions wait, with no timeout;
    - render is synchronous with a reused frame;
    - dispose runs once per setup;
    - class methods, not arrow fields;
    - constructed with the eventbus;
  - contextType (default 'webgl2'), including 'none' for libraries that create their own context (three.js gets ctx.canvas and handles its own restore); contextAttributes and continuous;
  - registration under renderers with both importers (override does not apply);
  - the CanvasController properties in positional order;
  - the layout: an absolute canvas fills the host's padding box, the host is made relative when static, and the host needs its size from CSS;
  - the redraw rule, the target, parameters and projection;
  - resize, DPR, off-screen and context loss behaviour per context type;
  - the render error policy;
  - attaching in init actions: browsers keep about 16 live WebGL contexts, and shader compilation stays outside ticks;
  - a canvas 2D example.
- 'Labels pinned to 3D points': PinnedLabelController, point and named anchors (how a renderer resolves names, the false result, and how labels follow motion), the placement rule, centring, CSS margins for offsets, visibility, translation and sanitising, and the cost per label.
- 'Shaders as templates': template: names in rendererOptions, registered under templates. Templates are not sanitised and must only reach the renderer, never HTML.
- 'Preloading assets' recipe (F5): a host operation in initActions awaits its loader and reports progress with broadcastEvent, or the renderer awaits its loads in setup (attach waits). Release CPU copies after upload.
- 'Extending Eligius' and 'Smaller bundles' gain renderers and configurationKeys for host controllers.
- A manual browser checklist:
  - context loss through WEBGL_lose_context;
  - a DPR change;
  - no Layout entries in rAF with 50 labels;
  - live contexts back to baseline after 100 attach and detach cycles.
CLAUDE.md:
- the controllers list (CanvasController, PinnedLabelController);
- configurationKeys and key erasure in the Controllers section and the 'Adding a controller' steps;
- the custom-resources paragraph: renderers in both importers, getRendererNames, no override;
- the requestFrame-while-playing rule;
- the re-aligned date.
CHANGELOG Unreleased:
- Added: CanvasController and PinnedLabelController with their data types.
- Breaking: a host controller named CanvasController or PinnedLabelController is now rejected without override.
Extend src/test/published/frame-exports.spec.ts. Run npm run docs, so TypeDoc and generate-readmes pick up the new controllers.

Files: README.md, CLAUDE.md, CHANGELOG.md, src/test/published/frame-exports.spec.ts

Tests (write first):
- frame-exports.spec.ts: given the built package, when importing eligius and eligius/runtime, then CanvasController and PinnedLabelController are the same classes in both, and both have configurationKeys
- frame-exports.spec.ts: given the built package, then easings and interpolateValue are present in both entries
- frame-exports.spec.ts: given createImporter from eligius/runtime with renderers {Globe}, then getRendererNames() is ['Globe'] and import('Globe') returns the class

Exit criteria: npm run build, npm run test:published, npm run check:types and npm run docs green; all gates green.

#### 3.15 Release 4.4.0 and the Eligian hand-off

Set version 4.4.0 in package.json and package-lock.json.
Finalise the CHANGELOG 4.4.0 section from phases 1 to 3:
- Breaking:
  - IEligiusEngine.onFrame and requestFrame;
  - IEngineServices.onFrame, requestFrame and getParameterRegistry;
  - ITimelineAction.runId;
  - the LottieController.attach services argument;
  - the pause latch, and 'time' before 'pause';
  - video reports its duration before 'end';
  - TRegisteredResourceKind 'renderer';
  - the new built-in names CanvasController and PinnedLabelController.
- Changed:
  - built-in controllers erase their configuration keys after attach (3.2);
  - requestFrame while playing;
  - ParameterRegistry.set requests a frame.
- Added:
  - the frame clock, getActionProgress, isFramePositionSource;
  - easings, setParameter, animateParameter, LottieController target;
  - the BaseController export;
  - the renderers kind and getRendererNames;
  - the renderer types, CanvasController and PinnedLabelController;
  - TControllerClass.configurationKeys;
  - customRenderers and E320.
- Fixed: the empty parameter list message.
Write specs/008-webgl-support/eligian-handoff.md in the format of specs/handoff/2026-11-01-operation-error-path.md, with every item of the 'Eligian hand-off' list in the Phase 3 API section:
- the positional orders;
- the HostRenderer grammar;
- the validators, including the anchor union (array literal of numbers or string literal);
- lintCompiledConfig passing customRenderers and the shader templates;
- the CLI renderers map;
- shader delivery as a templates map (decision 17a: shader asset type, bundler, smoke runner, lint templates option, 'template:' names);
- the key-erasure behaviour change;
- LANGUAGE_SPEC.md;
- the test doubles.
Update specs/008-webgl-support/roadmap.md so it describes the built-in controllers, the renderers kind and E320:
- Summary item 3;
- decisions D18, D20 and D21;
- the Non-goals;
- mark re-plan decisions 16 to 22 as resolved.

Files: package.json, package-lock.json, CHANGELOG.md, specs/008-webgl-support/eligian-handoff.md, specs/008-webgl-support/roadmap.md

Tests (write first):
- No new specs; npm run build, npm run test:published, npm run check:types and npm run docs green on version 4.4.0

Exit criteria: The hand-off lists every new or changed operation and controller with its positional parameter order, every Eligian file to change and the shader templates route; CHANGELOG 4.4.0 is complete; all gates green.


## Risks and mitigations

| Risk | Mitigation |
|---|---|
| The pause latch moves engine.position off the 0.1 s grid, and pause now runs start operations of actions in (lastTick, latch]. Wall-clock operations such as animate or animateWithClass then start during the pause. | CHANGELOG entries; transport specs in 1.7; owner decision 1. |
| `IEligiusEngine`, `IEngineServices` and `ITimelineAction` gain required members, which breaks custom engines and hand-written doubles, including Eligian's. | Allowed as a minor version (sole consumer). Every fixture is updated in the same increment, and the hand-off lists Eligian's doubles. |
| Frames and dispatch are separate rAF callbacks with no defined order, and start operations are not awaited, so a target may not exist on the first frame of its action. | Progress is pure. The registry skips missing targets. Hosts must tolerate missing objects (documented). |
| A binding starts when its start operation runs: up to one tick (RAF) or one timeupdate (video) of a ramp is skipped. An action shorter than that interval jumps straight to its final value. | The value is always right for the current position. Documented. A declarative per-action field is a possible follow-up (open decision 13). |
| The timebases differ: document.timeline.currentTime (anchor), rAF timestamps (frames) and performance.now (latch) are all on the performance timeOrigin but can differ by up to one frame. | The lower clamp at lastReported, the upper clamp at duration, and latch rounding. |
| Scroll and keyboard timelines get a frame every rAF while 'playing', even when nothing moves. | `onlyOnChange`, `positionDelta`, and the registry skipping unchanged frames. |
| Subscribers share the 16 ms budget, and a slow renderer drops frames. | Documented. A throwing handler is removed. Manual profiling once per phase. |
| Metadata generation can fail on union property types (boolean, arrays) or reorder Lottie properties. | 2.5, 2.6 and 2.7 run the generator on the interface before implementing. |
| `isClass` in registration-shape.ts rejects ES5-transpiled host classes. | Documented in the README (target ES2015 or later). |
| jsdom has no canvas, WebGL, observers or real rAF, so real-browser behaviour (context restore ordering) is checked only by hand. | Injectable seams, fixtures, and the manual checklist. |
| Hidden-tab return: one large catch-up tick (maxCatchUp is Infinity by default). | Flagged as a 'gap' frame. README recommends a finite maxCatchUp for frame-driven presentations. |
| Duplicate timeline action names: progress(name) picks by position. | Documented. One-time warning for names on no timeline. |

## Open decisions for the owner

Resolved by the owner on 2026-12-19. Decisions 9 and 10 overrule the proposal; phase 3 was re-planned on 2026-12-19 (replan-phase-3.md, decisions 16 to 22 below) and implemented as increments 3.1 to 3.15. Phases 1 and 2 are not affected.

1. Pause policy: **exact position** (proposed). RAF and video latch the exact position and the engine dispatches up to it at pause.
2. Natural end: **hold at duration** (proposed). The 'complete' frame holds at the duration while engine.position is 0.
3. A throwing frame handler is removed and logged once (proposed default, accepted).
4. maxFrameDelta defaults to 0.1 s; a larger wall gap is a 'gap' discontinuity (proposed default, accepted).
5. Progress of open-ended actions runs to the timeline duration (proposed default, accepted).
6. Scroll and keyboard frames arrive on every rAF with positionDelta 0, with onlyOnChange to opt out (proposed default, accepted).
7. No eventbus frame event; frames go only through engine.onFrame and services.onFrame (proposed default, accepted).
8. VideoPositionSource reports its duration before 'end' (proposed default, accepted).
9. F3: **a built-in CanvasController plus a new 'renderers' registration kind** (owner, overrules the proposed abstract CanvasControllerBase). Needs an Eligian grammar change, to be included in the Eligian hand-off.
10. F6 pinned labels: **built in** as a controller whose operation data type metadata generation can handle (owner, overrules the recipe). F5 asset preloading stays a documented recipe. F7 stays template:, locked by tests. Whether the renderers kind needs lint support is decided in the phase 3 re-plan.
11. F4 names: setParameter and animateParameter with a target field (proposed default, accepted).
12. F4 release write: write the value at the release frame's position (proposed default, accepted).
13. F4 start latency: a binding starts when its start operations run (proposed default, accepted).
14. Release cadence: one 4.4.0 release after phase 3 (proposed default, accepted).
15. Export BaseController publicly (proposed default, accepted).

### Phase 3 re-plan decisions (resolved by the owner on 2026-12-19)

All seven are resolved and implemented in phase 3 (status 2026-12-20).

16. Pinned label anchor: **point or named anchor** (owner, overrules point only). `anchor: number[] | string`; a string names an anchor the renderer resolves, so a label follows a moving object. `project()` returns false for an unknown anchor; the label hides and the name is reported once. **Resolved**, implemented in 3.10 and 3.11.
17. Shader delivery from Eligian: **templates map** (proposed). Eligian emits .frag and .vert files as a templates map and references them as 'template:' names. **Resolved**; F7 locked in 3.13, the Eligian side is in eligian-handoff.md step 6.
18. Render error policy: report the first error of a streak once, retry on the next non-'frame' cause, a resize or a context restore (proposed default, accepted). **Resolved**, implemented in 3.7 and 3.9, slightly wider than written: a render error is reported once until a render succeeds, and a parameter write through the target, a non-'frame' cause, a resize, a context restore or the canvas coming back on screen retries render without a new report.
19. No timeout on renderer.setup, documented (proposed default, accepted). **Resolved**, implemented in 3.6 and documented in the README.
20. Lint: **scoped E320** (owner, overrules no lint code). ILintOptions.customRenderers; E320 fires for a CanvasController renderer not in it, only when the option is given. **Resolved**, implemented in 3.12.
21. Operation-data leakage: **fix all built-in controllers generically** (owner). Each built-in controller declares static configurationKeys; addControllerToElement erases them after a successful attach. **Resolved**, implemented in 3.2 (CanvasController and PinnedLabelController declare their lists in 3.5 and 3.10).
22. Default contextType when a renderer declares none: 'webgl2' (proposed default, accepted). **Resolved**, implemented in 3.6.
