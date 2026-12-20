# 008 candidate plans

Two plans with opposite angles: A (core only) and B (complete). The roadmap is a hybrid built on A; see roadmap.md.

## Plan A: Frame clock and action progress, core only (angle A)

**Angle**

A: CORE ONLY. Ship F1 (frame clock) and F2 (action progress) as general frame-by-frame infrastructure that does not mention WebGL. The only WebGL-facing addition is one protected helper on BaseController plus a tested host recipe; there is no new configuration syntax, no new registration kind, no new eventbus event, no new operation and no new built-in controller. Pause, seek, switch and stop must give exact results: the paused frame equals engine.position, and progress is a pure function of position. Verified against the code: G1 holds (raf-position-source.ts:30 DEFAULT_TICK_INTERVAL=100; _onTick rounds to the grid at :189-230; the engine emits 'time' only on change at eligius-engine.ts:1602-1609; engine-eventbus-adapter.ts:72-74 forwards it unthrottled as timeline-time). G2 holds (timeline-action.ts has only active/duration/start/end; coversPosition and actionEnd at eligius-engine.ts:274-286 are private helpers). animationInterval keeps its start time private (animation-interval.ts:39-40) and is not exported from index.ts, so it can be changed freely. One dossier detail is off: the _switchTimeline swap is at eligius-engine.ts:846, and timelineChange is emitted at :868. The flow it describes is correct.

**Pitch**

Eligius already decides when things happen, but it cannot say where a running animation is between two 100 ms ticks. As a result, every canvas, shader, SVG morph, audio visualiser or Lottie scrub either renders at 10 fps or runs its own clock, which drifts on pause, seek and switchTimeline. This design adds exactly two things to the engine. The first is a frame clock: `engine.onFrame(handler)`, also available to controllers as `services.onFrame(handler)`. It calls its subscribers once per display frame with an interpolated position. The position freezes exactly on pause, jumps on seek, switch and stop, and is labelled with the cause of every discontinuity. The second is action progress: `frame.progress('ActionName')` gives a 0..1 value computed purely from the frame position and the action's configured range, so scrubbing and backward seeks render correctly with no extra code. Action dispatch keeps its tick granularity, and timeline-time is unchanged. The host keeps its renderer (three.js, PixiJS, raw GL, 2D canvas) in an ordinary host controller, registered through the existing `controllers` map, which subscribes through a new protected `BaseController.addFrameListener`. Scene-parameter operations, a canvas base class, asset preloading, 3D-pinned labels and shader resources are deliberately left out. With the frame clock and progress in place, each of them is a few lines of host code or works today (`template:` shaders), and adding them to the engine now would freeze configuration syntax, lint codes and Eligian DSL forms before real presentations have shown which shapes are worth standardising.

### Goals

- A per-engine frame clock that calls subscribers once per animation frame while the active timeline plays, with a position interpolated between source ticks (RAF), read from the media element (video), or passed through (scroll, keyboard, custom sources).
- Exact pause: on pause the RAF and video sources store their continuous position as their own position, the engine dispatches up to it and emits 'time', and the paused frame shows exactly engine.position. Resume continues from that point without any visible jump.
- Every discontinuity (start/resume, pause, seek, switch, stop, loop, natural end, new subscriber) is delivered as one frame with a `cause`, so integrators can reset their accumulated state. Paused and stopped engines still deliver one frame after a seek or switch, so a paused scene shows the right image.
- Action progress that depends only on position: `frame.progress(name)` is clamp((position - start) / (end - start), 0, 1). It is defined for zero-length and open-ended ranges and reaches exactly 1 at the end, even though ranges are half-open and the action has already ended there.
- General, not WebGL-specific: no API name, type or doc mentions WebGL. The same API drives canvas 2D, SVG morphing, audio visualisation (every frame while playing, even when position does not change) and Lottie scrubbing (goToAndStop(progress * frames)).
- Zero cost when unused: no animation-frame callback is requested while nothing subscribes, nothing is broadcast on the eventbus, and one frame object is reused per engine, so frames allocate nothing.
- Controllers get the clock through what they already receive (`services` in attach), and it is released automatically on detach and on engine destroy.
- No new configuration syntax, schema, metadata, lint code or Eligian change. Every increment keeps typecheck, lint and tests green under jsdom with injected schedulers.

### Non goals

- F3 built-in CanvasController: a host renderer can already be a host controller registered under `controllers` (registration-shape.ts accepts any class with init/attach/detach) and created by getControllerInstance -> services.createInstance. Phase 3 ships a tested recipe (canvas creation, devicePixelRatio, ResizeObserver, context loss, 2D and WebGL variants) as a fixture and in the README. It becomes a built-in only once two real renderers show which seams (context options, off-screen policy, loss and restore) are stable. A built-in also brings controller metadata and DSL positional order that would be breaking to change later.
- F4 setSceneParam / animateSceneParam operations: operations cannot see their owning action (IOperationScope has no action field; `owner` is the forEach operation, action.ts:180-199). Supporting them needs a binding registry with cleanup on implicit ends, new lint codes and scene metadata in ILintOptions, and a paired start/end DSL form in Eligian. With F1 and F2 a host writes `gl.uniform1f(u, frame.progress('Zoom'))`. Standardise only after repeated host patterns emerge.
- F5 asset preloading: init actions are already awaited in sequence during engine.init(). A host registers a custom operation (`operations` in EligiusResourceImporter) that awaits its renderer's loader and reports progress with the existing broadcastEvent operation. Texture upload is renderer work, which Eligius cannot do without a GL library.
- F6 DOM labels pinned to 3D points: the projection belongs to the renderer. A host controller on the label element subscribes with addFrameListener and writes `style.transform`. It composes with LabelController on the same element, which supports several controllers, so translation and sanitising stay where they are.
- F7 shader resources: GLSL registered under `templates` and referenced as 'template:name' already works anywhere in a configuration (configuration-resolver.ts:915), and the linter already checks the names when ILintOptions.templates is given. Documented in the recipe; no code.
- An eventbus frame event: Eventbus.broadcast snapshots interceptors, listeners and handlers on every call, and ActionRegistryEventbusListener would run any event action bound to it, 60 times a second. Controllers use services.onFrame instead.
- Changing timeline-time cadence, RafPositionSource's default tickInterval or action dispatch granularity.
- Pausing on hidden tabs or off-screen canvases, and prefers-reduced-motion: the browser already stops rAF while a tab is hidden, the clock clamps deltaTime, and off-screen policy belongs to the host controller.
- Progress inside operations (no IOperationScope change) and progress for event or init actions, which have no range.
- A Lottie scrub mode on LottieController (a new controller property): F1 and F2 make it a host one-liner; see the open decisions.

**Api design**

### New public types (src/types.ts, re-exported by `export * from './types.ts'` in src/index.ts and src/runtime.ts)

```ts
/** Why a frame was delivered. Every value except 'frame' is a discontinuity: reset accumulated state. */
export type TFrameCause =
  | 'frame'      // regular frame while the timeline plays
  | 'start'      // first frame after an activation: start(), resume, or switchTimeline's activation
  | 'pause'      // the one frame after pause(); position === engine.position
  | 'seek'       // the one frame after a completed seek (playing or paused)
  | 'switch'     // the one frame after timelineChange (timelineUri is the new one)
  | 'stop'       // the one frame after stop(); position 0
  | 'loop'       // the frame after a loop wrap (position went back to ~0)
  | 'complete'   // the last frame after a non-looping timeline ended; position === duration
  | 'subscribe'; // the one frame a new subscriber gets while nothing plays

/** Reused object: valid only during the handler call; copy what you keep. */
export interface IFrameInfo {
  /** Animation-frame timestamp, ms, performance.now() timebase */
  readonly time: number;
  /** Timeline position in seconds, continuous between source ticks */
  readonly position: number;
  /** Wall-clock seconds since the previous frame of this run; 0 on a run's first frame; at most 0.1 */
  readonly deltaTime: number;
  /** Duration of the active timeline in seconds */
  readonly duration: number;
  /** True while the active position source is 'active' */
  readonly playing: boolean;
  readonly cause: TFrameCause;
  readonly timelineUri: string;
  /**
   * Progress 0..1 of the timeline action with this name on the current timeline at `position`
   * (see getActionProgress); undefined when the timeline has no such action.
   */
  progress(actionName: string): number | undefined;
}

export type TFrameHandler = (frame: IFrameInfo) => void;

/** Seam for tests and other windows; EngineFactory builds one from its window. */
export interface IFrameScheduler {
  requestFrame(callback: (time: number) => void): number;
  cancelFrame(handle: number): void;
}
```

### Changed public types (src/types.ts)

```ts
export interface IEligiusEngineOptions {
  maxCatchUp?: number;
  /** Defaults to globalThis.requestAnimationFrame / cancelAnimationFrame */
  frameScheduler?: IFrameScheduler; // NEW, optional
}

export interface IEligiusEngine {
  // ...existing members
  /**
   * Calls `handler` once per animation frame while the timeline plays, plus one frame per
   * discontinuity (see TFrameCause). Handlers must be synchronous and must not keep the frame
   * object. A throwing handler is logged once and keeps being called. Returns an idempotent
   * remover. After destroy() it returns a no-op remover and never calls the handler.
   */
  onFrame(handler: TFrameHandler): () => void; // NEW, required (breaking for custom engine classes; CHANGELOG)
}
```

### IEngineServices (src/engine-services.ts, exported as `export type {IEngineServices}`)

```ts
export interface IEngineServices {
  // ...existing members
  /** engine.onFrame of this engine. @throws after the engine is destroyed, or when the engine class has no onFrame */
  onFrame(handler: TFrameHandler): () => void; // NEW
}
```
- `EngineServices.setEngine(engine: Pick<IEligiusEngine, 'engineRoot'> & Partial<Pick<IEligiusEngine, 'onFrame'>>)` widens the type without breaking existing callers.
- `createUnavailableServices(context)` gains a throwing `onFrame`.
- `src/test/fixtures/engine-services-factory.ts` gets an `onFrame` vi.fn that records handlers, plus `emitFrame(frame)` on the returned mock.

### Position source capability (src/timelineproviders/types.ts, exported via `export * from '@timelineproviders/types.ts'`)

```ts
/** A source that knows its position between the updates it reports. */
export interface IFramePositionSource {
  /**
   * @param frameTime - animation-frame timestamp (performance.now timebase)
   * @returns position in seconds at that time; getPosition() when not active
   */
  getFramePosition(frameTime: number): number;
}
export function isFramePositionSource(
  source: IPositionSource
): source is IPositionSource & IFramePositionSource; // same pattern as isSeekable
```
- `RafPositionSource implements ISeekable, IFramePositionSource`: it returns `clamp(sessionStartPosition + (t - sessionStartTime - sessionElapsedOffset)/1000, getPosition(), min(duration, getPosition() + tickInterval/1000))`. On `suspend()` it stores that value, rounded to whole ms, as its position without emitting it (stopTicking checks `state === 'suspended'`, so deactivate still resets to 0).
- `VideoPositionSource implements IFramePositionSource`: returns `video.currentTime` while active and finite, otherwise getPosition(). On suspend it stores `video.currentTime` as its position without emitting it.
- Scroll, keyboard and custom sources are unchanged; the clock uses `getPosition()` for them.
- Internal: `animationInterval(...)` now returns the `start` timestamp it uses (void -> number). It is not part of the public API.

### Action progress (new src/action/action-progress.ts, exported from src/action/index.ts, so from index.ts and runtime.ts)

```ts
/**
 * Progress 0..1 of a range at a position, from the position alone.
 * - before start: 0; at or after end: 1 (half-open ranges still end at 1)
 * - zero-length range: 0 before start, 1 from start
 * - open end (end < 0): ends at timelineDuration; 0 when that is not finite
 * - NaN position: 0
 */
export function getActionProgress(
  range: IStrictDuration,
  position: number,
  timelineDuration: number
): number;
```
`frame.progress(name)` builds, once per timeline URI and only when first used, a `Map<name, ITimelineAction[]>` sorted by start. Timeline action names are not unique (only actions/eventActions are checked, configuration-resolver.ts:504). When several actions share a name, it uses the one with the greatest start <= position, or the first one if none has started.

### Controller helper (src/controllers/base-controller.ts; the metadata generator already skips this file)

```ts
/** Subscribes to frames; removed by detach() like eventbus listeners. */
protected addFrameListener(services: IEngineServices, handler: TFrameHandler): void;
```

### Internal (not exported)
- `src/util/frame-clock.ts`: `class FrameClock { constructor(host: IFrameClockHost, scheduler: IFrameScheduler); subscribe(h): () => void; setRunning(running: boolean): void; request(cause: TFrameCause): void; destroy(): void }`. It has no DOM or jQuery imports. `IFrameClockHost = { readPosition(time): number | undefined /* undefined = hold this frame */; isPlaying(): boolean; duration(): number; timelineUri(): string; progress(name, position): number | undefined }`.
- EligiusEngine owns one FrameClock, created lazily on the first onFrame. It calls `setRunning(true)` + `request('start')` from the source's onActivated (only for the active source), `request('pause')` + `setRunning(false)` from pause(), `request('stop')` + `setRunning(false)` from stop(), `setRunning(false)` at `_switchTimeline`'s previousSource.deactivate(), `request('switch')` at timelineChange, `request('seek')` at seekComplete, `request('loop')` on a 'start' boundary and `request('complete')` on an 'end' boundary, and `destroy()` as the first step of `_destroy`.
- pause() calls `_onTimeHandler(source.getPosition())` after `suspend()`, so actions up to the stored pause position are dispatched and 'time' is emitted before 'pause'.
- EngineFactory passes `engineOptions.frameScheduler ?? schedulerFor(windowRef)` to every engine, so a frame in an iframe uses that iframe's window.

No changes to: src/metadata.ts, src/configuration-api.ts, src/lint.ts, configuration types, the JSON schema, operation/controller/event metadata, the eventbus, or the importers.

**Semantics**

The frame clock reports `IFrameInfo` (position, deltaTime, playing, cause). Progress means `frame.progress(name)` = getActionProgress(action range, frame.position, timeline duration). Frames are delivered on animation frames, never synchronously from a transport call. When several causes are requested before one frame, the last one wins. Hosts detect a timeline change by comparing `timelineUri`.

### Transport transitions

| Transition | Frame clock reports | Action progress reports |
|---|---|---|
| **play** (`start()`, resume, autoplay success) | After the active source's `onActivated`: one frame with `cause:'start'`, `playing:true`, `deltaTime:0`, position = the source's frame position (on resume, exactly the stored pause position). Then one `cause:'frame'` per rAF, with deltaTime = wall seconds since the previous frame, capped at 0.1 s. A rejected activation (blocked autoplay) delivers nothing. | Continuous and smooth. An action that has just been crossed may show progress > 0 before its start operations have finished; progress never waits for operations. |
| **pause** | The source stores its continuous position (RAF, video). The engine dispatches `(lastPosition, storedPosition]` and emits 'time' and then 'pause'. On the next rAF: exactly one frame with `cause:'pause'`, `playing:false`, position === `engine.position`. Then idle (no rAF requested). | Frozen at the paused position, identical to what resume continues from. |
| **seek forward** | While the source seeks (`_seekDepth > 0`, video waits for 'seeked'), frames are held: the loop keeps running and handlers are not called. After `seekComplete`: one frame with `cause:'seek'`, `deltaTime:0`, at the target; if playing, continuous frames follow from the re-anchored source (RAF restarts its session at the target). A superseded seek delivers no 'seek' frame of its own; the seek, stop or switch that replaced it delivers its own frame. While paused, exactly one 'seek' frame with `playing:false`. | Jumps to the value at the target. Actions entirely skipped report 1; actions not yet reached report 0. |
| **seek backward** | Same as seek forward; position decreases in a frame with `cause:'seek'`. | Actions after the target report 0 and the covering action reports its partial value, whether or not their end operations have finished. |
| **switchTimeline** | `previousSource.deactivate()` stops continuous frames; there is no frame for the old timeline at 0. After `timelineChange`: one frame with `cause:'switch'`, the new `timelineUri`, at the switch target, `playing:false`. After the new source activates: 'start' and then 'frame'. If the new source activates within the same rAF, the coalesced frame reports `'start'` with the new URI. If pause() cancels the activation, only the 'switch' frame is delivered. A source shared by both timelines (video) works the same, because the clock binds to whichever source is active, not to a source identity. | Names are resolved against the new timeline; names that exist only on the old timeline return `undefined`. |
| **stop** | One frame with `cause:'stop'`, position 0, `playing:false`; then idle. | 0 for actions starting after 0. |
| **natural end** (no loop) | The 'end' boundary requests 'complete'. The source deactivates (engine.position becomes 0). The next frame sees the source inactive and delivers `cause:'complete'`, `playing:false`, position = duration (the last thing shown is kept; engine.position stays 0). Then idle. | 1 for every action ending at or before the duration. |
| **loop wrap** | RAF reports duration then 0 in the same tick, and the 'start' boundary requests 'loop'. The next frame has `cause:'loop'` and a position near 0. Frames computed in the same rAF before the wrap tick are capped at duration and never go past it. | Resets with position, so actions read 0 again until they are reached. |
| **destroy** | The first step of `_destroy` cancels the pending rAF and drops all subscribers. No frame is delivered after destroy() is called. onFrame afterwards returns a no-op remover, and services.onFrame throws once services are disposed. | n/a |
| new subscriber while not playing | One frame with `cause:'subscribe'` at the current resting position. | Current values. |

### Position sources

| Source | Frame position while playing | Paused / stored position | Progress quality |
|---|---|---|---|
| **raf** | `clamp(sessionStartPos + (t - sessionStartTime - loopOffset)/1000, lastReported, min(duration, lastReported + tickInterval))`. Uses the same start timestamp as animationInterval, so it cannot drift from the tick grid, never runs more than one tick ahead of dispatch, and never passes the duration. Works with any configured tickInterval. | The same formula at `performance.now()`, rounded to whole ms, stored without emitting. engine.position is then no longer on the tick grid until the next seek or stop; dispatch is range-based, so no action is missed. | Smooth at display rate. |
| **video** | `video.currentTime` (exact; stands still while buffering, so there is no extrapolation overshoot). | `video.currentTime`, stored on pause (removes the up to ~250 ms timeupdate lag). | Smooth and matched to the media. |
| **scroll** | `getPosition()`. Scroll events arrive before rAF in the same frame, so it is current. Frames are delivered every rAF while active, even when the position does not change. | Unchanged. | Exact, steps with the scroll position. |
| **keyboard** | `getPosition()`. It changes only on key steps; frames are delivered every rAF while active. | Unchanged. | Stepwise. Hosts that want tweening interpolate themselves using deltaTime. |
| custom (no IFramePositionSource) | `getPosition()`. | Whatever the source keeps. | At the source's update rate; implementing `getFramePosition` makes it smooth. |

**Configuration example**

No new configuration syntax. A host controller is attached with the existing operations, the shader comes in through the existing `template:` placeholder, and the timeline action exists only so it has a range to report progress for.

```json
{
  "id": "demo",
  "engine": {"systemName": "EligiusEngine"},
  "containerSelector": "#app",
  "language": "en-US",
  "layoutTemplate": "<div id=\"stage\"></div>",
  "timelineProviderSettings": {
    "animation": {"positionSource": {"systemName": "RafPositionSource"}}
  },
  "initActions": [
    {
      "id": "init-scene",
      "name": "SetupScene",
      "startOperations": [
        {"id": "o1", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
        {"id": "o2", "systemName": "getControllerInstance", "operationData": {"systemName": "SceneController"}},
        {"id": "o3", "systemName": "addControllerToElement", "operationData": {
          "progressAction": "Reveal",
          "fragmentShader": "template:shader/reveal.frag"
        }}
      ],
      "endOperations": []
    }
  ],
  "timelines": [
    {
      "id": "t1", "uri": "main", "type": "animation", "duration": 20, "loop": false,
      "selector": "#stage",
      "timelineActions": [
        {"id": "a1", "name": "Reveal", "duration": {"start": 2, "end": 6},
         "startOperations": [], "endOperations": []}
      ]
    }
  ]
}
```

Host code (this is the fixture `src/test/fixtures/example-frame-controllers.ts` that the integration spec runs; the README quotes it):

```ts
import {
  BaseController, EligiusResourceImporter, EngineFactory,
  type IEngineServices, type IEventbus, type IFrameInfo, type TOperationData,
} from 'eligius';
import revealFrag from './reveal.frag?raw';

interface ISceneControllerData extends TOperationData {
  selectedElement: JQuery;
  progressAction: string;
  fragmentShader: string; // GLSL, already resolved from template:
}

export class SceneController extends BaseController<ISceneControllerData> {
  name = 'SceneController';
  private canvas?: HTMLCanvasElement;
  private gl?: WebGL2RenderingContext | null;
  private observer?: ResizeObserver;
  private lost = false;

  init(data: ISceneControllerData) {
    this.operationData = {...data};
  }

  attach(eventbus: IEventbus, services: IEngineServices) {
    this.beginAttach(eventbus);
    const host = this.operationData!.selectedElement[0];
    const view = host.ownerDocument.defaultView!;
    this.canvas = host.ownerDocument.createElement('canvas');
    host.append(this.canvas);
    this.gl = this.canvas.getContext('webgl2'); // or 'webgl' / '2d': same frame code
    this.canvas.addEventListener('webglcontextlost', this.onLost);
    this.canvas.addEventListener('webglcontextrestored', this.onRestored);
    this.observer = new view.ResizeObserver(() => this.resize(view.devicePixelRatio));
    this.observer.observe(host);
    this.buildProgram(this.operationData!.fragmentShader);
    this.addFrameListener(services, this.render); // released by detach()
  }

  private render = (frame: IFrameInfo) => {
    if (this.lost || !this.gl) return;
    const p = frame.progress(this.operationData!.progressAction) ?? 0;
    this.draw(p, frame.position); // uniforms u_progress, u_time; drawArrays
  };

  override detach(eventbus: IEventbus) {
    super.detach(eventbus); // removes eventbus and frame listeners
    this.observer?.disconnect();
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas?.remove();
    this.canvas = this.gl = this.observer = undefined;
  }
  // onLost / onRestored / resize / buildProgram / draw omitted here; full in the fixture
}

const importer = new EligiusResourceImporter({
  controllers: {SceneController},
  templates: {'shader/reveal.frag': revealFrag},
});
const {engine} = new EngineFactory(importer, window).createEngine(config);
await engine.init();

// Host code outside a controller can use the engine directly, e.g. Lottie scrubbing:
engine.onFrame(frame => anim.goToAndStop((frame.progress('Intro') ?? 0) * anim.totalFrames, true));
```

**Testing strategy**

Read specs/TESTING-GUIDE.md first. Nothing relies on real animation frames or on jsdom's rAF.

**Manual frame scheduler fixture (new `src/test/fixtures/frame-scheduler-factory.ts`).** `createManualFrameScheduler()` returns an `IFrameScheduler` together with `pending()` (the number of queued callbacks), `flush(time)` (runs the queued callbacks with that timestamp; callbacks queued while flushing wait for the next flush) and `cancelled` (handles). FrameClock unit specs and engine specs pass it through `IEligiusEngineOptions.frameScheduler` / `IEngineFactoryOptions.engineOptions.frameScheduler`, so no globals are stubbed and frames are fully deterministic. `createFrameRecorder()` is a handler that copies each reused frame object into an array, because handlers must not keep the frame object.

**FrameClock (`src/test/unit/util/frame-clock.spec.ts`).** Pure unit tests against a fake `IFrameClockHost` (plain object with vi.fn members) and the manual scheduler. They cover lazy scheduling, coalescing, holds, final frames, deltaTime capping, handler isolation (console.error spied with vi.spyOn and checked to be called once), mid-frame unsubscription, reuse of the frame object (identity check) and destroy.

**Position sources.**
- `raf-position-source.spec.ts` already mocks `@util/animation-interval.ts`. The new tests make the mock return a start timestamp and spy on `performance.now`.
- Existing tests stay green: with no wall time advancing, the stored pause position equals the last tick, and a mock returning `undefined` falls back to `performance.now()` at session start.
- `animation-interval.spec.ts` (already stubs requestAnimationFrame with vi.stubGlobal and spies on performance.now) gains a return-value test.
- `video-position-source.spec.ts` uses `src/test/fixtures/video-element-factory.ts` and sets `currentTime` on the stubbed element.
- `src/test/unit/timelineproviders/types.spec.ts` covers `isFramePositionSource`.

**Engine (`src/test/unit/eligius-engine-frame.spec.ts`, new).** It copies the `createMockPositionSource` pattern from eligius-engine.spec.ts. The difference is that `onPosition`, `onBoundaryReached` and `onActivated` capture their callbacks so tests can fire activation, boundaries and positions, plus an optional `getFramePosition` mock and a deferred `seek` for video-like seeks. The engine is constructed directly with a resolved configuration built like the existing engine specs, and the manual scheduler is passed in options.

**Services and factory.** `engine-services.spec.ts` (delegation, dispose, missing onFrame), `engine-factory.spec.ts` (the scheduler comes from the window passed to the factory, given as a plain object with vi.fn requestAnimationFrame/cancelAnimationFrame; engineOptions wins over it). The lint node-environment spec stays green because createUnavailableServices only gains a thrower.

**Controllers.** `src/test/unit/controllers/BaseController.spec.ts` uses `createMockServices()`, extended with `onFrame` and `emitFrame`.

**Integration (`src/test/integration/frame-rendering.spec.ts`, new).**
- Runs a real EngineFactory + EligiusResourceImporter + RafPositionSource, using `vi.useFakeTimers()`, `vi.spyOn(performance, 'now')` and `vi.stubGlobal('requestAnimationFrame', ...)` (the same pattern as animation-interval.spec.ts) to drive ticks, and the manual scheduler (engineOptions) to drive frames.
- Canvas: new `src/test/fixtures/canvas-factory.ts` stubs `HTMLCanvasElement.prototype.getContext` with vi.spyOn and returns fake 2D or WebGL contexts (recording calls, `isContextLost`, `getExtension('WEBGL_lose_context')` with loseContext/restoreContext spies), with helpers to dispatch `webglcontextlost`/`webglcontextrestored`.
- `ResizeObserver` is supplied through `vi.stubGlobal` with a capturing fake, because jsdom has none. restoreMocks/unstubGlobals reset everything between tests.

**Performance.** A spec in `src/test/unit/performance/` runs 10,000 frames over a timeline with 1,000 actions and checks that the progress index is built once per timeline (spy on the builder) and that no Map or array is created per frame. It checks counts, not timings.

**Published.** `src/test/published/` (npm run test:published) gets one assertion that `getActionProgress` and `isFramePositionSource` are exported from both `eligius` and `eligius/runtime`, and `npm run check:types` covers the new declarations.

### Phases

#### Frame clock (F1)

**Number:** 1

**Goal**

engine.onFrame and services.onFrame deliver interpolated, display-rate frames with exact pause, seek, switch, stop, loop, end and destroy semantics. Sources that can provide continuous positions do so, and nothing runs while nothing subscribes.

**Estimate:** 3 days for one developer with an AI assistant

##### Increments

###### Frame types and FrameClock helper

**Id:** 1.1

**Description**

Add TFrameCause, IFrameInfo, TFrameHandler and IFrameScheduler to src/types.ts. Implement the internal src/util/frame-clock.ts FrameClock(host: IFrameClockHost, scheduler).
- Subscribers are kept in an array replaced on change (copy-on-write).
- One rAF is requested only while subscribers exist and (running or a request is pending).
- `request(cause)` coalesces, and the last cause wins. `setRunning(bool)`.
- Per frame: call `host.readPosition(t)`. If it returns undefined, skip the handlers but request the next frame. Otherwise fill the single reused frame object and call each handler in try/catch, logging the first error per handler with console.error.
- `deltaTime` is 0 on the first frame of a run, then `min((t - prev)/1000, 0.1)`.
- If running but `host.isPlaying()` is false: deliver the final frame (pending cause, or 'complete'), then set running to false and stop requesting frames.
- The next frame is requested in a `finally`, so a throwing handler cannot stop the loop.
- `destroy()` cancels the pending frame and clears subscribers.
- `subscribe` while idle requests 'subscribe'. The returned remover is idempotent, and removing the last subscriber cancels the pending frame.
- `frame.progress` is a bound method created once that calls `host.progress(name, position)`.
- Add the manual scheduler fixture. Not wired into the engine yet.

###### Files

- src/types.ts
- src/util/frame-clock.ts
- src/test/fixtures/frame-scheduler-factory.ts
- src/test/unit/util/frame-clock.spec.ts

###### Tests

- frame-clock.spec.ts: given no subscribers, when setRunning(true), then no frame is requested
- given one subscriber and a running clock, when three frames are flushed, then the handler receives three frames and frames after the first have cause 'frame'
- given a running clock, when frames are flushed 16 ms apart, then deltaTime is 0 on the first frame and 0.016 afterwards
- given a running clock, when 5000 ms pass between frames, then deltaTime is 0.1
- given an idle clock, when request('seek') and request('pause') happen before one flush, then exactly one frame with cause 'pause' is delivered and nothing more is requested
- given readPosition returns undefined, when a frame is flushed, then no handler runs and another frame is requested
- given a running clock whose host stops playing, when a frame is flushed, then one frame with playing false is delivered and no further frame is requested
- given two handlers where the first throws, when two frames are flushed, then the second handler runs both times and console.error is called once
- given handler A unsubscribes handler B during a frame, then B is not called in that frame
- given the last subscriber is removed, then the pending frame is cancelled
- given destroy(), when a frame callback still fires, then no handler is called
- given an idle clock, when a handler subscribes, then one frame with cause 'subscribe' is delivered
- given two frames, then the handler receives the same frame object both times

**Exit criteria:** frame-clock.spec green; npm run typecheck, npm run lint, npm test -- --run green; FrameClock imports nothing from jquery, lottie-web or the engine.

###### Continuous RAF position

**Id:** 1.2

**Description**

Make animationInterval return its `start` timestamp (void -> number; it is internal, not exported from index.ts). Add IFramePositionSource and isFramePositionSource to src/timelineproviders/types.ts. RafPositionSource stores `_sessionStartTime` in `_startSession` (the return value of animationInterval, or performance.now() when it returns nothing, as the existing spec mock does) and implements `getFramePosition(t)` with the clamp formula: lower bound getPosition(), upper bound min(duration, getPosition() + tickInterval/1000). It returns getPosition() when not active. The loop wrap keeps working through `_sessionElapsedOffset`; a seek re-anchors through `_startSession`.

###### Files

- src/util/animation-interval.ts
- src/timelineproviders/types.ts
- src/timelineproviders/position-sources/raf-position-source.ts
- src/test/unit/util/animation-interval.spec.ts
- src/test/unit/timelineproviders/types.spec.ts
- src/test/unit/timelineproviders/position-sources/raf-position-source.spec.ts

###### Tests

- animation-interval.spec.ts: given document.timeline is unavailable and performance.now is 50000, when animationInterval starts, then it returns 50000
- types.spec.ts: given a RafPositionSource, when isFramePositionSource is called, then it is true; given a plain IPositionSource object, then false
- raf spec: given an active source anchored at t0 with no tick yet, when getFramePosition(t0 + 1234), then it returns 0.1 (at most one tick ahead)
- given ticks up to 1.0 s, when getFramePosition(t0 + 1050), then it returns 1.05
- given duration 60 and the last tick at 59.9, when getFramePosition(t0 + 60500), then it returns 60
- given a looping source that wrapped at 60, when getFramePosition is 50 ms after the wrap grid point, then it returns 0.05
- given an active source, when seek(30) and getFramePosition(newAnchor + 20), then it returns 30.02
- given a suspended source, when getFramePosition(any), then it equals getPosition()
- given animationInterval returns undefined, when the session starts, then getFramePosition uses performance.now() at session start

**Exit criteria:** All existing RAF and animationInterval tests unchanged and green; new tests green; all gates green.

###### Exact pause in RAF and video sources; continuous video position

**Id:** 1.3

**Description**

RafPositionSource.stopTicking: when `this.state === 'suspended'` (suspend sets the state before calling stopTicking; deactivate does not), compute the continuous position at performance.now() with the same clamp, round it to whole ms, and setPosition it (it does not emit, because the source is not active) before aborting. VideoPositionSource: implement getFramePosition (currentTime while active and finite, otherwise getPosition()). In stopTicking, after video.pause(), when suspended, setPosition(video.currentTime). Record in CHANGELOG that the engine position after pause is exact and no longer on the tick grid.

###### Files

- src/timelineproviders/position-sources/raf-position-source.ts
- src/timelineproviders/position-sources/video-position-source.ts
- src/test/unit/timelineproviders/position-sources/raf-position-source.spec.ts
- src/test/unit/timelineproviders/position-sources/video-position-source.spec.ts
- CHANGELOG.md

###### Tests

- raf spec: given an active source whose last tick was 2.0 and performance.now is 40 ms later, when suspend(), then getPosition() is 2.04 and no position callback fires
- given a source stored at 2.04, when activated again and 1000 ms elapse, then the position is 3.04
- given an active source, when deactivate(), then getPosition() is 0 and nothing is stored
- given no wall time passes between the last tick and suspend, when suspend(), then the position equals the last tick (existing behaviour)
- video spec: given a playing video with currentTime 5.37 and last timeupdate at 5.2, when suspend(), then getPosition() is 5.37 and no position callback fires
- given an active video source, when getFramePosition(t), then it returns video.currentTime
- given a suspended or inactive video source, when getFramePosition(t), then it returns getPosition()
- given currentTime is NaN, when getFramePosition(t), then it returns getPosition()

**Exit criteria:** Source specs green, including the existing suspend/resume tests; eligius-engine and integration specs still green; all gates green.

###### Engine onFrame: play, pause, stop, destroy

**Id:** 1.4

**Description**

Add `onFrame(handler)` to IEligiusEngine and `frameScheduler?: IFrameScheduler` to IEligiusEngineOptions.
- EligiusEngine creates its FrameClock lazily on the first onFrame, with a host built over the engine. readPosition returns undefined while `_seekDepth > 0` or there is no active source; otherwise it uses `isFramePositionSource(source) ? source.getFramePosition(t) : source.getPosition()`. isPlaying is `source.state === 'active'`; progress returns undefined for now.
- In `_wireSource`'s onActivated (active source only): setRunning(true) + request('start').
- pause(): after suspend, `this._onTimeHandler(source.getPosition())` (dispatches up to the stored position and emits 'time'), then emit 'pause', request('pause') and setRunning(false).
- stop(): request('stop') and setRunning(false).
- `_destroy`: frameClock.destroy() as its first step. After destroy, onFrame returns a no-op.
- Update the test doubles that implement IEligiusEngine so they typecheck.

###### Files

- src/types.ts
- src/eligius-engine.ts
- src/test/unit/eligius-engine-frame.spec.ts
- src/test/unit/adapters/engine-eventbus-adapter.spec.ts
- src/test/unit/adapters/engine-input-adapter.spec.ts
- src/test/unit/adapters/locale-eventbus-adapter.spec.ts
- src/test/unit/eligius-engine-transport.spec.ts
- src/test/integration/create-language-selector.spec.ts
- src/test/integration/locale/locale-integration.spec.ts
- src/test/integration/re-use-image-action.spec.ts
- CHANGELOG.md

###### Tests

- eligius-engine-frame.spec.ts: given an initialised engine with a frame subscriber, when start() resolves and the source fires onActivated, then the next flushed frame has cause 'start', playing true and deltaTime 0
- given a playing engine whose source implements getFramePosition, when frames are flushed, then frame.position equals getFramePosition(frameTime)
- given a source without getFramePosition, when frames are flushed, then frame.position equals getPosition()
- given a playing engine, when pause() is called, then the next frame has cause 'pause', playing false and position equal to engine.position, and no further frame is requested
- given a source that stores 3.04 on suspend while the last tick was 3.0 and an action starts at 3.02, when pause() is called, then the action is started and 'time' with 3.04 is emitted before 'pause'
- given a playing engine, when stop() is called, then one frame with cause 'stop', position 0 and playing false is delivered
- given a playing engine with a pending frame, when destroy() is called, then the frame is cancelled and the handler is never called again
- given an engine with no subscribers, when it plays, then the scheduler's requestFrame is never called
- given a remover, when it is called twice, then nothing throws
- given a destroyed engine, when onFrame is called, then it returns a function and the handler is never called

**Exit criteria:** New engine frame spec green; every existing engine, adapter and integration spec green; typecheck, lint, oxlint green.

###### Engine onFrame: seek, switch, loop, natural end

**Id:** 1.5

**Description**

Wire the remaining causes.
- request('seek') where seekComplete is emitted (eligius-engine.ts:667-668).
- setRunning(false) right after `previousSource.deactivate()` in `_switchTimeline`, and request('switch') where timelineChange is emitted.
- request('loop') in `_onRestartCallback`.
- In `_onCompleteCallback`, record `_completedAt = source.getDuration()` and request('complete'). The host's readPosition returns `_completedAt` while the active source is not 'active' and `_completedAt` is set. Clear it on activation, seek, stop and switch.
- Frames are held while `_seekDepth > 0`.

###### Files

- src/eligius-engine.ts
- src/test/unit/eligius-engine-frame.spec.ts

###### Tests

- given a playing engine whose source seek is deferred, when seek(5) is pending and frames are flushed, then no handler runs; when the seek resolves, then the next frame has cause 'seek' at 5
- given a paused engine, when seek(5) completes, then exactly one frame with cause 'seek', playing false and position 5 is delivered
- given seek(5) superseded by seek(7), when both settle, then no frame reports cause 'seek' at 5 and a 'seek' frame at 7 is delivered
- given a playing engine on 'a', when switchTimeline('b', 2) completes and the new source activates, then frames report timelineUri 'b', start at position 2 and the first frame after the change has cause 'switch' or 'start'
- given switchTimeline('b') followed by pause() before activation, when frames are flushed, then exactly one frame with cause 'switch' and playing false is delivered
- given two timelines sharing one source object, when switching between them, then frames continue with the new timelineUri
- given a looping source that reports duration, 0 and a 'start' boundary, when the next frame is flushed, then its cause is 'loop'
- given a non-looping source that emits 'end' and deactivates, when the next frame is flushed, then its cause is 'complete', playing is false, position equals the duration, engine.position is 0, and no further frame is requested
- given an activation that rejects (autoplay blocked), when frames are flushed, then no 'start' frame is delivered

**Exit criteria:** All semantics-table rows for transitions covered by a green test; all gates green.

###### Services and factory wiring

**Id:** 1.6

**Description**

Add `onFrame` to IEngineServices, EngineServices (delegates to the engine passed to setEngine; throws 'the engine was destroyed' after dispose, and throws 'engine <class> has no onFrame' for a custom engine without it) and createUnavailableServices. Widen the setEngine parameter type. EngineFactory merges `frameScheduler: engineOptions?.frameScheduler ?? {requestFrame: cb => windowRef.requestAnimationFrame(cb), cancelFrame: h => windowRef.cancelAnimationFrame(h)}` into the options of every engine it creates. Extend createMockServices with an onFrame vi.fn and `emitFrame(frame)`.

###### Files

- src/engine-services.ts
- src/engine-factory.ts
- src/test/fixtures/engine-services-factory.ts
- src/test/unit/engine-services.spec.ts
- src/test/unit/engine-factory.spec.ts

###### Tests

- engine-services.spec.ts: given services with an engine, when onFrame(handler) is called, then engine.onFrame receives the handler and its remover is returned
- given disposed services, when onFrame is called, then it throws 'EngineServices: the engine was destroyed'
- given an engine without onFrame, when services.onFrame is called, then it throws naming onFrame
- given createUnavailableServices('lint'), when onFrame is called, then it throws naming 'lint'
- engine-factory.spec.ts: given a factory window with requestAnimationFrame spies, when an engine subscribes to frames, then the window's requestAnimationFrame is called
- given engineOptions.frameScheduler, when an engine subscribes, then that scheduler is used and the window's is not
- given createMockServices(), when emitFrame(frame) is called, then handlers subscribed with onFrame receive it

**Exit criteria:** Lint node-environment and published lint specs still green (no new imports in the resolver graph); all gates green.

#### Action progress (F2)

**Number:** 2

**Goal:** Every timeline action has a 0..1 progress that depends only on the frame position, available as frame.progress(name) and as the exported pure function getActionProgress.

**Estimate:** 1 day for one developer with an AI assistant

##### Increments

###### getActionProgress pure function

**Id:** 2.1

**Description**

Create src/action/action-progress.ts exporting getActionProgress(range: IStrictDuration, position, timelineDuration). Behaviour: 0 before start, 1 at or after end, linear between. A zero-length range is 0 before start and 1 from start. An open end (end < 0) ends at timelineDuration, or the result is 0 when that duration is not finite or not past start. A NaN position gives 0. Export it from src/action/index.ts. It is DOM-free.

###### Files

- src/action/action-progress.ts
- src/action/index.ts
- src/test/unit/action/action-progress.spec.ts

###### Tests

- given range [2,4], when position is 3, then progress is 0.5
- given range [2,4], when position is 1, then 0; when 4 or 10, then 1
- given zero-length range [2,2], when position is 1.99, then 0; when 2 or later, then 1
- given open range [2,-1] and timeline duration 10, when position is 6, then 0.5
- given open range [2,-1] and timeline duration Infinity, when position is 6, then 0
- given NaN position, then 0

**Exit criteria:** Spec green; exported from index and runtime through action/index.ts; all gates green.

###### frame.progress(name) in the engine

**Id:** 2.2

**Description**

In EligiusEngine, add a lazily built `Map<uri, Map<name, ITimelineAction[]>>` (sorted by start, built on the first progress lookup for a timeline). The frame host's progress(name, position) picks the action with that name that has the greatest start <= position (or the first one when none has started) and returns getActionProgress(action.duration, position, source.getDuration()). It returns undefined for unknown names. No allocation per lookup.

###### Files

- src/eligius-engine.ts
- src/test/unit/eligius-engine-frame.spec.ts
- src/test/unit/performance/frame-progress.spec.ts

###### Tests

- given action 'Reveal' [2,6] on the current timeline, when a frame at position 4 is delivered, then frame.progress('Reveal') is 0.5
- given an unknown name, then frame.progress returns undefined
- given 'Intro' exists only on timeline 'b' and the engine is on 'a', then frame.progress('Intro') is undefined
- given two actions named 'Pulse' at [1,2] and [5,6], when positions 0.5, 3 and 5.5 are framed, then progress is 0, 1 and 0.5
- given a paused engine at 3.5, when seek(2.5) completes for action [2,4], then the 'seek' frame reports 0.25
- given action [2,4] and a frame at exactly 4 (action already ended), then progress is 1
- frame-progress.spec.ts: given 1000 actions and 10000 frames, then the name index is built once per timeline

**Exit criteria:** All gates green; progress rows of the semantics table covered.

###### Document frame clock and progress

**Id:** 2.3

**Description**

CHANGELOG (minor bump: IEligiusEngine.onFrame is required for custom engine classes; IEngineServices.onFrame is new; the engine position after pause is exact; animationInterval now returns its start, an internal change). CLAUDE.md: the engine lifecycle section names onFrame and frames, the Engine services section lists onFrame, the Timeline providers section names IFramePositionSource and the requirement that new sources implement getFramePosition when they can. README: a 'Frame clock and action progress' section with the semantics table. Fix the comment in progressbar-controller.ts claiming timeline-time arrives every frame. Bump the version in package.json (minor).

###### Files

- CHANGELOG.md
- CLAUDE.md
- README.md
- package.json
- src/controllers/progressbar-controller.ts

###### Tests

- No new specs; run npm run build and npm run check:types to confirm the published declarations

**Exit criteria:** Docs build (npm run docs) and check:types green; all gates green.

#### Thinnest host rendering hook

**Number:** 3

**Goal:** Show, with tests, that a host can render WebGL or 2D canvas from F1 and F2 using only the existing controller pipeline plus one protected helper, with full release on detach and destroy.

**Estimate:** 1.5 days for one developer with an AI assistant

##### Increments

###### BaseController.addFrameListener

**Id:** 3.1

**Description**

Add `protected addFrameListener(services: IEngineServices, handler: TFrameHandler): void` to BaseController. It calls services.onFrame and pushes the remover into `eventListeners`, so the existing detach (and beginAttach's re-attach detach) releases it. Add a TypeDoc @example.

###### Files

- src/controllers/base-controller.ts
- src/test/unit/controllers/BaseController.spec.ts

###### Tests

- given an attached controller, when addFrameListener(services, handler) and the mock emits a frame, then the handler receives it
- given a frame listener, when detach() is called, then the remover returned by services.onFrame is called
- given an attached controller with a frame listener, when attach is called again (beginAttach), then the first subscription is removed before the new one is added

**Exit criteria:** npm run ctrls-metadata output unchanged (base-controller.ts is skipped); all gates green.

###### Example host controllers and integration spec

**Id:** 3.2

**Description**

Add src/test/fixtures/canvas-factory.ts, which stubs getContext and returns fake '2d', 'webgl' and 'webgl2' contexts that record calls, with WEBGL_lose_context spies and lost/restored event helpers. Add src/test/fixtures/example-frame-controllers.ts with SceneController (WebGL2, with a fallback to webgl) and Canvas2dController. Both create the canvas in attach, size it with devicePixelRatio and a ResizeObserver (feature-detected via ownerDocument.defaultView), skip drawing while the context is lost and rebuild on restore, and release everything in detach. Add src/test/integration/frame-rendering.spec.ts, which runs a real EngineFactory with EligiusResourceImporter({controllers, templates}) and RafPositionSource, with ticks driven by fake timers and frames by an injected manual scheduler.

###### Files

- src/test/fixtures/canvas-factory.ts
- src/test/fixtures/example-frame-controllers.ts
- src/test/integration/frame-rendering.spec.ts

###### Tests

- given SceneController attached to #stage by an init action, when the engine plays and ten frames are flushed, then ten draws happen with non-decreasing u_time and u_progress equal to frame.progress('Reveal')
- given a playing scene, when pause() is called, then exactly one more draw happens at engine.position and none after further flushes
- given a paused scene at 3, when seek(1) completes, then one draw with u_progress 0 happens
- given two timelines, when switchTimeline('b') completes, then draws report timelineUri 'b'
- given webglcontextlost, when frames are flushed, then no draw happens until webglcontextrestored, after which the program is rebuilt
- given the fragment shader is registered as template 'shader/reveal.frag', when the controller is attached, then it compiles that source
- given destroy(), then the frame remover, ResizeObserver.disconnect and loseContext are called and the canvas is removed
- given Canvas2dController, when the engine plays, then clearRect and fill are called per frame with the same frame data

**Exit criteria:** Integration spec green under jsdom; no WebGL library dependency added; all gates green.

###### Host recipe documentation and export check

**Id:** 3.3

**Description**

README section 'Frame-driven rendering (WebGL, canvas 2D, SVG, audio, Lottie)'. It quotes the fixture controllers and explains: shaders through `templates` and 'template:'; Lottie scrubbing with `goToAndStop(progress * totalFrames, true)`; audio visualisation (every frame while playing, using deltaTime); preloading through a host custom operation in initActions; DOM labels pinned to 3D points through a second controller writing transforms. It also explains why these are host code. Add a published spec asserting that getActionProgress and isFramePositionSource are exported from eligius and eligius/runtime. CHANGELOG entry for addFrameListener.

###### Files

- README.md
- CHANGELOG.md
- CLAUDE.md
- src/test/published/frame-exports.spec.ts

###### Tests

- frame-exports.spec.ts: given the built package, when importing eligius and eligius/runtime, then getActionProgress and isFramePositionSource are functions in both

**Exit criteria:** npm run test:published and npm run check:types green; all gates green.

### Risks

- The stored pause position moves engine.position off the 0.1 s grid after a pause. Later ticks keep that offset until a seek or stop. Dispatch is range-based, so no action is missed and the worst-case dispatch latency is still one tick, but any host or test that compares positions to grid values after pause/resume will see e.g. 3.537. Mitigated by the clamp (no wall time in tests means no change) and a CHANGELOG entry.
- Timebase mismatch: animationInterval starts from document.timeline.currentTime (Chrome: the current frame's start, up to one frame early) while frames use rAF timestamps, and the stored pause position uses performance.now(). All three share the performance timeOrigin, and the clamp [lastReported, lastReported + tick] bounds any error to under a tick. It can still show as a 1-frame hold right after a tick.
- Frames can be delivered before an action's start operations have finished, because frames and dispatch are separate rAF callbacks with no promised order, and starts are not awaited. A host controller must tolerate missing scene objects. Progress is pure, so it is never wrong, only ahead of side effects.
- pause() now dispatches and emits 'time' before 'pause'. Listeners that assumed no 'time' after a pause request will see one extra event; actions keyed between the last tick and the pause instant now start at pause time instead of on resume.
- IEligiusEngine.onFrame is required: custom engine classes registered through createImporter's `engines` map break at compile time. This is allowed by the sole-consumer rule (minor bump plus CHANGELOG); services.onFrame throws a clear error at runtime for an engine without it.
- Subscribers run inside the 16 ms frame budget. A slow host renderer drops frames for the whole page. The clock isolates errors but cannot limit time; documented.
- Scroll and keyboard timelines deliver frames every rAF while 'playing' even when nothing moves, which costs CPU for hosts that redraw unconditionally. Documented: compare position, or render only on causes other than 'frame'.
- Hidden tabs: rAF stops and the first frame after return has deltaTime capped at 0.1 s while position may jump far ahead (RAF catches up in one tick). The frame cause is 'frame', not a discontinuity, so physics-like integrators see a large position jump with a small deltaTime.
- Duplicate timeline action names make progress(name) pick by position; a host expecting a specific occurrence must use distinct names.
- Without a built-in CanvasController and scene operations, Eligian authors still need host TypeScript for any frame-driven visual; the declarative story waits for a later spec.

### Open decisions

- Natural end: the 'complete' frame keeps the position at duration (proposed: the last image stays) while engine.position resets to 0. Alternative: report 0, consistent with engine.position, at the cost of the scene snapping back.
- Pause policy: store the continuous position in the source (proposed, exact, engine.position off-grid) or snap the paused frame back to the last tick (simpler, a visible backward jump of up to one tick on pause).
- deltaTime cap: a fixed 0.1 s (proposed) or an IEligiusEngineOptions.maxFrameDelta option.
- Handler errors: log once and keep calling (proposed), or unsubscribe after the first throw, or route to the engine 'error' event (which expects an action name and phase that frames do not have).
- Open-ended actions: progress runs to the timeline duration (proposed) or is always undefined.
- Should pause() emit 'time' for the stored position (proposed, keeps timeline-time listeners like ProgressbarController in step) or stay silent?
- Lottie: is the documented host one-liner enough, or should LottieController gain a `progressAction` property (one controller property, metadata regenerated, a new positional DSL argument in Eligian) as a follow-up?
- Is a frame eventbus event ever wanted (for example for Eligian-generated event actions), or do services.onFrame and engine.onFrame stay the only channels (proposed)?
- When to revisit F3/F4: proposed trigger is two production presentations whose host controllers share more than about 50 lines of identical canvas or parameter-binding code.

## Plan B: Frame-driven animation for Eligius: frame clock, action progress, parameter targets, CanvasController, assets, pinned elements and shaders (spec 008)

**Angle**

B: COMPLETE. F1 to F7 designed as one system. Phases ship in order: frame clock (F1) and action progress with easing (F2) first, and each is useful on its own. Then come parameter targets and the setParameter/animateParameter operations (F4), CanvasController with host renderers (F3), asset preloading (F5), pinned DOM elements (F6), and shaders through the existing template: mechanism (F7). Linter, schema, CHANGELOG and the Eligian hand-off are part of each phase, not left to the end.

**Pitch**

Eligius already decides when actions run. It does not yet give anything a smooth per-frame clock to draw against. The engine's only time output is 'time' / 'timeline-time', and that fires once per position-source update: every 100 ms for RafPositionSource (raf-position-source.ts:30, :189-230) and every 'timeupdate' (about 4 Hz) for video. A TimelineAction knows its start and end and nothing in between (timeline-action.ts:28-60; IOperationScope has no reference to the action, operation/types.ts:9-66).

This design adds one rAF loop per engine, the FrameClock. It runs only while someone subscribes and the timeline plays. Between ticks it reads a continuous position from the source (RAF session math, video.currentTime). It holds still during a seek and emits labelled single frames on pause, seek, switch, loop, stop and natural end, so a renderer never has to guess what happened to time. On top of that clock come four pieces:
- **Position-derived action progress (F2):** correct under scrubbing by construction.
- **A per-engine target registry:** setParameter and animateParameter (with easing) drive any object that implements setParameter: a three.js scene, a canvas 2D sketch, an SVG morph, an audio visualiser or the LottieController.
- **CanvasController (F3):** owns the canvas, DPR, resize, visibility and context-loss chores for host renderers registered under a new 'renderers' key.
- **The WebGL-specific extras:** asset preloading with progress events (F5), DOM elements pinned to projected 3D points (F6) and shaders as named template: resources (F7).

Eligius takes no WebGL dependency. Action dispatch keeps its 100 ms granularity. Everything is testable in jsdom through an injectable frame scheduler and canvas/observer fixtures.

### Goals

- F1: one display-rate frame clock per engine (IEligiusEngine.onFrame, IEngineServices.onFrame, opt-in eventbus 'timeline-frame'). Positions are interpolated between source ticks, frames freeze on pause and jump with an explicit cause on seek, switchTimeline, loop, stop and natural end. The loop is idle with no subscribers and stops after the resting frame when the source is not active.
- F1: exact pause. RafPositionSource and VideoPositionSource latch their continuous position on suspend, so the paused frame, engine.position and the resumed clock agree (no backward snap of up to 100 ms or 250 ms).
- F2: action progress derived only from position (getActionProgress, ITimelineAction.progressAt). Correct after any seek, backward jump, loop or maxCatchUp reconcile without extra state. Defined for zero-length ranges, and for open-ended ranges against the timeline duration.
- F2: operations can see their owning action (IOperationScope.action), proxied into when and forEach scopes.
- F4: a per-engine target registry (IEngineServices.getTargets) plus setParameter and animateParameter operations with a literal-union easing list. Bindings are evaluated per frame from progress, released automatically when their action stops being active (a final clamped value is written, so visuals settle at from or to), and cleared on destroy. Names are generic: no WebGL in any F1, F2 or F4 name.
- F4 generality proven in-tree: LottieController becomes a parameter target ('progress', 'frame'), so a Lottie animation can be scrubbed from timeline progress declaratively.
- F3: a built-in CanvasController that creates and sizes a canvas (DPR capped), handles 2d, webgl, webgl2 and 'none' (the renderer makes its own context), resizes through a ResizeObserver with timeline-resize as fallback, skips rendering while off screen, handles webglcontextlost and webglcontextrestored, registers the renderer as a target, and releases everything in an idempotent detach. Host renderers are classes registered under a new 'renderers' importer key.
- F5: a preloadAssets operation for init actions. It loads images, ImageBitmaps, blobs, array buffers, text and JSON into a per-engine asset store (IEngineServices.getAssets), aborted and released when the engine is destroyed, with asset-load-progress and asset-load-complete eventbus events. A renderer's awaited setup() uploads textures before the first frame.
- F6: PinnedElementController moves a DOM element to a point projected by a target implementing IProjector. It writes only transform and visibility, reads layout only on attach and resize, and composes with LabelController on the same element for translated and sanitised text.
- F7: shaders are templates. 'template:shader/...' placeholders inside rendererOptions resolve at configuration time, and the linter already checks the names through ILintOptions.templates. Documented, with tests that lock the behaviour.
- Linter: E320 unknown target, E321 unknown parameter, E330 animateParameter outside timeline start operations, E340 unknown renderer. New ILintOptions.parameterTargets and customRenderers. Schema and metadata are regenerated for the new operations and controllers.
- Every increment leaves typecheck, lint (biome and oxlint) and tests green. Ships as 4.4.0 (minor; breaking interface additions recorded in CHANGELOG.md), with a hand-off document listing what Eligian must change.

### Non goals

- Any WebGL, 3D or canvas library dependency (three.js, PixiJS, twgl). Hosts bring their own renderer.
- Changing action dispatch granularity, RafPositionSource's tick grid, or making 'timeline-time' fire per frame. ProgressbarController and SubtitlesController keep their 100 ms cadence.
- prefers-reduced-motion fallback, and pausing the engine on visibilitychange. The browser already suspends rAF in hidden tabs, and the clock clamps the returning delta.
- OffscreenCanvas or worker rendering, WebGPU contexts (a renderer can still use contextType 'none' and create one itself).
- Custom easing functions or cubic-bezier strings in animateParameter (later, as a registered-function easing). Sub-windows of an action's range (split the action instead).
- animateParameter in event actions, init actions or lookup actions: they have no duration. E330 and a runtime error enforce this.
- Byte-level download progress. Progress counts finished assets.
- A dedicated 'shaders' registration kind or 'shader:' placeholder, and GLSL uniform validation.
- A shared rAF loop across engines (module state goes against the design rules). Each engine has its own loop.
- Changing Eligian itself. This spec only delivers the hand-off document and the metadata Eligian regenerates.

**Api design**

All new public names are exported from `src/index.ts` **and** `src/runtime.ts` through `export * from '@frame/index.ts'` (types, `getActionProgress`, `easings`, `interpolateParameter`, guards). New controller types go in `src/controllers/types.ts`, which both entries already re-export. `FrameClock`, `TargetRegistry` and `AssetStore` are internal classes and are not exported. Nothing new is imported by `metadata.ts`, `configuration-api.ts`, `lint.ts` or the resolver graph except types and generated metadata. The easing names are a type-only literal union, so the linter's E120 gets them from the metadata.

A new top-level directory `src/frame/` gets the alias `@frame/*`. It must be added in `tsconfig.json` and in the `aliasPlugin` in `tsdown.config.ts`; vitest picks it up through `resolve.tsconfigPaths`. Add the missing `@adapters` alias to tsdown at the same time and update the alias table in CLAUDE.md.

### F1: frame clock (`src/frame/types.ts`, `src/frame/frame-clock.ts`)
```ts
export type TFrameCause =
  | 'tick'      // ordinary frame while the source is active
  | 'initial'   // first frame for a new subscriber while not playing
  | 'activate'  // first frame after onActivated (start, resume, switch activation)
  | 'pause' | 'seek' | 'switch' | 'loop' | 'stop' | 'end';

export interface IFrameInfo {
  readonly position: number;       // seconds, continuous between source ticks
  readonly deltaTime: number;      // wall seconds since the previous emitted frame, clamped to maxFrameDelta; 0 on jump/first frame
  readonly positionDelta: number;  // position - previous frame position; 0 on jump
  readonly playing: boolean;       // active source
  readonly cause: TFrameCause;
  readonly jump: boolean;          // true for initial, seek, switch, loop, stop, end (reset integrators)
  readonly time: number;           // rAF timestamp, ms, performance.now() timebase
  readonly duration: number;       // active source duration (0 or Infinity possible for video before metadata)
  readonly timelineUri: string;
}
export type TFrameHandler = (frame: Readonly<IFrameInfo>) => void; // synchronous; the object is reused, do not retain
export interface IFrameSubscriptionOptions {
  /** 'render' handlers run before 'overlay' handlers in the same frame. Default 'render'. */
  phase?: 'render' | 'overlay';
}
export interface IFrameScheduler {
  requestFrame(callback: (time: number) => void): number;
  cancelFrame(handle: number): void;
  now(): number;
}
// internal
export interface IFrameClockHost {
  getSource(): IPositionSource | undefined;
  getTimelineUri(): string;
  isHolding(): boolean;           // engine: _seekDepth > 0
}
export class FrameClock {
  constructor(host: IFrameClockHost, scheduler: IFrameScheduler, options: {maxFrameDelta: number});
  subscribe(handler: TFrameHandler, options?: IFrameSubscriptionOptions): () => void;
  notify(cause: Exclude<TFrameCause, 'tick' | 'initial'>, position?: number): void; // queue a labelled frame
  destroy(): void;
}
```
The loop schedules a frame only while `subscribers > 0` and (the source is active, or a labelled frame is pending). The callback re-schedules in a `finally`, so a throwing handler never ends the loop. A handler that throws is unsubscribed and logged once with `console.error`. Dispatch does not allocate per frame: one reused `IFrameInfo`, two handler arrays compacted lazily after removals. Position for each frame: the override if one was passed (`'end'` passes the duration, `'stop'` passes 0), otherwise `hasFramePosition(source) ? source.getFramePosition(time) : source.getPosition()`.

**Position-source capability** (`src/timelineproviders/types.ts`, an optional companion like `ISeekable`):
```ts
export interface IFramePositionSource { getFramePosition(frameTime: number): number; }
export function hasFramePosition(source: IPositionSource): source is IPositionSource & IFramePositionSource;
```
- `RafPositionSource.getFramePosition(t)`: `sessionStartPosition + (t - sessionStart - sessionElapsedOffset)/1000`, clamped to `[getPosition(), min(getPosition() + tickInterval/1000, duration)]` while active; `getPosition()` otherwise.
- `VideoPositionSource.getFramePosition()`: `video.currentTime` while active and not seeking; `getPosition()` otherwise.
- `animationInterval(...)` now **returns the `start` timestamp** (`number`, or `undefined` when the signal was already aborted). `RafPositionSource._startSession` stores it as `_sessionStart`.
- Pause latch: `RafPositionSource.stopTicking()` computes the frame position at `performance.now()`, rounded to integer ms, and calls `setPosition` before aborting. The state is already `'suspended'` (base-position-source.ts:180-190), so nothing is emitted. `VideoPositionSource.stopTicking()` calls `setPosition(video.currentTime)` after `video.pause()`.

**Engine** (`src/types.ts`, `src/eligius-engine.ts`):
```ts
interface IEligiusEngine {
  onFrame(handler: TFrameHandler, options?: IFrameSubscriptionOptions): () => void; // NEW (breaking for custom engines)
}
interface IEligiusEngineOptions {
  maxCatchUp?: number;
  frameScheduler?: IFrameScheduler;   // default: globalThis.requestAnimationFrame/cancelAnimationFrame/performance.now
  maxFrameDelta?: number;             // seconds, default 0.1; validated like maxCatchUp
}
```
Notification seams in the engine:

| Seam | Notification |
|---|---|
| `onActivated` (eligius-engine.ts:1062) | `notify('activate')` |
| `pause()` after `suspend()` | `notify('pause')` |
| `stop()` | `notify('stop', 0)` |
| seek, where `'seekComplete'` is emitted | `notify('seek')` |
| `_switchTimeline`, where `'timelineChange'` is emitted | `notify('switch')` |
| boundary `'start'` | `notify('loop')` |
| boundary `'end'`, before the source deactivates | `notify('end', source.getDuration())` |
| `_destroy()`, first statement after `_destroyed = true` | `clock.destroy()` |

**Factory** (`IEngineFactoryOptions`): `frameEvents?: boolean`, default false. When true, `EngineEventbusAdapter` subscribes to `onFrame` and broadcasts the new event `src/eventbus/events/timeline-frame.ts`: `{name: 'timeline-frame'; args: [frame: IFrameInfo]}`. Its JSDoc says not to bind event actions to it.

### Engine services (`src/engine-services.ts`)
```ts
interface IEngineServices {
  // existing: getAction, getImport, createInstance, getEngineRoot
  onFrame(handler: TFrameHandler, options?: IFrameSubscriptionOptions): () => void; // delegates to the engine; removers are also dropped on dispose
  getTargets(): ITargetRegistry;
  getAssets(): IAssetStore;
}
```
`EngineServices.setEngine` takes `Pick<IEligiusEngine, 'engineRoot' | 'onFrame' | 'currentTimelineUri'>`. `dispose()` clears the target registry (releasing bindings without writes), aborts and closes the asset store, and unsubscribes every frame handler it handed out. Every member must also be added to `createUnavailableServices` (throwing) and to `createMockServices` (`src/test/fixtures/engine-services-factory.ts`). The mock gets an `emitFrame(partial)` helper, a real `TargetRegistry` and a real `AssetStore`.

### F2: progress (`src/action/action-progress.ts`, re-exported via `@frame/index.ts`)
```ts
export function getActionProgress(duration: IStrictDuration, position: number, openEnd?: number): number | undefined;
// end < 0 -> uses openEnd (timeline duration) or returns undefined; end === start -> position >= start ? 1 : 0; else clamp((p - s)/(e - s), 0, 1)
interface ITimelineAction { progressAt(position: number, openEnd?: number): number | undefined; } // NEW member
interface IOperationScope { action?: IAction; } // NEW; set in Action._createScopeStack, proxied in _pushScope
```

### Easing and interpolation (`src/frame/easing.ts`)
```ts
export type TEasingName = 'linear' | 'easeInQuad' | 'easeOutQuad' | 'easeInOutQuad' | 'easeInCubic' | 'easeOutCubic'
  | 'easeInOutCubic' | 'easeInSine' | 'easeOutSine' | 'easeInOutSine' | 'easeInExpo' | 'easeOutExpo' | 'easeInOutExpo';
export const easings: Readonly<Record<TEasingName, (t: number) => number>>;
export function interpolateParameter(from: TNumericValue, to: TNumericValue, t: number, out?: number[]): TNumericValue;
export type TNumericValue = number | readonly number[];
```

### F4: targets (`src/frame/target-registry.ts`, types in `src/frame/types.ts`)
```ts
export type TParameterValue = number | readonly number[] | string | boolean;
export interface IParameterTarget {
  setParameter(name: string, value: TParameterValue): void;
  readonly parameterNames?: readonly string[];   // when present, unknown names throw with a did-you-mean hint
}
export interface IProjection { x: number; y: number; visible: boolean; depth?: number }
export interface IProjector {
  project(point: readonly [number, number, number] | string, out: IProjection): void; // CSS px relative to the target element
}
export function isParameterTarget(value: unknown): value is IParameterTarget;
export function isProjector(value: unknown): value is IProjector;
export interface ITargetRegistration { element?: HTMLElement } // the canvas, for pinned elements
export interface IParameterBinding {
  target: string; parameter: string; from: TNumericValue; to: TNumericValue; easing: TEasingName;
  action: ITimelineAction; timelineUri: string;
}
export interface ITargetRegistry {
  register(name: string, target: object, registration?: ITargetRegistration): () => void; // duplicate name throws
  get(name: string): object;                       // throws, did-you-mean
  find(name: string): object | undefined;
  getElement(name: string): HTMLElement | undefined;
  bind(binding: IParameterBinding): () => void;    // subscribes to frames lazily (first binding), unsubscribes on last
}
```
Per frame, the registry evaluates each binding when `frame.jump` is true or `positionDelta !== 0`:
- **Target missing** (an async attach that has not finished): skip, no write.
- **Action no longer active:** write the final value once and drop the binding. The final value is the clamped progress at `frame.position` when `frame.timelineUri === binding.timelineUri`, and nothing otherwise.
- **Otherwise:** `target.setParameter(parameter, interpolate(from, to, ease(progressAt(position, frame.duration))))`. Bindings run in registration order, so the latest registered binding wins.

### F4: operations (`src/operation/set-parameter.ts`, `animate-parameter.ts`, `@category Animation`)
```ts
export interface ISetParameterOperationData {
  /** @required @type=ParameterType:string */ target: string;
  /** @required @type=ParameterType:string */ parameter: string;
  /** @required */ value: TParameterValue;
}
export const setParameter: TOperation<ISetParameterOperationData, Omit<..., 'target'|'parameter'|'value'>>;
export interface IAnimateParameterOperationData {
  /** @required */ target: string;
  /** @required */ parameter: string;
  /** @required */ from: number | number[];
  /** @required */ to: number | number[];
  easing?: TEasingName;   // default 'linear'
}
export const animateParameter: TOperation<IAnimateParameterOperationData, ...>; // throws unless this.action is an active TimelineAction; validates equal array lengths
```
Both erase their keys (`@erased`). Both are exported from `src/operation/index.ts`. If they resolve chains in `target`, `parameter`, `value`, `from` or `to`, those fields go into `src/lint/resolving-fields.ts`.

**LottieController**: new last data property `target?: string`. When it is set, the controller registers itself with `parameterNames = ['progress', 'frame']`. `setParameter('progress', v)` calls `goToAndStop(v * (totalFrames - 1), true)`. Registering pauses autoplay.

### F3: canvas (`src/controllers/canvas-controller.ts`, types in `src/controllers/types.ts`)
```ts
export type TCanvasContextType = '2d' | 'webgl' | 'webgl2' | 'none';
export type TCanvasContext = CanvasRenderingContext2D | WebGLRenderingContext | WebGL2RenderingContext | null;
export interface ICanvasSize { width: number; height: number; cssWidth: number; cssHeight: number; pixelRatio: number }
export interface IRendererContext<TContext extends TCanvasContext = TCanvasContext> {
  readonly canvas: HTMLCanvasElement; readonly context: TContext; readonly contextType: TCanvasContextType;
  readonly options: Readonly<Record<string, unknown>>; readonly size: Readonly<ICanvasSize>;
  readonly services: IEngineServices; readonly eventbus: IEventbus; readonly signal: AbortSignal; // aborted at detach
}
export interface IRenderer<TContext extends TCanvasContext = TCanvasContext> {
  setup(context: IRendererContext<TContext>): void | Promise<void>;
  render(frame: Readonly<IFrameInfo>): void;
  resize?(size: Readonly<ICanvasSize>): void;
  contextLost?(): void;
  contextRestored?(context: IRendererContext<TContext>): void | Promise<void>;
  dispose(): void;
}
export type TRendererClass = new (eventbus: IEventbus) => IRenderer;
export interface ICanvasControllerOperationData {   // property ORDER = Eligian positional order
  /** @dependency */ selectedElement: JQuery;
  /** @required @type=ParameterType:systemName */ renderer: string;
  contextType?: TCanvasContextType;          // default 'webgl2'
  target?: string;                           // registry name for the renderer (parameters, projection)
  rendererOptions?: Record<string, unknown>; // template:/json: placeholders resolve here
  contextAttributes?: Record<string, unknown>;
  maxPixelRatio?: number;                    // default 2
  renderWhenHidden?: boolean;                // default false
}
export class CanvasController extends BaseController<ICanvasControllerOperationData> {
  protected createContext(canvas: HTMLCanvasElement, type: TCanvasContextType, attrs?: object): TCanvasContext; // seam
  protected getWindow(): (Window & typeof globalThis) | null;   // seam: selectedElement[0].ownerDocument.defaultView
}
```
**Registration.** `IEligiusResourceRegistrations.renderers?: Record<string, TRendererClass>` and `IImporterResources.renderers` are new, and `TRegisteredResourceKind` gains `'renderer'`. `checkShape('renderer')` requires a class with `setup`, `render` and `dispose` on the prototype. These names go into `REGISTRATION_KINDS` and `RESOURCE_KINDS` and take part in the cross-kind unique-name check. The importer's lookup by name makes them reachable through `services.createInstance`. `ILintOptions.customRenderers?: readonly string[]` is new, and `lint-importer` serves stubs for them.

### F5: assets (`src/util/asset-store.ts`, `src/operation/preload-assets.ts`)
```ts
export type TAssetType = 'image' | 'bitmap' | 'blob' | 'arrayBuffer' | 'text' | 'json';
export interface IAssetDescription { name: string; url: string; type: TAssetType }
export interface IAssetStore {
  get<T = unknown>(name: string): T;  // throws, did-you-mean
  has(name: string): boolean; set(name: string, value: unknown): void; delete(name: string): boolean;
  readonly signal: AbortSignal;       // aborted on engine destroy
}
export interface IPreloadAssetsOperationData {
  /** @required @type=ParameterType:array */ assets: IAssetDescription[];
  concurrency?: number;  // default 4
}
```
New events, each a file under `src/eventbus/events/` and exported from its index:

| Event | Args |
|---|---|
| `asset-load-progress` | `[loaded: number, total: number, name: string]` |
| `asset-load-complete` | `[total: number]` |

### F6: pinned elements (`src/controllers/pinned-element-controller.ts`)
```ts
export interface IPinnedElementControllerOperationData {
  /** @dependency */ selectedElement: JQuery;
  /** @required */ target: string;                       // registry name of an IProjector
  /** @required */ point: [number, number, number] | string; // world point or a named anchor
  offsetX?: number; offsetY?: number;                     // CSS px
  hideWhenOutside?: boolean;                              // default true
}
```
The controller subscribes with `{phase: 'overlay'}` and caches the canvas-to-offsetParent offset on attach and on resize. Per frame it writes only `transform` and `visibility`, and skips the write when the value rounded to 0.5 px is unchanged. It restores the inline styles on detach.

### Linter (`src/lint/types.ts`, `rules.ts`, `lint-configuration.ts`)
```ts
interface ILintOptions {
  // existing ...
  customRenderers?: readonly string[];
  parameterTargets?: Readonly<Record<string, readonly string[] | null>>; // name -> parameter names (null = any)
}
```
`ILintContext` gains `targets` (the option plus the literal `target` values of addControllerToElement data in the configuration) and `renderers`.

| Code | Fires when |
|---|---|
| E320 | Unknown target |
| E321 | Unknown parameter |
| E330 | animateParameter outside `timelines[].timelineActions[].startOperations` |
| E340 | Unknown `renderer` in addControllerToElement data, when `customRenderers` is given |

All four skip chain values (`getParsedChain(value) !== null`) and give did-you-mean hints through `findClosestNames`.

**Semantics**

The FrameClock emits one `IFrameInfo` per animation frame while subscribers exist and the active source's state is `'active'`. It also emits exactly one labelled frame for each transition below, then idles. In every row, "progress" means `getActionProgress(action.duration, frame.position, frame.duration)` as evaluated by the animateParameter bindings.

| Transition / source | Frame clock reports | Action progress reports |
|---|---|---|
| **play** (`start()`) | After the source's `onActivated`: one frame with `cause:'activate'`, `playing:true`, `deltaTime:0` (`jump` only if the position differs from the last emitted frame). Then a `'tick'` frame every rAF with an interpolated position and a real, clamped `deltaTime`. With no subscribers the loop never starts. | Bindings register when the start operations run, which can be a frame after the crossing because dispatch does not await them. Their first evaluation uses the current frame position, so a value is already partway along and never replays from 0. |
| **pause** | RAF and video latch the continuous position into the source without emitting. One `cause:'pause'` frame at that position (`playing:false`, `jump:false`), then the loop idles. `engine.position` equals the frame position. | Frozen. Bindings are evaluated once in the pause frame, then not again until something moves. |
| **resume after pause** | `startTicking` re-emits the latched position (the engine reconciles it like a seek, eligius-engine.ts:1593). Frame `'activate'` with `jump:false` and `deltaTime:0`. Ticks continue from the latched position. | Continuous: no jump in value. |
| **seek forward** | No frames while `_seekDepth > 0` (the video seek is awaited). After `seekComplete`: one `cause:'seek'` frame at the target, `jump:true`, `deltaTime:0`, `positionDelta:0`. If playing, ticks continue from the new session anchor (`_startSession` re-anchors). A seek superseded by a later seek gets only the later frame. A seek taken over by a switch gets a `'switch'` frame. | Actions that `_reconcileActions` ends become inactive. Their bindings write a final value at the clamped progress (`1` → `to`) and are dropped. Newly started actions bind and evaluate at the target position. |
| **seek backward** | Same as seek forward (`cause:'seek'`, `jump:true`). | Ended actions write their final value at progress `0` (→ `from`) and are dropped. Actions that cover the target are restarted and re-bind. Values are correct for any scrub order. |
| **switchTimeline** | Old source deactivated: no frame. On `timelineChange`: one `cause:'switch'` frame on the NEW source at the target position, `jump:true`, `timelineUri` = the new URI. Then `'activate'` and ticks, because switching starts playback (existing behaviour). Also correct when the same shared video source serves both timelines, because the cause comes from the engine seam and not from source identity. | Old timeline actions are ended before the URI swap (eligius-engine.ts:850 vs :861). Their bindings are dropped WITHOUT a write, because `frame.timelineUri` differs. Bindings for the new timeline start fresh. |
| **stop** | One `cause:'stop'` frame at position 0, `playing:false`, `jump:true`, then idle. Today there is no 'time' event for this; the frame fills that gap. | Actions ended by stop's scheduled cleanup write progress at position 0 (normally → `from`) and are dropped on the next evaluated frame or on dispose. |
| **natural end (no loop)** | RAF and video report `duration`, emit 'end', then deactivate (position 0). The clock emits one `cause:'end'` frame holding at `duration`, `playing:false`, `jump:false`. The scene stays on its last image. | Actions ending at the duration were ended by the forward dispatch and write progress 1 (→ `to`). Open-ended actions stay at the value for the timeline duration. |
| **loop wrap** | The source reports `duration` then `0` synchronously. The clock emits one `cause:'loop'` frame at 0 with `jump:true`, then ticks. Interpolation never passes `duration`. | The backward dispatch ends every action; final values at progress 1 for completed actions (the frame position is still >= their end when the release is evaluated? no, 0) → **progress 0 → `from`**. Restarted actions re-bind. |
| **destroy** | `clock.destroy()` runs first in `_destroy()`: the pending frame is cancelled, subscribers are cleared, and no handler is called afterwards. CanvasController and PinnedElementController unsubscribe in `detach`. | Nothing is written. The target registry is cleared when services are disposed (a microtask after 'destroyed'). |
| **source: raf** | Ticks: `sessionStartPosition + (frameTime - sessionStart - offset)/1000`, clamped to `[lastReported, min(lastReported + tickInterval, duration)]`. The anchor is the same `start` that animationInterval uses, so the clock does not drift and frames line up with the tick grid. Exact pause through the latch. After a hidden tab, `deltaTime` is clamped to `maxFrameDelta` and the position is clamped one tick ahead of the last report. | Continuous at display rate. |
| **source: video** | `video.currentTime` every frame while active and not seeking. It stands still while the video is buffering, so frames hold the position instead of running ahead. The pause latch stores `currentTime`, removing today's up-to-250 ms gap with `getPosition()`. | Continuous at display rate, follows media stalls. |
| **source: scroll** | `getPosition()`: scroll events run before rAF, so there is no lag. Frames keep coming while active even when idle (`positionDelta:0`); a backward scroll gives a negative `positionDelta` with `jump:false`. | Re-evaluated only when the position changed. Scrolling back through a range writes the final `from` value when the action ends. |
| **source: keyboard** | `getPosition()`. Steps show up as `positionDelta`, with `jump:false`. Home and End are ordinary steps. A keyboard `timeline-switch` arrives as a `'switch'` frame. | Jumps by step. Values are exact for the stepped position. |

**Configuration example**

### Configuration fragment

Field shapes follow `IEngineConfiguration`; `id` values are abbreviated.

```json
{
  "initActions": [
    {
      "id": "init-scene",
      "name": "InitScene",
      "startOperations": [
        {"id": "op1", "systemName": "preloadAssets", "operationData": {
          "assets": [
            {"name": "tex/noise", "url": "assets/noise.png", "type": "bitmap"},
            {"name": "model/globe", "url": "assets/globe.glb", "type": "arrayBuffer"}
          ],
          "concurrency": 4
        }},
        {"id": "op2", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
        {"id": "op3", "systemName": "getControllerInstance", "operationData": {"systemName": "CanvasController"}},
        {"id": "op4", "systemName": "addControllerToElement", "operationData": {
          "renderer": "GlobeScene",
          "contextType": "webgl2",
          "target": "globe",
          "rendererOptions": {
            "vertexShader": "template:shader/globe.vert",
            "fragmentShader": "template:shader/globe.frag",
            "texture": "tex/noise",
            "model": "model/globe"
          },
          "maxPixelRatio": 2
        }},
        {"id": "op5", "systemName": "selectElement", "operationData": {"selector": "#label-amsterdam"}},
        {"id": "op6", "systemName": "getControllerInstance", "operationData": {"systemName": "LabelController"}},
        {"id": "op7", "systemName": "addControllerToElement", "operationData": {"translationKey": "cities.amsterdam"}},
        {"id": "op8", "systemName": "getControllerInstance", "operationData": {"systemName": "PinnedElementController"}},
        {"id": "op9", "systemName": "addControllerToElement", "operationData": {"target": "globe", "point": "amsterdam", "offsetY": -8}},
        {"id": "op10", "systemName": "selectElement", "operationData": {"selector": "#intro-lottie"}},
        {"id": "op11", "systemName": "getControllerInstance", "operationData": {"systemName": "LottieController"}},
        {"id": "op12", "systemName": "addControllerToElement", "operationData": {"url": "assets/intro.json", "autoplay": false, "target": "intro"}}
      ],
      "endOperations": []
    }
  ],
  "timelines": [
    {
      "id": "main", "uri": "main", "type": "animation", "duration": 30, "loop": false, "selector": "#timeline",
      "timelineActions": [
        {
          "id": "ta1", "name": "OrbitIn", "duration": {"start": 0, "end": 8},
          "startOperations": [
            {"id": "a1", "systemName": "animateParameter", "operationData": {"target": "globe", "parameter": "cameraDistance", "from": 12, "to": 4, "easing": "easeInOutCubic"}},
            {"id": "a2", "systemName": "animateParameter", "operationData": {"target": "globe", "parameter": "tint", "from": [0, 0, 0.2], "to": [1, 0.8, 0.4]}},
            {"id": "a3", "systemName": "animateParameter", "operationData": {"target": "intro", "parameter": "progress", "from": 0, "to": 1}}
          ],
          "endOperations": []
        },
        {
          "id": "ta2", "name": "Highlight", "duration": {"start": 8, "end": 8},
          "startOperations": [
            {"id": "a4", "systemName": "setParameter", "operationData": {"target": "globe", "parameter": "highlight", "value": "amsterdam"}}
          ],
          "endOperations": []
        }
      ]
    }
  ]
}
```

### Host code

```ts
import {
  EngineFactory, EligiusResourceImporter,
  type IRenderer, type IRendererContext, type IFrameInfo,
  type IParameterTarget, type IProjector, type IProjection, type TParameterValue,
} from 'eligius';
import {lintConfiguration} from 'eligius/lint';
import globeVert from './shaders/globe.vert?raw';
import globeFrag from './shaders/globe.frag?raw';

class GlobeScene implements IRenderer<WebGL2RenderingContext>, IParameterTarget, IProjector {
  readonly parameterNames = ['cameraDistance', 'tint', 'highlight'] as const;
  private gl!: WebGL2RenderingContext;
  private cameraDistance = 12;

  async setup(ctx: IRendererContext<WebGL2RenderingContext>): Promise<void> {
    this.gl = ctx.context;
    const texture = ctx.services.getAssets().get<ImageBitmap>(ctx.options.texture as string);
    // compile ctx.options.vertexShader / fragmentShader (already resolved GLSL strings), upload texture ...
  }
  render(frame: Readonly<IFrameInfo>): void {
    if (frame.jump) { /* reset any time-integrated state */ }
    // draw using this.cameraDistance etc.
  }
  resize(size: {width: number; height: number}): void { this.gl.viewport(0, 0, size.width, size.height); }
  setParameter(name: string, value: TParameterValue): void {
    if (name === 'cameraDistance') this.cameraDistance = value as number;
    // ...
  }
  project(point: readonly [number, number, number] | string, out: IProjection): void {
    // world -> CSS px relative to the canvas; out.visible = in front of camera and inside the viewport
  }
  contextLost(): void { /* drop GL handles */ }
  async contextRestored(ctx: IRendererContext<WebGL2RenderingContext>): Promise<void> { await this.setup(ctx); }
  dispose(): void { /* delete buffers, programs, textures */ }
}

const importer = new EligiusResourceImporter({
  renderers: {GlobeScene},
  templates: {'shader/globe.vert': globeVert, 'shader/globe.frag': globeFrag},
});

const diagnostics = lintConfiguration(config, {
  customRenderers: ['GlobeScene'],
  templates: ['shader/globe.vert', 'shader/globe.frag'],
  parameterTargets: {globe: ['cameraDistance', 'tint', 'highlight'], intro: ['progress', 'frame']},
});

const factory = new EngineFactory(importer, window, {engineOptions: {maxFrameDelta: 0.1}});
const {engine, services} = factory.createEngine(config);
await engine.init();          // assets loaded, GlobeScene.setup awaited: first frame has textures
const off = engine.onFrame(f => hud.textContent = f.position.toFixed(2)); // plain host subscriber
await engine.start();
```

A 2D sketch, SVG morph or audio visualiser either uses `contextType: '2d'` with an `IRenderer<CanvasRenderingContext2D>`, or skips the canvas entirely: `services.getTargets().register('morph', {setParameter(n, v) {...}})` from any custom controller's `attach`, then `animateParameter {target: 'morph', ...}`.

**Testing strategy**

### General rules

Follow specs/TESTING-GUIDE.md: Given-When-Then names, `vi.stubGlobal` only (never assign to window), and the existing fixtures. Write each spec before the code.

### New fixtures

**`src/test/fixtures/frame-scheduler-factory.ts`**

```ts
createFakeFrameScheduler(): {
  scheduler: IFrameScheduler;
  pending(): number;
  flush(time: number): void;
  advance(ms: number): void;
  now: number;
}
```

- `requestFrame` queues callbacks, and `flush(time)` runs the current queue with that timestamp.
- `now()` returns a settable clock.
- The fixture is deterministic and needs no fake timers.
- FrameClock specs and engine specs pass it via `new EligiusEngine(..., {frameScheduler})`.

**`src/test/fixtures/canvas-factory.ts`**

- Stubs `HTMLCanvasElement.prototype.getContext` via `vi.spyOn`, returning fake 2d, webgl or webgl2 objects, or null per test.
- The fake WebGL context has `getExtension('WEBGL_lose_context')` returning `{loseContext, restoreContext}` spies.
- Helpers `fireContextLost(canvas)` (an Event with a `preventDefault` spy) and `fireContextRestored(canvas)`.
- Also provides `createFakeRenderer()`: a class whose methods are `vi.fn`, plus controllable `setup` promises.

**`src/test/fixtures/observer-factory.ts`**

- `stubResizeObserver()` and `stubIntersectionObserver()` install fakes with `vi.stubGlobal` and return `trigger(entries)` and `instances` (for checking `disconnect`).
- `stubMatchMedia()` for DPR changes.
- `unstubGlobals` restores them automatically.

**`createMockServices` additions**

- `onFrame` (a `vi.fn` storing handlers by phase) and `emitFrame(partial: Partial<IFrameInfo>)`, which fills defaults.
- `getTargets` (a real `TargetRegistry` driven by the mock `onFrame`) and `getAssets` (a real `AssetStore`).
- New options `targets` and `assets` to pre-seed them.

**`src/test/fixtures/action-factory.ts`**

- Mock timeline actions get `progressAt` (the real `getActionProgress`) and a settable `active` flag.

### Per-piece strategy

**animationInterval and RafPositionSource**

- Use the existing pattern (raf-position-source.spec.ts, animation-interval.spec.ts): `vi.useFakeTimers`, a stubbed `requestAnimationFrame` that runs its callback, and a mocked `performance.now`. `document.timeline.currentTime` is undefined in jsdom, so `start` comes from `performance.now()`.
- Assert:
  - the returned start
  - `getFramePosition(t)` at sub-tick times
  - the clamps (never below the last report, never above the last report plus one tick, never above the duration)
  - re-anchoring after seek, loop and resume
  - the latch on suspend, with no `onPosition` call

**VideoPositionSource**

- Use the video-element-factory: set `currentTime` on the stub. `getFramePosition` follows it, and holds while seeking. The suspend latch stores `currentTime`.

**FrameClock (pure)**

- Use the fake scheduler and a host stub whose source is an object literal implementing `IPositionSource` with a mutable state.
- Cover:
  - idle with no subscribers
  - one loop per clock
  - phase order
  - unsubscribe during dispatch
  - a throwing handler that is removed and logged once (`console.error` spy)
  - re-scheduling after a throw
  - the clamp on `deltaTime`
  - `notify` causes and position overrides
  - holding during a seek
  - no frames after `destroy`
  - no per-frame allocation: the same `IFrameInfo` object identity across frames

**Engine integration** (eligius-engine.spec.ts and a new eligius-engine-frames.spec.ts)

- Build engines with the existing spec helpers, with RafPositionSource, a fake scheduler and fake timers.
- One test per row of the semantics table, including:
  - a switch to the same shared source
  - a rejected activation (autoplay): no `'activate'` frame
  - destroy during a pending activation
  - seek superseded by seek
  - seek taken over by switch

**getActionProgress and TimelineAction.progressAt**

- Pure table tests: open end with and without `openEnd`, zero length, before, after, and half-open end.

**IOperationScope.action**

- An action spec checks that an operation sees `this.action` at top level and inside `when` and `forEach` scopes.
- The differential suite (`src/test/differential/`) must stay green unchanged.

**Easing and interpolation**

- Boundary values `f(0) = 0` and `f(1) = 1`, monotonicity samples, array interpolation into a reused `out` array, and an error on mismatched lengths.

**TargetRegistry and bindings**

- Driven by the mock `onFrame`. Cover:
  - lazy subscribe and unsubscribe
  - a missing target skipped
  - an inactive action producing a final write, then the binding dropped
  - no write on a timeline mismatch
  - evaluation only on a jump or a position change
  - the last binding winning
  - `parameterNames` validation
  - `dispose` clearing everything

**setParameter and animateParameter**

- `applyOperation`/`createDefaultScope` with `createMockServices`.
- For animateParameter, `this.action` is a mock timeline action. A non-timeline action makes it throw, with the operation name in the message.

**LottieController as a target**

- The existing lottie-web mock (src/test/setup.ts): `setParameter('progress', 0.5)` calls `goToAndStop(frame, true)`.

**Importer `renderers` kind**

- eligius-resource-importer.spec.ts and create-importer.spec.ts: shape errors (not a class, missing `render`), unique-name conflicts, retrieval through `createInstance`.

**CanvasController** (src/test/unit/controllers/CanvasController.spec.ts)

- Tested through the jquery-factory element, the canvas-factory, the observer fakes and `createMockServices`.
- Cover:
  - the canvas appended
  - sizing as `client * min(dpr, max)` (stub `clientWidth` with `Object.defineProperty` on the instance)
  - `setup` awaited before any `render`
  - a detach during a pending `setup` (generation counter): `dispose` is called and no frame subscription is made
  - frames render only while visible
  - resize calls `renderer.resize` and re-renders the last frame
  - context loss: `preventDefault`, `contextLost` called, renders skipped
  - context restore: `contextRestored` called, then a re-render
  - `contextType` `'none'` never calls `getContext`
  - `'2d'` supported, with loss handling a no-op
  - `target` registered and removed
  - detach is idempotent, releases everything even when `renderer.dispose` throws, and rethrows afterwards

**preloadAssets**

- `vi.stubGlobal('fetch')` and `vi.stubGlobal('createImageBitmap')`. Cover:
  - concurrency is respected (deferred promises)
  - `asset-load-progress` order (mock eventbus from eventbus-factory)
  - the error message names the URL and status
  - the store is filled
  - aborting `signal` rejects pending loads
  - `dispose` closes ImageBitmaps
  - an 'image' asset via a stubbed `HTMLImageElement.prototype.decode`

**PinnedElementController**

- A projector stub writes `out.x`, `out.y` and `out.visible`.
- Cover:
  - transform written
  - write skipped when unchanged
  - `visibility: hidden` when outside
  - spies on `getBoundingClientRect` called only on attach and on resize, never per frame
  - inline styles restored on detach
  - composition with LabelController on the same element: a language change does not reset the transform

**Linter**

- rules.spec.ts gains E320, E321, E330 and E340 cases, including chain values that are skipped.
- seeded-corpus.spec.ts gets a seeded mistake for each new code.
- resolver-parity.spec.ts and conformance.spec.ts stay green (resolving-fields entries).
- node-environment.spec.ts already guards that nothing new pulls in jquery.

**Published package**

- `npm run check:types` after the build: the new public declarations type-check without jquery for the DOM-free entries.
- A test:published spec asserts that `onFrame`, `getActionProgress` and `easings` exist in both `index` and `runtime`.

### Phases

#### Frame clock (F1)

**Number:** 1

**Goal**

Any host or controller can draw at display rate in sync with the timeline (pause, seek, switch, loop, stop, end and destroy all handled) without changing action dispatch. Useful alone, for example a canvas 2D visualiser through engine.onFrame.

**Estimate:** 3 days for one developer with an AI assistant

##### Increments

###### Frame types, @frame alias and pure FrameClock

**Id:** 1.1

**Description**

Create src/frame/ with types.ts (TFrameCause, IFrameInfo, TFrameHandler, IFrameSubscriptionOptions, IFrameScheduler) and frame-clock.ts. FrameClock(host, scheduler, {maxFrameDelta}):
- subscribe(handler, {phase}) returns a remover
- notify(cause, position?)
- destroy()

The loop runs only while there are subscribers AND (source active OR a labelled frame is pending). Each frame reuses one mutable IFrameInfo. Position comes from the override, else from getFramePosition when hasFramePosition is true, else from getPosition(). deltaTime is clamped, and is 0 on jumps and on the first frame after idle. positionDelta is 0 on jumps.

Handlers run in 'render' then 'overlay' order. Handler arrays are compacted only after a removal. A handler that throws is removed and logged once. The frame re-schedules in a finally. A subscribe while idle queues an 'initial' frame.

Also:
- Add hasFramePosition and IFramePositionSource to src/timelineproviders/types.ts (guard only, no implementations yet).
- Add the @frame/* alias to tsconfig.json and to tsdown.config.ts aliasPlugin, and add the missing @adapters entry there.
- Add src/frame/index.ts exporting the types and the guard (FrameClock is not exported).
- Add the fake frame scheduler fixture.

###### Files

- src/frame/types.ts
- src/frame/frame-clock.ts
- src/frame/index.ts
- src/timelineproviders/types.ts
- tsconfig.json
- tsdown.config.ts
- src/test/fixtures/frame-scheduler-factory.ts
- src/test/unit/frame/frame-clock.spec.ts

###### Tests

- frame-clock.spec.ts: given no subscribers, when the source becomes active, then no frame is requested
- given one subscriber and an active source, when two frames flush, then the handler receives tick frames with deltaTime equal to the clamped wall delta
- given an active source with getFramePosition, when a frame flushes, then position equals getFramePosition(frameTime)
- given a source without getFramePosition, when a frame flushes, then position equals getPosition()
- given an inactive source and a subscriber, when notify('stop', 0) is called, then exactly one frame with cause stop, jump true and playing false is emitted and the loop idles
- given render and overlay handlers, when a frame flushes, then every render handler runs before any overlay handler
- given a handler that throws, when a frame flushes, then it is unsubscribed, console.error is called once and the next frame is still scheduled
- given a handler that unsubscribes another during dispatch, when the frame flushes, then the removed handler is not called
- given host.isHolding() is true, when frames flush, then no frame is emitted until holding ends
- given a gap of 5 s between frames, when the next frame flushes, then deltaTime equals maxFrameDelta
- given two consecutive frames, when compared, then the same IFrameInfo object is passed (no per-frame allocation)
- given a destroyed clock, when a pending frame flushes, then no handler is called and cancelFrame was called

**Exit criteria:** frame-clock.spec.ts is green. typecheck, npm run lint and the full test suite are green. Nothing outside src/frame and the guard changes behaviour.

###### Continuous frame position for RAF and video sources

**Id:** 1.2

**Description**

animationInterval returns its start timestamp (undefined when the signal was already aborted). Update its JSDoc and the one call site.

RafPositionSource stores _sessionStart in _startSession and implements getFramePosition(frameTime). While active it returns sessionStartPosition + (frameTime - sessionStart - sessionElapsedOffset)/1000, clamped to [getPosition(), min(getPosition() + tickInterval/1000, getDuration())]. Otherwise it returns getPosition().

VideoPositionSource implements getFramePosition: video.currentTime while active and not seeking, getPosition() otherwise. Behaviour of ticks and of getPosition() is unchanged.

###### Files

- src/util/animation-interval.ts
- src/timelineproviders/position-sources/raf-position-source.ts
- src/timelineproviders/position-sources/video-position-source.ts
- src/test/unit/util/animation-interval.spec.ts
- src/test/unit/timelineproviders/position-sources/raf-position-source.spec.ts
- src/test/unit/timelineproviders/position-sources/video-position-source.spec.ts

###### Tests

- animation-interval.spec.ts: given a live signal, when animationInterval is called, then it returns the start timestamp used for elapsed
- animation-interval.spec.ts: given an aborted signal, when called, then it returns undefined
- raf-position-source.spec.ts: given an active source at 1.0 s with a 100 ms tick, when getFramePosition(start + 1040) is read, then it returns 1.04
- given an active source, when getFramePosition is read beyond the next tick, then it is clamped to lastReported + tickInterval
- given a source near its end, when getFramePosition is read past duration, then it returns duration
- given a seek to 5 s while active, when getFramePosition is read 30 ms later, then it returns 5.03
- given a loop wrap, when getFramePosition is read 20 ms after it, then it returns 0.02
- given a suspended source, when getFramePosition is read, then it returns getPosition()
- video-position-source.spec.ts: given an active source whose video.currentTime is 3.21, when getFramePosition is read, then it returns 3.21 although getPosition() is 3.0
- given a seek in progress, when getFramePosition is read, then it returns getPosition()

**Exit criteria:** The new tests pass. All existing RAF, video and engine specs pass unchanged (the tick grid is untouched).

###### Exact pause: latch the continuous position on suspend

**Id:** 1.3

**Description**

RafPositionSource.stopTicking computes the frame position at performance.now(), rounded to integer milliseconds, calls setPosition with it, then aborts. State is already 'suspended', so nothing is emitted.

VideoPositionSource.stopTicking calls setPosition(video.currentTime) after video.pause().

The engine needs no change: the first position after activation is reconciled like a seek (eligius-engine.ts:1593). Update any spec that asserted a grid position after pause, and note the behaviour change in CHANGELOG.md (Unreleased, 4.4.0): engine.position after pause() is the exact paused time, no longer the last 100 ms tick.

###### Files

- src/timelineproviders/position-sources/raf-position-source.ts
- src/timelineproviders/position-sources/video-position-source.ts
- src/test/unit/timelineproviders/position-sources/raf-position-source.spec.ts
- src/test/unit/timelineproviders/position-sources/video-position-source.spec.ts
- src/test/unit/eligius-engine-transport.spec.ts
- CHANGELOG.md

###### Tests

- raf-position-source.spec.ts: given an active source 40 ms past the 1.0 s tick, when suspend() is called, then getPosition() is 1.04 and no position callback fires
- given a latched source at 1.04, when activate() is called, then the first emitted position is 1.04 and the next tick continues from that anchor
- given a latch that would pass duration, when suspend() is called, then the position is clamped below the end boundary
- video-position-source.spec.ts: given video.currentTime 7.3 and last timeupdate 7.1, when suspend() is called, then getPosition() is 7.3
- eligius-engine-transport.spec.ts: given a timeline with an action starting at 1.02 s, when paused at 1.04 and resumed, then the action is started by the reconcile of the first position

**Exit criteria:** All specs are green. The CHANGELOG entry is written. No position callback is emitted during suspend.

###### Engine owns a FrameClock: onFrame and transition causes

**Id:** 1.4

**Description**

Engine changes:
- Add IEligiusEngineOptions.frameScheduler and maxFrameDelta (validated: a positive finite number, default 0.1).
- Build the default scheduler from globalThis.requestAnimationFrame, cancelAnimationFrame and performance.now, resolved lazily so engine construction in Node or lint never touches them.
- Construct a FrameClock in the constructor. The host is {getSource: active source, getTimelineUri, isHolding: _seekDepth > 0}.
- Add onFrame(handler, options) to IEligiusEngine and EligiusEngine. Before init, return a remover and start when the source exists.

Notify at these seams:
- onActivated: 'activate'
- pause() after suspend: 'pause'
- stop(): 'stop' with position 0
- seek, where seekComplete is emitted: 'seek'
- _switchTimeline, where timelineChange is emitted: 'switch'
- boundary 'start': 'loop'
- boundary 'end': 'end' with source.getDuration(), captured in the boundary callback before the source deactivates

In _destroy, call clock.destroy() right after _destroyed = true. Update the IEligiusEngine docs.

###### Files

- src/types.ts
- src/eligius-engine.ts
- src/test/unit/eligius-engine-frames.spec.ts
- src/test/unit/eligius-engine.spec.ts

###### Tests

- eligius-engine-frames.spec.ts: given an engine with a fake scheduler and a subscriber, when start() activates the RAF source, then the first frame has cause activate and deltaTime 0, and later frames have cause tick with interpolated positions
- given no subscriber, when the engine plays, then the scheduler never receives a request
- given a playing engine, when pause() is called, then one frame with cause pause at engine.position is emitted and no further frames are requested
- given a playing engine, when seek(10) runs, then no frame is emitted while the seek is pending and one frame with cause seek, position 10 and jump true follows
- given two seeks in quick succession, when both settle, then only one seek frame at the second target is emitted
- given a paused engine, when switchTimeline('b', 3) runs, then a switch frame with timelineUri 'b' and position 3 is emitted and frames keep coming (playback starts)
- given two timelines that share one video source, when switching between them, then a switch frame is emitted
- given a non-looping timeline reaching its end, when the end boundary fires, then one frame with cause end at position duration and playing false is emitted
- given a looping timeline, when it wraps, then a frame with cause loop at 0 and jump true is emitted
- given a playing engine, when stop() is called, then a frame with cause stop at position 0 is emitted
- given a pending activation, when destroy() is called, then no frame handler runs afterwards
- given a rejected activation, when start() rejects, then no activate frame is emitted
- given maxFrameDelta 0, when the engine is constructed, then it throws naming options.maxFrameDelta

**Exit criteria:** Every row of the semantics table for the RAF source is covered by a passing test. The existing engine specs are green. typecheck and lint are green.

###### IEngineServices.onFrame for controllers

**Id:** 1.5

**Description**

Add onFrame to IEngineServices. EngineServices delegates to the engine (setEngine now takes Pick<IEligiusEngine, 'engineRoot' | 'onFrame' | 'currentTimelineUri'>) and tracks the removers it handed out, so dispose() removes them. Calling it after dispose throws like the other lookups.

Add onFrame to createUnavailableServices (throwing). Extend createMockServices with onFrame (vi.fn) and an emitFrame(partial) helper that fills IFrameInfo defaults and calls handlers in phase order. Update engine-factory.ts if the setEngine type requires it.

###### Files

- src/engine-services.ts
- src/engine-factory.ts
- src/test/fixtures/engine-services-factory.ts
- src/test/unit/engine-services.spec.ts
- src/test/unit/engine-factory.spec.ts

###### Tests

- engine-services.spec.ts: given services with an engine, when onFrame is called, then the engine's onFrame receives the handler and its remover is returned
- given services with two frame subscriptions, when dispose() is called, then both removers ran
- given disposed services, when onFrame is called, then it throws 'the engine was destroyed'
- given createUnavailableServices('lint'), when onFrame is called, then it throws naming lint
- engine-factory.spec.ts: given a created engine, when services.onFrame subscribes and the engine plays with a fake scheduler, then the handler receives frames

**Exit criteria:** Services, fixture and lint stub are consistent. Operation and controller specs still compile and pass.

###### Opt-in timeline-frame eventbus event and docs

**Id:** 1.6

**Description**

Add src/eventbus/events/timeline-frame.ts ({name: 'timeline-frame'; args: [frame: IFrameInfo]}). Its JSDoc warns that event actions must not bind to it (they would run 60 times a second). Export it from the events index and run npm run events-metadata.

Add IEngineFactoryOptions.frameEvents (default false). EngineEventbusAdapter takes that flag and only then subscribes to engine.onFrame and broadcasts; the subscription is released in disconnect.

Docs:
- README: new section 'Frame-driven animation' covering onFrame, IFrameInfo, causes, the pause latch and maxFrameDelta.
- CLAUDE.md: the frame clock in the engine section and the @frame alias.
- CHANGELOG: new engine API and the IEligiusEngine.onFrame interface addition.

###### Files

- src/eventbus/events/timeline-frame.ts
- src/eventbus/events/index.ts
- src/adapters/engine-eventbus-adapter.ts
- src/engine-factory.ts
- src/types.ts
- src/test/unit/adapters/engine-eventbus-adapter.spec.ts
- README.md
- CLAUDE.md
- CHANGELOG.md

###### Tests

- engine-eventbus-adapter.spec.ts: given frameEvents false, when the adapter connects, then engine.onFrame is not called
- given frameEvents true, when the engine emits a frame, then the eventbus broadcasts timeline-frame with the frame
- given frameEvents true, when the adapter disconnects, then the frame subscription is removed

**Exit criteria:** npm run metadata succeeds and the event appears in EventMap. All gates are green. Phase 1 is shippable on its own.

#### Action progress, scope action and easing (F2)

**Number:** 2

**Goal**

Progress of any timeline action is available as a pure function of position. Operations know their own action. Easing and interpolation are ready for parameters. Useful alone: host frame handlers can compute progress for a known action.

**Estimate:** 1 day for one developer with an AI assistant

##### Increments

###### getActionProgress and ITimelineAction.progressAt

**Id:** 2.1

**Description**

Add src/action/action-progress.ts with getActionProgress(duration, position, openEnd?):
- end < 0: use openEnd when it is greater than start, otherwise undefined
- start === end: 1 when position >= start, else 0
- otherwise: (p - s)/(e - s) clamped to [0, 1]

Add progressAt(position, openEnd?) to ITimelineAction and to TimelineAction, delegating to the function. Update the mock timeline actions in src/test/fixtures/action-factory.ts. Re-export getActionProgress from src/frame/index.ts so it reaches index.ts and runtime.ts.

###### Files

- src/action/action-progress.ts
- src/action/types.ts
- src/action/timeline-action.ts
- src/frame/index.ts
- src/test/fixtures/action-factory.ts
- src/test/unit/action/action-progress.spec.ts
- src/test/unit/action/timeline-action.spec.ts

###### Tests

- action-progress.spec.ts: given range [2,6), when position is 4, then progress is 0.5
- given range [2,6), when position is 1 or 7, then progress is 0 or 1
- given a zero-length range at 3, when position is 2.9 or 3, then progress is 0 or 1
- given an open-ended range from 2 and openEnd 10, when position is 6, then progress is 0.5
- given an open-ended range without openEnd, when progress is asked, then it is undefined
- timeline-action.spec.ts: given a TimelineAction [0,8), when progressAt(2) is called, then it returns 0.25

**Exit criteria:** Pure tests are green. The ITimelineAction change compiles across all fixtures and specs.

###### IOperationScope.action

**Id:** 2.2

**Description**

Add `action?: IAction` to IOperationScope with JSDoc. Set it in Action._createScopeStack (`action: this`). Add an `action` getter to _pushScope's proxied fields so when and forEach scopes see it. Do not change src/test/differential/reference-interpreter (it is a pinned copy); the differential suite must stay green.

###### Files

- src/operation/types.ts
- src/action/action.ts
- src/test/unit/action/action.spec.ts

###### Tests

- action.spec.ts: given an action whose start operation records this.action, when started, then this.action is the action
- given an operation inside a when block, when executed, then this.action is the owning action
- given an operation inside a forEach loop, when executed, then this.action is the owning action
- given createDefaultScope, when applyOperation runs, then this.action is undefined

**Exit criteria:** Action specs and the differential suite are green.

###### Easings and interpolation

**Id:** 2.3

**Description**

Add src/frame/easing.ts with the TEasingName literal union, an `easings` record (pure math, f(0)=0, f(1)=1) and interpolateParameter(from, to, t, out?). It handles numbers and equal-length number arrays, writes into `out` when given, and throws 'interpolateParameter: from and to must have the same length' on a length mismatch. Export from src/frame/index.ts.

###### Files

- src/frame/easing.ts
- src/frame/index.ts
- src/test/unit/frame/easing.spec.ts

###### Tests

- easing.spec.ts: given every easing, when evaluated at 0 and 1, then it returns 0 and 1
- given easeInOutCubic, when evaluated at 0.5, then it returns 0.5
- given from [0,0] to [2,4] and t 0.5, when interpolated into out, then out is [1,2] and the same array is returned
- given arrays of different length, when interpolated, then it throws naming interpolateParameter

**Exit criteria:** Green. Exports are visible from both entries (checked in 7.1).

#### Targets and declarative parameters (F4)

**Number:** 3

**Goal:** Configuration and the Eligian DSL drive any host object frame by frame with setParameter and animateParameter, are lint-checked, and are proven on LottieController without any canvas.

**Estimate:** 2.5 days for one developer with an AI assistant

##### Increments

###### TargetRegistry with frame-evaluated bindings

**Id:** 3.1

**Description**

Add src/frame/target-registry.ts implementing ITargetRegistry with the API from the design: register, get, find, getElement, bind. Add the IParameterTarget, IProjector and IProjection types and the isParameterTarget and isProjector guards in src/frame/types.ts.

The registry subscribes to frames lazily on the first binding and unsubscribes after the last. Per frame it skips everything unless frame.jump or positionDelta !== 0. For each binding:
- Target missing: skip, and log once per binding.
- action.active false: write the final value only when the timeline URI matches, then drop the binding.
- Otherwise: write the eased, interpolated value (each binding keeps a reused output array for array values).

parameterNames validation happens at first resolve and drops the binding with a did-you-mean error logged once.

Add services.getTargets() (an EngineServices-owned instance cleared on dispose), the throwing stub in createUnavailableServices, and createMockServices support.

###### Files

- src/frame/target-registry.ts
- src/frame/types.ts
- src/frame/index.ts
- src/engine-services.ts
- src/test/fixtures/engine-services-factory.ts
- src/test/unit/frame/target-registry.spec.ts
- src/test/unit/engine-services.spec.ts

###### Tests

- target-registry.spec.ts: given a registered target and an active binding over [0,10), when a frame at 5 is emitted, then setParameter receives the eased midpoint
- given no bindings, when a binding is added and later removed, then onFrame was subscribed once and unsubscribed once
- given a binding whose target is not registered yet, when frames arrive and then the target registers, then writes start on the next frame
- given a binding whose action became inactive at position 12 on the same timeline, when the next frame arrives, then setParameter receives the to value once and the binding is dropped
- given a binding whose action ended by a switch, when the next frame has another timelineUri, then no write happens and the binding is dropped
- given an idle frame with positionDelta 0 and jump false, when emitted, then no write happens
- given two bindings on the same parameter, when a frame arrives, then the later binding's value is written last
- given a target with parameterNames ['a'], when a binding names 'b', then it is dropped and the error suggests 'a'
- given register('x') twice, when the second register runs, then it throws naming x
- given disposed services, when getTargets() is called, then it throws

**Exit criteria:** Green. No module in src/frame imports jquery (checked by the lint node-environment spec).

###### setParameter operation

**Id:** 3.2

**Description**

Add src/operation/set-parameter.ts with ISetParameterOperationData (target, parameter, value; @required, @erased), @category Animation. It resolves the target through this.services.getTargets().get(target) using lookupNamedEntry-style error prefixes, checks isParameterTarget, calls setParameter, and erases its keys. Export it from src/operation/index.ts, run npm run metadata and npm run generate-schema, and add resolving-fields entries if values resolve chains.

###### Files

- src/operation/set-parameter.ts
- src/operation/index.ts
- src/lint/resolving-fields.ts
- src/test/unit/operation/set-parameter.spec.ts

###### Tests

- set-parameter.spec.ts: given a registered target, when setParameter runs with parameter 'speed' and value 2, then target.setParameter('speed', 2) is called and the keys are erased
- given an unknown target, when setParameter runs, then it throws 'setParameter:' with a did-you-mean hint
- given a registered object without setParameter, when setParameter runs, then it throws saying the target is not a parameter target

**Exit criteria:** Metadata, schema and fluent API pick it up (configuration-api spec green). The conformance spec is green.

###### animateParameter operation

**Id:** 3.3

**Description**

Add src/operation/animate-parameter.ts (target, parameter, from, to, easing?: TEasingName; @category Animation). Behaviour:
- Requires this.action to be a timeline action (has progressAt and duration). Otherwise it throws 'animateParameter: only works in the start operations of a timeline action'.
- When the action is no longer active (the start finished after an end), it writes the final value and does not bind.
- Validates numeric or array types and equal lengths.
- Binds with timelineUri from services. EngineServices exposes the current timeline URI to the registry through the engine pick.

Export it, regenerate metadata and schema, and verify the easing literal union appears in metadata so E120 checks it.

###### Files

- src/operation/animate-parameter.ts
- src/operation/index.ts
- src/lint/resolving-fields.ts
- src/test/unit/operation/animate-parameter.spec.ts
- src/test/unit/lint/rules.spec.ts

###### Tests

- animate-parameter.spec.ts: given an active timeline action [0,4) and a registered target, when animateParameter runs and a frame at 1 is emitted, then the target receives from + 0.25*(to-from) for linear
- given an event action scope, when animateParameter runs, then it throws naming animateParameter
- given from [0,0] and to [1], when it runs, then it throws about equal lengths
- given an action that is no longer active, when animateParameter runs, then the final value is written once and nothing is bound
- rules.spec.ts: given easing 'easeInOutQuart', when linted, then E120 lists the allowed easings

**Exit criteria:** Green, including the linter E120 check on easing and the schema containing animate-parameter.json.

###### LottieController as a parameter target

**Id:** 3.4

**Description**

Add an optional `target?: string` as the LAST property of the LottieController data interface (it keeps Eligian's positional order). When it is set, attach registers the controller in services.getTargets() with parameterNames ['progress', 'frame'] and pauses autoplay. setParameter('progress', v) calls goToAndStop(round(v * (totalFrames - 1)), true); setParameter('frame', v) calls goToAndStop(v, true). If the animation item does not exist yet (the dynamic import is still pending), the value is kept and applied after creation. detach unregisters. Regenerate controller metadata.

###### Files

- src/controllers/lottie-controller.ts
- src/test/unit/controllers/LottieController.spec.ts

###### Tests

- LottieController.spec.ts: given target 'intro', when attached, then services.getTargets().get('intro') is the controller
- given an attached controller with totalFrames 101, when setParameter('progress', 0.5) is called, then goToAndStop(50, true) is called
- given a pending lottie import, when setParameter('frame', 10) is called before the item exists, then goToAndStop(10, true) runs once the item is created
- given an attached controller, when detached, then the target is unregistered

**Exit criteria:** Green. Shows that F4 works for a non-canvas, non-WebGL use case.

###### Linter: parameter targets and E320, E321, E330

**Id:** 3.5

**Description**

Lint changes:
- Add ILintOptions.parameterTargets (name to parameter list, or null for any parameters).
- ILintContext.targets is the option keys plus every literal `target` string found in addControllerToElement operation data across the configuration, with unknown parameter lists for those.
- E320: unknown target in setParameter or animateParameter. Only checked when parameterTargets is given or the configuration declares targets.
- E321: unknown parameter when the list is known.
- E330: animateParameter in any list other than timeline start operations, derived from the IOperationList path.

The rules skip chain values and give did-you-mean hints. Add seeded corpus entries and update the CLAUDE.md lint code list.

###### Files

- src/lint/types.ts
- src/lint/rules.ts
- src/lint/lint-configuration.ts
- src/test/unit/lint/rules.spec.ts
- src/test/unit/lint/seeded-corpus.spec.ts
- CLAUDE.md

###### Tests

- rules.spec.ts: given parameterTargets {globe: ['speed']}, when setParameter targets 'glob', then E320 suggests 'globe'
- given parameterTargets {globe: ['speed']}, when animateParameter names 'sped', then E321 suggests 'speed'
- given animateParameter in an event action, when linted, then E330 is reported at its path
- given animateParameter in timeline endOperations, when linted, then E330 is reported
- given target '$operationdata.name', when linted, then no E320 is reported
- given no parameterTargets and no declared targets, when linted, then no E320 is reported

**Exit criteria:** Seeded corpus, resolver parity and the node-environment lint specs are green.

#### CanvasController and host renderers (F3)

**Number:** 4

**Goal**

A host registers a renderer class and a configuration places it on an element. Eligius handles canvas, DPR, resize, off-screen pause, context loss, frames and teardown, for WebGL, WebGL2, 2D or a renderer that makes its own context.

**Estimate:** 3 days for one developer with an AI assistant

##### Increments

###### 'renderers' registration kind

**Id:** 4.1

**Description**

Add 'renderer' to TRegisteredResourceKind and `renderers?: Record<string, TRendererClass>` to IEligiusResourceRegistrations and IImporterResources. checkShape('renderer') requires a class with setup, render and dispose on the prototype. Extend REGISTRATION_KINDS (eligius-resource-importer.ts) and RESOURCE_KINDS (create-importer.ts) so renderer names take part in the unique-name check and are served by import(name).

Add the IRenderer, IRendererContext, ICanvasSize, TCanvasContextType, TCanvasContext and TRendererClass types to src/controllers/types.ts (types only, so the metadata generator is unaffected). Add ILintOptions.customRenderers; lint-importer serves stub classes for them. Update README 'Extending Eligius'.

###### Files

- src/types.ts
- src/importer/registration-shape.ts
- src/importer/eligius-resource-importer.ts
- src/importer/create-importer.ts
- src/controllers/types.ts
- src/lint/types.ts
- src/lint/lint-importer.ts
- src/test/unit/importer/registration-shape.spec.ts
- src/test/unit/importer/eligius-resource-importer.spec.ts
- src/test/unit/importer/create-importer.spec.ts
- README.md

###### Tests

- registration-shape.spec.ts: given a class without render, when checked as renderer, then it reports "has no 'render' method"
- given a plain function, when checked as renderer, then it reports 'must be a renderer class'
- eligius-resource-importer.spec.ts: given renderers {Scene}, when services.createInstance('Scene') is called, then a Scene constructed with the eventbus is returned
- given a renderer and a controller with the same name, when registering, then it throws naming both maps
- create-importer.spec.ts: given renderers {Scene}, when import('Scene') is called, then Scene is returned

**Exit criteria:** Green. npm run check:types passes after a build (the renderer types reference only DOM lib types).

###### CanvasController core: canvas, context, setup and render

**Id:** 4.2

**Description**

Add src/controllers/canvas-controller.ts (the first and only exported class in the file), with the data interface in the declared property order.

init: copy the data and validate contextType.

attach:
1. beginAttach and bump the generation.
2. Create a <canvas class='eligius-canvas'> with inline display:block, width:100% and height:100%, and append it to selectedElement[0].
3. createContext (a protected seam). It calls getContext(type, contextAttributes) except for 'none'; null throws 'CanvasController: could not create a <type> context'.
4. Create the renderer with services.createInstance(renderer) and translate errors.
5. Create an AbortController and await renderer.setup({...}). If the generation changed in the meantime, dispose the renderer and return.
6. Subscribe services.onFrame(frame => render), keep the last frame, and render it once if one arrived during setup.

detach:
- idempotent: bump the generation, abort, unsubscribe, call renderer.dispose in a try, lose the WebGL context only if the controller created it, remove the canvas, call super.detach
- collect errors and rethrow one (or an AggregateError) after everything is released

A render that throws is logged once and stops rendering until the next attach.

Also:
- Export the controller from src/controllers/index.ts.
- Run npm run ctrls-metadata.
- Add the canvas fixture.

###### Files

- src/controllers/canvas-controller.ts
- src/controllers/index.ts
- src/test/fixtures/canvas-factory.ts
- src/test/unit/controllers/CanvasController.spec.ts

###### Tests

- CanvasController.spec.ts: given contextType webgl2, when attached, then a canvas is appended, getContext('webgl2', attrs) is called and renderer.setup receives canvas, context and resolved options
- given contextType '2d', when attached, then setup receives a 2D context
- given contextType 'none', when attached, then getContext is never called and setup receives context null
- given getContext returns null, when attached, then attach rejects naming CanvasController and the context type, and the canvas is removed
- given an unregistered renderer name, when attached, then the rejection names the renderer and CanvasController
- given a pending setup, when a frame is emitted, then render is not called until setup resolves, after which the last frame is rendered once
- given a pending setup, when detach runs, then dispose is called after setup settles and no frame subscription exists
- given an attached controller, when detach runs twice, then dispose, loseContext and canvas removal each happen once
- given renderer.dispose throws, when detached, then the canvas is still removed, the frame subscription removed, and the error rethrown
- given render throws, when two frames arrive, then console.error is called once and render is not called again

**Exit criteria:** Green. npm run metadata produces canvas-controller metadata with the properties in declared order.

###### Resize and device pixel ratio

**Id:** 4.3

**Description**

Measure selectedElement clientWidth and clientHeight. pixelRatio = min(window.devicePixelRatio || 1, maxPixelRatio). Set canvas.width and canvas.height to round(css * pixelRatio). Update the context's size object and call renderer.resize, then re-render the last frame.

Triggers:
- a ResizeObserver on the host element, when the window has one (getWindow seam)
- otherwise the 'timeline-resize' eventbus event through addListener
- matchMedia('(resolution: Ndppx)') change, when available, re-measures and re-registers

Everything is released in detach.

###### Files

- src/controllers/canvas-controller.ts
- src/test/fixtures/observer-factory.ts
- src/test/unit/controllers/CanvasController.spec.ts

###### Tests

- given clientWidth 400, clientHeight 300 and devicePixelRatio 3 with maxPixelRatio 2, when attached, then the canvas is 800x600 and setup receives that size
- given a ResizeObserver, when it reports a new size, then renderer.resize is called and the last frame is rendered again
- given no ResizeObserver, when timeline-resize is broadcast, then the canvas is re-measured
- given an attached controller, when detached, then the ResizeObserver is disconnected and the matchMedia listener removed

**Exit criteria:** Green. No layout reads happen in the per-frame path (spy on clientWidth reads during frames).

###### Off-screen pause and WebGL context loss

**Id:** 4.4

**Description**

Visibility: an IntersectionObserver on the canvas (when available and renderWhenHidden is false). While it is not intersecting, frames are recorded but not rendered. Becoming visible renders the last frame.

Context loss: listen for 'webglcontextlost' (call preventDefault, mark lost, call renderer.contextLost?.()) and 'webglcontextrestored' (call renderer.contextRestored?.(ctx), then render the last frame). Renders are skipped while lost. For 2D and 'none' the listeners are still attached but harmless.

All listeners and observers are removed in detach.

###### Files

- src/controllers/canvas-controller.ts
- src/test/unit/controllers/CanvasController.spec.ts

###### Tests

- given an IntersectionObserver reporting not intersecting, when frames arrive, then render is not called
- given an off-screen canvas, when it becomes visible, then the last frame is rendered once
- given renderWhenHidden true, when attached, then no IntersectionObserver is created
- given a webgl2 canvas, when webglcontextlost fires, then preventDefault and renderer.contextLost are called and later frames are not rendered
- given a lost context, when webglcontextrestored fires, then renderer.contextRestored is awaited and the last frame is rendered
- given an attached controller, when detached, then the context listeners are removed and the IntersectionObserver disconnected

**Exit criteria:** Green.

###### Renderer as a target and linter E340

**Id:** 4.5

**Description**

When `target` is set, attach registers the renderer in services.getTargets() with {element: canvas} after setup resolves, and detach unregisters it. Linter: E340 for a literal `renderer` in addControllerToElement data that is not in customRenderers (only when that option is given). A literal `target` there adds to ILintContext.targets (shared with 3.5). Update the CLAUDE.md controllers list and lint codes.

###### Files

- src/controllers/canvas-controller.ts
- src/lint/rules.ts
- src/lint/lint-configuration.ts
- src/test/unit/controllers/CanvasController.spec.ts
- src/test/unit/lint/rules.spec.ts
- src/test/unit/lint/seeded-corpus.spec.ts
- CLAUDE.md

###### Tests

- CanvasController.spec.ts: given target 'globe', when attached, then getTargets().get('globe') is the renderer and getElement('globe') is the canvas
- given a registered target, when an animateParameter binding is evaluated, then the renderer's setParameter receives values
- rules.spec.ts: given customRenderers ['GlobeScene'], when renderer is 'GlobScene', then E340 suggests 'GlobeScene'
- given no customRenderers, when linted, then no E340 is reported

**Exit criteria**

Green. An end-to-end integration spec (src/test/integration/canvas-parameters.spec.ts) drives an engine with a fake scheduler and a fake renderer through init, start, a seek, a pause and destroy, and checks parameter values and dispose.

#### Asset preloading (F5)

**Number:** 5

**Goal:** Textures, models, shaders data and audio buffers load in init actions with progress events into a per-engine store, so renderer setup and the first frame never wait on the network.

**Estimate:** 1.5 days for one developer with an AI assistant

##### Increments

###### Per-engine AssetStore

**Id:** 5.1

**Description**

Add src/util/asset-store.ts: a Map-backed IAssetStore with get (throws with did-you-mean), has, set, delete and signal. dispose() aborts the signal, calls close() on ImageBitmap values (feature-detected) and clears the map.

Add services.getAssets(), owned by EngineServices and disposed with it. Add the stub to createUnavailableServices and a real store in createMockServices with an `assets` seed option.

###### Files

- src/util/asset-store.ts
- src/engine-services.ts
- src/test/fixtures/engine-services-factory.ts
- src/test/unit/util/asset-store.spec.ts
- src/test/unit/engine-services.spec.ts

###### Tests

- asset-store.spec.ts: given a stored value, when get is called, then it is returned
- given an unknown name, when get is called, then it throws with a did-you-mean hint
- given a stored object with close(), when disposed, then close is called and the signal is aborted
- engine-services.spec.ts: given two engines' services, when one sets an asset, then the other does not see it

**Exit criteria:** Green.

###### preloadAssets operation and asset events

**Id:** 5.2

**Description**

Add src/operation/preload-assets.ts (@category Data, assets @required, concurrency default 4). It loads through a worker pool using fetch(url, {signal: store.signal}). A non-OK response throws 'preloadAssets: <url> failed: <status>'. Types are converted as follows:
- bitmap: createImageBitmap(blob)
- image: an HTMLImageElement with decode()
- blob, arrayBuffer, text, json: the matching Response method

Each result is stored under its name. After each asset it broadcasts asset-load-progress [loaded, total, name], and asset-load-complete [total] at the end.

Add the two event files, export them, run npm run metadata and generate-schema, and document the pattern in the README: preloadAssets, then the CanvasController in the same init action, then setup uploads.

###### Files

- src/operation/preload-assets.ts
- src/operation/index.ts
- src/eventbus/events/asset-load-progress.ts
- src/eventbus/events/asset-load-complete.ts
- src/eventbus/events/index.ts
- src/test/unit/operation/preload-assets.spec.ts
- README.md
- CLAUDE.md

###### Tests

- preload-assets.spec.ts: given three assets and concurrency 2, when run, then at most two fetches are pending at once
- given three assets, when they finish, then asset-load-progress is broadcast with 1/3, 2/3, 3/3 and then asset-load-complete with 3
- given a 404, when run, then it rejects with 'preloadAssets: <url> failed: 404'
- given a bitmap asset, when loaded, then createImageBitmap receives the blob and the store holds its result
- given a json asset, when loaded, then the parsed value is stored
- given the store signal is aborted, when loads are pending, then the operation rejects

**Exit criteria:** Green. The events are in EventMap and the operation is in schema and metadata.

#### DOM elements pinned to projected points (F6)

**Number:** 6

**Goal:** Translated, sanitised HTML labels follow 3D points rendered by a host renderer, at frame rate, without causing a reflow.

**Estimate:** 1.5 days for one developer with an AI assistant

##### Increments

###### PinnedElementController

**Id:** 6.1

**Description**

Add src/controllers/pinned-element-controller.ts with the data interface in the declared order. attach:
- subscribe services.onFrame(..., {phase: 'overlay'})
- resolve the projector lazily per frame through getTargets().find(target) (skip until registered; isProjector check, logged once on mismatch)
- cache the offset of getElement(target) relative to the element's offsetParent (getBoundingClientRect, read only on attach, on ResizeObserver or timeline-resize, and when the target first appears)
- save the inline transform and visibility

Per frame: project into one reused IProjection. Write `translate3d(x + offset + offsetX px, y + ... px, 0)` only when the value rounded to 0.5 px changed. Write visibility hidden or visible only on change when hideWhenOutside.

detach restores the styles and unsubscribes. Export it and regenerate the controller metadata.

###### Files

- src/controllers/pinned-element-controller.ts
- src/controllers/index.ts
- src/test/unit/controllers/PinnedElementController.spec.ts

###### Tests

- PinnedElementController.spec.ts: given a projector returning (100, 50, visible), when an overlay frame arrives, then the element transform is translate3d at the projected point plus offsets
- given the same projection on the next frame, when it arrives, then style is not written again
- given a projection with visible false, when a frame arrives, then visibility is hidden
- given frames arriving, when they are processed, then getBoundingClientRect is not called per frame
- given the target registers after attach, when the next frame arrives, then the element is positioned
- given an attached controller, when detached, then the original inline transform and visibility are restored

**Exit criteria:** Green. Metadata is generated.

###### Composition with LabelController and overlay ordering

**Id:** 6.2

**Description**

Integration-level checks:
- A LabelController and a PinnedElementController on the same element: a language change replaces the sanitised text and keeps the transform.
- Overlay handlers run after a CanvasController renders in the same frame, so the projection uses the camera from that render.

README: section 'Pinned labels' with the recommended CSS (position:absolute; translate(-50%,-100%) anchoring through a wrapper or a class).

###### Files

- src/test/integration/pinned-labels.spec.ts
- README.md

###### Tests

- pinned-labels.spec.ts: given LabelController and PinnedElementController on one element, when language-change is broadcast, then the text changes and the transform is unchanged
- given a CanvasController renderer that updates its camera in render, when a frame arrives, then project is called after render in the same frame

**Exit criteria:** Green.

#### Shaders as named resources (F7), release and Eligian hand-off

**Number:** 7

**Goal:** Shaders live next to the presentation as templates and are checked by the linter. The release is documented, the published-package checks pass, and Eligian has a precise to-do list.

**Estimate:** 1 day for one developer with an AI assistant

##### Increments

###### Shader templates locked by tests, docs and published checks

**Id:** 7.1

**Description**

Tests:
- 'template:shader/x.frag' inside addControllerToElement rendererOptions resolves to the GLSL string (resolver pass at configuration-resolver.ts:915-923) and reaches IRendererContext.options.
- lintConfiguration with templates ['shader/a.frag'] reports E001 for 'template:shader/b.frag' with a did-you-mean hint.

README 'Shaders': the convention of `shader/` names, the note that templates are not sanitised and must only reach the renderer (never set as HTML), and that strings are copied by reference.

Published checks:
- a test:published spec asserting onFrame, getActionProgress, easings, CanvasController and PinnedElementController exist in index and runtime, and that the metadata and lint entries do not load jquery
- npm run check:types

Release: version 4.4.0 in package.json, full CHANGELOG entry (new APIs; breaking interface additions to IEligiusEngine, IEngineServices and ITimelineAction; pause latch), and a CLAUDE.md re-alignment covering the frame section, operations, controllers, events, lint codes and the @frame alias.

###### Files

- src/test/unit/configuration/configuration-resolver.spec.ts
- src/test/unit/lint/lint-configuration.spec.ts
- src/test/published/frame-entries.spec.ts
- README.md
- CHANGELOG.md
- CLAUDE.md
- package.json

###### Tests

- configuration-resolver.spec.ts: given templates {'shader/wave.frag': src}, when rendererOptions.fragmentShader is 'template:shader/wave.frag', then the resolved operation data holds src
- lint-configuration.spec.ts: given templates ['shader/a.frag'], when a configuration references 'template:shader/b.frag', then E001 suggests shader/a.frag
- frame-entries.spec.ts: given the built package, when index and runtime are imported, then onFrame-related exports and the new controllers are present in both

**Exit criteria:** npm run build, test:published and check:types are green, with all gates green.

###### Eligian hand-off document

**Id:** 7.2

**Description**

Write specs/008-frame-animation/eligian-handoff.md (see aot-compiler hand-off precedent in specs/handoff). It covers:
- regenerate the operation registry (setParameter, animateParameter, preloadAssets) and the controller metadata (CanvasController, PinnedElementController, the LottieController `target` property), and give their positional orders
- add a `renderer Name` declaration kind to the `extensions` block that maps to IEligiusResourceRegistrations.renderers
- pass customRenderers and parameterTargets to lintConfiguration (eligius-lint.ts)
- optional DSL sugar for animateParameter inside timeline actions, and a validation that it only appears in start blocks (mirrors E330)
- easing name completion from the metadata literal union
- bump the eligius dependency to 4.4.0

###### Files

- specs/008-frame-animation/eligian-handoff.md

###### Tests

- Not applicable (documentation). Reviewed against the generated metadata files from 7.1.

**Exit criteria:** The document lists every new metadata entry with its parameter order and every Eligian file to touch.

### Risks

- The pause latch (1.3) changes observable behaviour: engine.position after pause() is no longer on the 100 ms grid, and specs or Eligian code that compared against tick values break. Mitigation: a CHANGELOG entry, and the resume path goes through the existing first-position reconcile (eligius-engine.ts:1593).
- Adding required members to IEligiusEngine (onFrame), IEngineServices (onFrame, getTargets, getAssets) and ITimelineAction (progressAt) breaks custom engines passed to createImporter({engines}), hand-written service stubs and mock actions, including in Eligian's tests. Allowed as a minor bump (sole consumer), but every fixture and createUnavailableServices must be updated in the same increment, or typecheck fails.
- Frame and tick order inside one rAF is not defined. animationInterval registers its rAF from a setTimeout, while the clock re-registers from the previous frame, and start operations are not awaited by dispatch. A binding can therefore start one frame (about 16 ms) after its action crosses, and a target registered by an async setup misses frames. Values stay correct because they are computed from position, but the first frame of an action can show the previous value.
- Per-frame cost grows with subscribers and bindings. The 16 ms budget is shared with host rendering. Bindings are skipped when the position is unchanged, and IFrameInfo is reused, but array parameters still need reused output buffers, and hosts that keep IFrameInfo will see it change under them. Documented, and covered by an identity test.
- jsdom has no canvas contexts, WebGL, ResizeObserver, IntersectionObserver or real rAF. Every seam must be injectable (frameScheduler, createContext, getWindow), or the specs become brittle global stubs. Real-browser behaviour, such as Chrome firing webglcontextrestored only after preventDefault, is verified only manually.
- ctrls-metadata-generator takes the first exported class per file and needs a generic type argument. A helper class or a re-exported type placed above the controller breaks `npm run metadata` and the build. Union types such as `[number, number, number] | string` and TCanvasContextType must infer to valid ParameterTypes, or generation exits 1. Verify with 4.2 and 6.1 before writing more code.
- Property order in the CanvasController, PinnedElementController and LottieController data interfaces is Eligian's positional argument order. Reordering later is a silent DSL break.
- VideoPositionSource.getFramePosition reads currentTime, which some browsers update coarsely or which can briefly run ahead of the 'seeked' state. Holding frames during a seek depends on the engine's _seekDepth and on video's internal seeking flag both being accurate.
- A renderer registration kind means Eligian needs a grammar change (`renderer` in extensions) before DSL users can register renderers. Until then, Eligian users cannot use CanvasController without host glue.
- Lazy binding release only happens on evaluated frames. If the clock idles (paused) while an action ends through a scheduled cleanup, the binding and its last value remain until the next frame or engine destroy. Memory stays bounded, but the final write may arrive late.
- Context-loss handling and GPU release (WEBGL_lose_context.loseContext in detach) interact badly with renderers that created their own context (contextType 'none'). The controller must only lose contexts it created, which the specs must check.

### Open decisions

- Pause policy: latch the continuous position into RAF and video sources (chosen; exact pause, engine.position leaves the grid), or snap the paused frame back to the last reported tick (no source change, but a visible backward jump of up to 100 ms for RAF and 250 ms for video).
- Natural end without loop: the 'end' frame holds at duration (chosen, the scene keeps its final image), or reports 0 to match the source's reset position.
- Open-ended actions (end -1): progress against the timeline duration (chosen), or undefined, making animateParameter on such actions an error.
- Binding release: write a final clamped value when the action ends on the same timeline (chosen, like CSS fill 'both'), or leave the last written value untouched.
- Renderer registration: a new 'renderers' importer key with a class shape check (chosen; needs an Eligian `renderer` declaration kind), or a factory function registered under `functions` (works in Eligian today, with a weaker shape check and no distinct lint list).
- Eventbus 'timeline-frame': ship it opt-in through IEngineFactoryOptions.frameEvents (chosen), or drop it and offer only engine.onFrame and services.onFrame, avoiding 60 Hz broadcasts through interceptors and ActionRegistryEventbusListener.
- Frames while a scroll or keyboard timeline is idle: emit every rAF with positionDelta 0 (chosen, lets idle animations run), or only on position change with an opt-in for every frame.
- Shaders: keep `template:` with a `shader/` naming convention (chosen, linted today), or add a dedicated `shaders` key and `shader:` placeholder with shader-specific lint codes.
- A throwing frame handler: unsubscribe and log once (chosen), or keep calling it and rate-limit the logs.
- Defaults: maxFrameDelta 0.1 s, CanvasController maxPixelRatio 2, contextType 'webgl2', preloadAssets concurrency 4.
- Operation names: setParameter and animateParameter with a `target` field (chosen, generic) versus setSceneParam and animateSceneParam from the brief. 'scene' reads as 3D-specific, against the owner's naming rule for F4.
