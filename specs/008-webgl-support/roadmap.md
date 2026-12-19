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
3. **Canvas base and resources (F3, F7, recipes for F5 and F6).** Phase 3.
   - An abstract `CanvasControllerBase` handles the canvas, device pixel ratio, resize, off-screen skipping, WebGL context loss and teardown, for `2d`, `webgl`, `webgl2` or `none` contexts.
   - Hosts extend it and register it under `controllers`. No importer change and no Eligian grammar change are needed.
   - Shaders are `template:` resources, locked by tests.
   - Asset preloading and pinned 3D labels are documented host recipes built on the frame clock.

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
| D18 | F3 is an abstract `CanvasControllerBase` in `src/controllers/helper/`, exported from index and runtime and not from the controllers barrel | API critic | No new registration kind (registration-shape.ts:43 accepts inherited methods). The metadata generator scans only `src/controllers/*.ts`. The barrel is the built-in set (eligius-resource-importer.ts:1). |
| D19 | `BaseController` is exported from index and runtime | New finding | It is not exported today (src/index.ts:1-32), so hosts cannot write controllers. |
| D20 | F5 (preloading) and F6 (pinned labels) are recipes; F7 is `template:` | A, all critics | PinnedElementController's tuple type breaks metadata generation (property-type.ts). AssetStore would keep every asset for the engine's whole life. `template:` already works (configuration-resolver.ts:915-923). |
| D21 | No lint codes beyond the existing E120 (easing) and E001 (templates) | API critic | E320 and E340 would match property names in generic controller data and give false positives. |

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
- A `renderers` registration kind or a built-in concrete CanvasController.
- PinnedElementController, AssetStore, `preloadAssets` and asset events. These are recipes in phase 3.
- A dedicated `shaders` key.
- Lint codes for targets, parameters or renderers.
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

### Phase 3 additions (src/controllers/types.ts and src/controllers/helper/canvas-controller-base.ts)

```ts
export type TCanvasContextType = '2d' | 'webgl' | 'webgl2' | 'none';
export type TCanvasContext = CanvasRenderingContext2D | WebGLRenderingContext | WebGL2RenderingContext | null;
export interface ICanvasSize { width: number; height: number; cssWidth: number; cssHeight: number; pixelRatio: number }
export interface ICanvasControllerData extends TOperationData {
  selectedElement: JQuery;
  contextType?: TCanvasContextType;           // default 'webgl2'
  contextAttributes?: Record<string, unknown>;
  maxPixelRatio?: number;                     // default 2
  renderWhenHidden?: boolean;                 // default false
}
export interface ICanvasRenderContext<TContext extends TCanvasContext = TCanvasContext> {
  readonly canvas: HTMLCanvasElement; readonly context: TContext; readonly contextType: TCanvasContextType;
  readonly size: Readonly<ICanvasSize>; readonly services: IEngineServices; readonly eventbus: IEventbus;
  readonly signal: AbortSignal; // aborted at detach
}
export abstract class CanvasControllerBase<T extends ICanvasControllerData = ICanvasControllerData,
    TContext extends TCanvasContext = TCanvasContext> extends BaseController<T> {
  protected abstract setup(ctx: ICanvasRenderContext<TContext>): void | Promise<void>;
  protected abstract render(frame: IFrameInfo): void;
  protected abstract dispose(): void;
  protected resize?(size: Readonly<ICanvasSize>): void;
  protected contextLost?(): void;
  protected contextRestored?(ctx: ICanvasRenderContext<TContext>): void | Promise<void>;
  protected createContext(canvas: HTMLCanvasElement, type: TCanvasContextType, attributes?: object): TCanvasContext; // seam
  protected getWindow(): (Window & typeof globalThis) | null;                                                      // seam
}
```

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

### Phase 3: Canvas base, shader resources, recipes and release (F3, F7, F5 and F6 as recipes)

> **Needs re-plan before implementation.** Decisions 9 and 10 (2026-12-19) replace the abstract CanvasControllerBase with a built-in CanvasController plus a 'renderers' registration kind, and make F6 pinned labels a built-in controller. The increments below are the pre-decision design and must not be implemented as written. Re-plan after phase 2, against the phase 1 and 2 code as built.

Goal: a host extends one abstract class to get a correctly sized, resize-aware, off-screen-aware, context-loss-safe canvas (2d, webgl, webgl2 or its own context) driven by the frame clock and parameters. Shaders live as templates. The release and the Eligian hand-off are documented.

Estimate: 3 days for one developer with an AI assistant.

#### 3.1 CanvasControllerBase core

Add types to src/controllers/types.ts: TCanvasContextType, TCanvasContext, ICanvasSize, ICanvasControllerData and ICanvasRenderContext as in the roadmap API design. Create src/controllers/helper/canvas-controller-base.ts (helper/ is not scanned by ctrls-metadata-generator, which reads only src/controllers/*.ts) with abstract class CanvasControllerBase<T extends ICanvasControllerData, TContext extends TCanvasContext> extends BaseController<T>: abstract setup(ctx), render(frame) and dispose(); optional resize(size), contextLost() and contextRestored(ctx); protected seams createContext(canvas, type, attributes) and getWindow() (selectedElement[0].ownerDocument.defaultView). init copies the data and validates contextType (default 'webgl2'). attach: beginAttach, bump a generation counter, create a canvas with class eligius-canvas (display block, 100% width and height) inside selectedElement[0] using its ownerDocument, create the context (none for 'none'; null throws 'CanvasControllerBase: could not create a <type> context' after removing the canvas), await setup; when the generation changed meanwhile, call dispose and stop; then addFrameListener(services, frame => this.render(frame)) and services.requestFrame(). detach is idempotent: bump the generation, abort the signal, super.detach (removes the frame listener), dispose in try, lose the WebGL context through WEBGL_lose_context only when this controller created it, remove the canvas, then rethrow the first collected error (an AggregateError for more). Export CanvasControllerBase from src/index.ts and src/runtime.ts directly, not from the controllers barrel. Add src/test/fixtures/canvas-factory.ts.

Files: src/controllers/types.ts, src/controllers/helper/canvas-controller-base.ts, src/index.ts, src/runtime.ts, src/test/fixtures/canvas-factory.ts, src/test/unit/controllers/CanvasControllerBase.spec.ts

Tests (write first):
- CanvasControllerBase.spec.ts: given contextType 'webgl2', when attached, then a canvas is appended to the element, getContext('webgl2', attributes) is called and setup receives canvas and context
- given contextType '2d', then setup receives a 2D context
- given contextType 'none', then getContext is never called and setup receives context null
- given getContext returns null, when attached, then attach rejects naming the context type and the canvas is removed
- given a pending setup, when a frame is emitted, then render is not called; when setup resolves, then requestFrame is called
- given a pending setup, when detach runs, then dispose is called after setup settles and no frame listener exists
- given an attached controller, when detach runs twice, then dispose, loseContext and canvas removal happen once each
- given dispose throws, when detached, then the canvas and the frame listener are still removed and the error is rethrown
- given contextType 'none', when detached, then loseContext is not called

Exit criteria: npm run ctrls-metadata output unchanged; CanvasControllerBase is not a built-in controller name; all gates green.

#### 3.2 Resize and device pixel ratio

Measure selectedElement[0].clientWidth and clientHeight; pixelRatio = min(window.devicePixelRatio || 1, maxPixelRatio (default 2)); canvas.width and canvas.height = round(css size * pixelRatio); call resize?(size) and services.requestFrame() so a paused presentation redraws (setting canvas.width clears the canvas). Triggers: a ResizeObserver on the host element from getWindow() when it exists; otherwise the 'timeline-resize' eventbus event through addListener; and a matchMedia('(resolution: <n>dppx)') change listener, re-registered after each change, for DPR changes. Layout is read only in these triggers, never per frame. Everything is released in detach. Add src/test/fixtures/observer-factory.ts (stubResizeObserver, stubIntersectionObserver and stubMatchMedia via vi.stubGlobal, returning trigger helpers and instances).

Files: src/controllers/helper/canvas-controller-base.ts, src/test/fixtures/observer-factory.ts, src/test/unit/controllers/CanvasControllerBase.spec.ts

Tests (write first):
- given clientWidth 400, clientHeight 300, devicePixelRatio 3 and maxPixelRatio 2, when attached, then the canvas is 800 by 600 and setup receives that size
- given a ResizeObserver, when it reports a change, then resize is called and requestFrame is called
- given no ResizeObserver, when timeline-resize is broadcast, then the canvas is measured again
- given a matchMedia change, then the size is recomputed and a new listener is registered
- given frames arriving, then clientWidth is not read during frames
- given detach, then the ResizeObserver is disconnected and the matchMedia listener removed

Exit criteria: No layout read in the per-frame path; all gates green.

#### 3.3 Off-screen skip and WebGL context loss

An IntersectionObserver on the canvas (when available and renderWhenHidden is false) records visibility; while the canvas is not intersecting, render is skipped; becoming visible calls services.requestFrame(). Listen for 'webglcontextlost' (preventDefault, mark lost, call contextLost?()) and 'webglcontextrestored' (await contextRestored?(ctx), clear the lost mark, call requestFrame()); render is skipped while lost. For 2d and 'none' the listeners are harmless. Listeners and observers are released in detach.

Files: src/controllers/helper/canvas-controller-base.ts, src/test/unit/controllers/CanvasControllerBase.spec.ts

Tests (write first):
- given an IntersectionObserver reporting not intersecting, when frames arrive, then render is not called
- given an off-screen canvas, when it becomes visible, then requestFrame is called and the next frame renders
- given renderWhenHidden true, then no IntersectionObserver is created
- given a webgl2 canvas, when webglcontextlost fires, then preventDefault and contextLost are called and later frames do not render
- given a lost context, when webglcontextrestored fires, then contextRestored is awaited, requestFrame is called and frames render again
- given detach, then the context listeners are removed and the IntersectionObserver is disconnected

Exit criteria: All gates green.

#### 3.4 Canvas, parameters and shader templates end to end

Add src/test/integration/canvas-rendering.spec.ts with two host subclasses defined in the spec: a WebGL2 scene (records draw calls on the fake context, registers itself as parameter target 'globe' with addParameterTarget, reads its fragment shader string from its operation data) and a 2D sketch. The configuration attaches them through selectElement, getControllerInstance and addControllerToElement in init actions; the fragment shader is 'template:shader/reveal.frag' in the addControllerToElement data, registered through EligiusResourceImporter({controllers, templates}) (the resolver replaces template: placeholders anywhere in the configuration, configuration-resolver.ts:915-923). Add to src/test/unit/lint/lint-configuration.spec.ts: with templates ['shader/a.frag'], a reference to 'template:shader/b.frag' reports E001 with a did-you-mean hint. F7 is locked by these tests and needs no code change.

Files: src/test/integration/canvas-rendering.spec.ts, src/test/unit/lint/lint-configuration.spec.ts

Tests (write first):
- canvas-rendering.spec.ts: given the WebGL scene attached in an init action, when the engine plays and ten frames are flushed, then ten draws happen with non-decreasing positions
- given animateParameter on target 'globe' in an action [2,6), when frames at 3 and 4 are flushed, then the scene receives each value before its render in the same frame
- given a playing scene, when pause() is called, then exactly one more draw happens at engine.position and none after further flushes
- given the fragment shader registered as template 'shader/reveal.frag', when the scene is attached, then setup sees that source
- given the 2D sketch, when the engine plays, then its fake 2D context records one draw per frame
- given destroy(), then dispose, loseContext and canvas removal run for both controllers
- lint-configuration.spec.ts: given templates ['shader/a.frag'], when a configuration references 'template:shader/b.frag', then E001 suggests shader/a.frag

Exit criteria: All gates green; no WebGL or canvas library dependency added.

#### 3.5 Recipes and documentation

README sections:
- 'Canvas rendering with CanvasControllerBase': host subclass, registration under controllers, the Eligian extensions 'controller' declaration, and attaching in init actions because each attach creates a context and compiles shaders and browsers cap live contexts at about 16.
- 'Shaders': templates under shader/ names, template: placeholders, templates are not sanitised and must only reach the renderer, never HTML.
- 'Preloading assets' recipe: a host custom operation in initActions that awaits its loader and reports progress with broadcastEvent; init() waits for init actions.
- 'Labels pinned to 3D points' recipe: a host controller on the label element with addFrameListener in the overlay phase, writing only transform and visibility, composed with LabelController on the same element, reading layout only on resize.
- Short 'Audio visualisation' and 'SVG morphing' examples.

Extend src/test/published/frame-exports.spec.ts with CanvasControllerBase, easings and interpolateValue. CLAUDE.md: controllers section (CanvasControllerBase in controllers/helper), project structure, re-aligned date.

Files: README.md, CLAUDE.md, src/test/published/frame-exports.spec.ts

Tests (write first):
- frame-exports.spec.ts: given the built package, when importing eligius and eligius/runtime, then CanvasControllerBase, easings and interpolateValue are present in both

Exit criteria: npm run build, npm run test:published, npm run check:types and npm run docs green; all gates green.

#### 3.6 Release 4.4.0 and Eligian hand-off

Set version 4.4.0 in package.json and package-lock.json.

Finalise CHANGELOG 4.4.0:
- Breaking:
  - IEligiusEngine.onFrame and requestFrame
  - IEngineServices.onFrame, requestFrame and getParameterRegistry
  - ITimelineAction.runId
  - pause latches the exact position and emits 'time' before 'pause'
  - video reports its duration before 'end'
- Added:
  - frame clock
  - getActionProgress
  - isFramePositionSource
  - easings
  - setParameter and animateParameter
  - LottieController target
  - BaseController export with addFrameListener and addParameterTarget
  - CanvasControllerBase

Write specs/008-webgl-support/eligian-handoff.md (format of specs/handoff/2026-11-01-operation-error-path.md). It covers:
- regenerate the operation registry and give the positional orders: setParameter (target, parameter, value) and animateParameter (target, parameter, from, to, easing)
- regenerate controller metadata (LottieController target last)
- bump the eligius dependency
- easing completion from the metadata literal list
- update hand-written IEligiusEngine or IEngineServices doubles in Eligian tests
- host canvas controllers through the existing extensions 'controller' declaration
- an optional validation that animateParameter appears only in timeline start blocks

Files: package.json, package-lock.json, CHANGELOG.md, specs/008-webgl-support/eligian-handoff.md

Tests (write first):
- No new specs; npm run build, npm run test:published, npm run check:types and npm run docs green

Exit criteria: The hand-off document lists every new metadata entry with its parameter order; all gates green.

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

Resolved by the owner on 2026-12-19. Decisions 9 and 10 overrule the proposal; phase 3 must be re-planned before it is implemented (see the note at the top of Phase 3). Phases 1 and 2 are not affected.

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
