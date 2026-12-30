# Eligius Testing Guide

Comprehensive documentation for writing and maintaining tests in the Eligius project.

## Table of Contents

1. [Test Suite Overview](#test-suite-overview)
2. [Test Structure & Organization](#test-structure--organization)
3. [Test Fixtures](#test-fixtures)
4. [Mock Patterns](#mock-patterns)
   - [Basic vi.fn() Usage](#basic-vifn-usage)
   - [Inline Mock Objects](#inline-mock-objects)
   - [Mocking for Operations](#mocking-for-operations)
   - [Mocking Globals (window, document, fetch, timers)](#mocking-globals-window-document-fetch-timers)
   - [Module Mocking with vi.mock()](#module-mocking-with-vimock)
   - [Advanced: vi.hoisted() Pattern](#advanced-vihoisted-pattern)
   - [Native media elements (HTMLMediaElement) in jsdom](#native-media-elements-htmlmediaelement-in-jsdom)
   - [GSAP](#gsap)
   - [Display frames (frame scheduler)](#display-frames-frame-scheduler)
   - [Canvas, renderers and observers](#canvas-renderers-and-observers)
5. [Timer Mocking](#timer-mocking)
   - [Using Fake Timers](#using-fake-timers)
   - [Timer API Reference](#timer-api-reference)
   - [Common Patterns](#common-patterns)
   - [Why Use advanceTimersByTimeAsync?](#why-use-advancetimersbyasync)
6. [Test Context Patterns](#test-context-patterns)
7. [Assertion Patterns](#assertion-patterns)
8. [Integration vs Unit Tests](#integration-vs-unit-tests)
9. [Helper Utilities](#helper-utilities)
10. [Best Practices](#best-practices)
11. [Running Tests](#running-tests)
    - [Test Pool & Performance](#test-pool--performance)
12. [Common Testing Patterns by Feature](#common-testing-patterns-by-feature)

---

## Test Suite Overview

The Eligius project uses **Vitest 5** as its testing framework with **jsdom** for browser API simulation.

**Test Statistics:**
- ~148 test files
- ~1100 tests
- 90% coverage requirement
- Full run ≈ 8–9s locally

**Key Configuration** (`src/vitest.config.ts`):
- Environment: jsdom (every spec gets a real `window`/`document` — never create your own `JSDOM`)
- Pool: `vmThreads` — jsdom is created once per worker, each spec file still gets a fresh window (see [Test Pool & Performance](#test-pool--performance))
- Setup file: `src/test/setup.ts`
- Automatic cleanup between tests: `clearMocks`, `restoreMocks`, `unstubGlobals`, `unstubEnvs`

---

## Test Structure & Organization

### Directory Structure

```
src/test/
├── setup.ts                          # Global test setup (mock lottie-web, etc.)
├── fixtures/                         # Reusable test factories and mocks
│   ├── action-factory.ts             # Mock action factory
│   ├── canvas-factory.ts             # Fake canvas contexts, context events, element sizes, recording renderers
│   ├── eventbus-factory.ts           # Mock eventbus factory
│   ├── jquery-factory.ts             # Mock jQuery element factory
│   ├── playback-factory.ts           # Eventbus, services and a mutable playback state for the player controls
│   ├── observer-factory.ts           # ResizeObserver, IntersectionObserver and matchMedia fakes
│   └── position-source-factory.ts    # Manual, seekable position source for engines constructed directly
├── unit/                             # Unit tests (isolated component testing)
│   ├── action/
│   ├── configuration/
│   ├── controllers/
│   ├── eventbus/
│   ├── importer/
│   ├── operation/                    # ~92 operation tests
│   ├── performance/
│   ├── timelineproviders/
│   └── util/
└── integration/                      # Integration tests (multi-component workflows)
    ├── create-language-selector.spec.ts
    ├── end-in-correct-order.spec.ts
    ├── for-each-loop.spec.ts
    ├── re-use-image-action.spec.ts
    └── when-construction.spec.ts
```

### File Naming Convention

- Test files: `{feature-name}.spec.ts`
- Match source file structure: `src/operation/add-class.ts` → `src/test/unit/operation/add-class.spec.ts`

---

## Test Fixtures

All fixtures are in `src/test/fixtures/`. Use these instead of creating inline mocks.

### action-factory.ts

Creates mock action objects for testing controllers.

```typescript
import {createMockAction} from '../../fixtures/action-factory.ts';

const action = createMockAction('MyAction');

// Action has vi.fn() methods that track calls
action.start({data: 'value'});

expect(action.name).toBe('MyAction');
expect(action.startOperationData).toEqual({data: 'value'});
expect(action.start).toHaveBeenCalledWith({data: 'value'});
```

**Properties:**
- `name` - Action name string
- `startOperationData` - Tracks data passed to `start()`
- `endOperationData` - Tracks data passed to `end()`
- `start()` - vi.fn() returning Promise.resolve(operationData)
- `end()` - vi.fn() returning Promise.resolve(operationData)

`createMockTimelineAction(duration?, name?, timelineUri?)` is the double for an `ITimelineAction`. It has no operations, but follows the real rules for `active`, `runId` and `addRunCleanup`:

```typescript
import {createMockTimelineAction} from '@test/fixtures/action-factory.ts';

const action = createMockTimelineAction({start: 2, end: 6}, 'intro');
const cleanup = vi.fn();

void action.start(); // active, runId 1
action.addRunCleanup(action.runId, cleanup); // kept for run 1
void action.end(); // inactive; cleanup has run when end() returns

expect(cleanup).toHaveBeenCalledTimes(1);
```

- `start()` on an inactive action sets `active` and increments `runId` synchronously; `end()` on an active action clears `active`. Both are no-ops otherwise, and both are `vi.fn()` mocks that resolve with the operation data they receive.
- `end()` calls the cleanups of the run synchronously, once, last registered first. A cleanup added for a run that is over (another `runId`, or an inactive action) runs at once. The returned remover drops a cleanup that has not run. A throwing cleanup is logged with `console.error` and the others still run.
- `addRunCleanup` is a `vi.fn()` too, so a spec can assert what was registered: `expect(action.addRunCleanup).toHaveBeenCalledWith(1, expect.any(Function))`.

### eventbus-factory.ts

Creates a functional mock eventbus with call tracking.

```typescript
import {createMockEventbus, getEventListenerCount} from '../../fixtures/eventbus-factory.ts';

const mockEventbus = createMockEventbus();

// Register handler
const handler = vi.fn();
mockEventbus.on('my-event', handler);

// Broadcast triggers registered handlers
mockEventbus.broadcast('my-event', [42]);

// Verify
expect(handler).toHaveBeenCalledWith(42);
expect(mockEventbus.broadcast).toHaveBeenCalledWith('my-event', [42]);

// Check listener count
expect(getEventListenerCount(mockEventbus, 'my-event')).toBe(1);
```

**Key Features:**
- All methods wrapped with `vi.fn()` for call verification
- Actually invokes registered handlers (not just tracking)
- Supports topics, interceptors, and event listeners
- `clear()` method for cleanup

### jquery-factory.ts

Creates mock jQuery elements implementing the chainable API.

```typescript
import {createMockJQueryElement, createMockJQuery} from '../../fixtures/jquery-factory.ts';

// Single element
const element = createMockJQueryElement();
element.addClass('active').css({color: 'red'});

expect(element.hasClass('active')).toBe(true);
expect(element.getCssProperties()).toEqual({color: 'red'});

// jQuery function
const $ = createMockJQuery();
const result = $('#selector');
```

**Supported Methods:**
- Class: `addClass`, `removeClass`, `toggleClass`, `hasClass`
- Content: `html`, `text`, `append`, `prepend`, `empty`
- Attributes: `attr`, `removeAttr`, `data`
- CSS: `css`, `width`, `height`, `show`, `hide`
- Events: `on`, `off`, `trigger`, `click`, `mouseup`, `mousedown`
- Traversal: `find`, `parent`, `children`, `eq`, `first`, `last`

**Test Helpers:**
- `getClassName()` - Get current class string
- `getListeners(event)` - Get handlers for event
- `getAttributes()` - Get all attributes
- `getCssProperties()` - Get all CSS properties

### position-source-factory.ts

A seekable position source driven by the test, for specs that construct `EligiusEngine` directly (one source per timeline through `timelineProvidersByUri`), so every transport interleaving is explicit.

```typescript
import {
  createManualPositionSource,
  type ManualSource,
} from '@test/fixtures/position-source-factory.ts';

const source: ManualSource = createManualPositionSource(60); // duration 60 s
const engine = new EligiusEngine(configuration, new Eventbus(), {animation: {positionSource: source}} as any, localeManager, {main: {positionSource: source}});
await engine.init();
await engine.start(); // activate() emits the current position

source.report(20); // moves the source and emits 20 while it is active
```

- `activate()` emits the current position, then calls the `onActivated` callbacks; `seek(position)` moves the source and emits while active; `suspend()` keeps the position; `deactivate()` resets it to 0 without emitting.
- `report(position)` while suspended or inactive only moves the position, which emulates a clocked source that latches the exact paused time in `suspend()` (wrap the `suspend` mock implementation and call `report` after it).
- `onBoundaryReached` stores nothing; take the engine's callback from `vi.mocked(source.onBoundaryReached).mock.calls[0][0]` to emit `'end'` or `'start'` by hand.
- Every method is a `vi.fn`, so tests can replace `seek` or `activate` with deferred promises.

See `src/test/unit/eligius-engine-transport.spec.ts` and `src/test/unit/eligius-engine-routes.spec.ts`.

---

## Mock Patterns

### Basic vi.fn() Usage

```typescript
// Simple mock
const mockFn = vi.fn();
mockFn('arg');
expect(mockFn).toHaveBeenCalledWith('arg');

// With implementation
const mockAdd = vi.fn((a, b) => a + b);
expect(mockAdd(2, 3)).toBe(5);

// With return value
const mockGet = vi.fn().mockReturnValue({id: 1});

// With promise
const mockAsync = vi.fn().mockResolvedValue({success: true});
```

### Inline Mock Objects

For simple cases where fixtures are overkill:

```typescript
// Mock element with specific method
function createMockElement() {
  return {
    animate: vi.fn((props, duration, easing, callback) => {
      if (typeof callback === 'function') callback();
    }),
  };
}

// Mock eventbus with callback behavior
function createMockEventbusWithCallback(callback: Function) {
  return {
    broadcast: vi.fn((eventName, args) => {
      args[0](callback); // Invoke first arg as callback
    }),
  };
}
```

### Mocking for Operations

Operations often need elements with specific methods:

```typescript
// For addClass operation
const mockElement = {
  addClass: vi.fn(),
};

// For animate operation
const mockElement = {
  animate: vi.fn((props, duration, easing, callback) => {
    if (typeof easing === 'function') easing();
    else if (callback) callback();
  }),
};

// For select-element operation
function createMockElement(selectedElement: any) {
  return {
    find: vi.fn().mockReturnValue(selectedElement),
  };
}
```

### Mocking Globals (window, document, fetch, timers)

The jsdom environment already provides `window`, `document`, `history`, `location`, `fetch`, timers, etc. Mock them with **`vi.stubGlobal`** — never by assigning to `global`/`globalThis`/`window`.

```typescript
// GOOD: stubbed for this test only, restored automatically (`unstubGlobals: true`)
vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok: true, json: async () => ({})}));
vi.stubGlobal('cancelAnimationFrame', () => {});
vi.stubGlobal('history', {state: null, pushState: vi.fn(), replaceState: vi.fn()});
vi.stubGlobal('pageXOffset', 150);

// BAD: throws under Vitest 5
(global as any).document = new JSDOM('...').window.document;
global.history = {pushState: vi.fn()};
delete (window as any).location;
```

**Why the assignment form breaks (Vitest 5):** assignments to `globalThis`/`window` properties are now propagated to the underlying jsdom `Window`. `document`, `history` and `location` are getter-only there, so the assignment throws `TypeError: Cannot set property document of [object Window] which has only a getter`. `vi.stubGlobal` uses `Object.defineProperty` and bypasses this.

Rules of thumb:

- **Stub inside `test`/`beforeEach`, not at `describe` level.** Stubs are removed after every test, so a describe-level stub only survives the first test.
- **No manual save/restore.** `unstubGlobals: true` and `restoreMocks: true` restore everything; drop `afterEach(() => { global.x = original })` plumbing.
- **Don't build a private `JSDOM`.** Use the environment's `document`; reset `document.body.innerHTML = ''` in `beforeEach` to isolate tests. This also keeps jQuery and the test on the same document.
- **Writable jsdom props can be assigned directly** (`window.scrollTo = vi.fn()`, `window.innerHeight = 800`) — but prefer `vi.stubGlobal` so they're restored.
- **Prototype getters:** spy on the accessor, e.g. `vi.spyOn(document, 'documentElement', 'get').mockReturnValue(el)`.
- **`window.location` cannot be replaced or deleted** (non-configurable on the jsdom window under the `vmThreads` pool). Set the URL through the real History API instead:

```typescript
// Capture before any test stubs `history`
const realHistory = window.history;
const setUrl = (url: string) => realHistory.replaceState(null, '', url);

beforeEach(() => {
  setUrl('/#/nav1');          // location.href / .hash now reflect this
  setUrl('/?test=true');      // location.search === '?test=true'
});
```

Reference specs: `unit/operation/get-scroll-position.spec.ts`, `unit/operation/get-query-params.spec.ts`, `integration/route-history.spec.ts`, `unit/operation/http-post.spec.ts`.

### Module Mocking with vi.mock()

Use `vi.mock()` to replace entire modules:

```typescript
// Basic module mock
vi.mock('some-module', () => ({
  someFunction: vi.fn().mockReturnValue('mocked'),
}));

// Mock with default export
vi.mock('hotkeys-js', () => ({
  default: vi.fn(),
}));
```

**Important**: `vi.mock()` is hoisted to the top of the file. This means:
- It runs before any imports
- It cannot access variables defined in the test file
- See "Advanced: vi.hoisted() Pattern" for sharing state with mocks

### Advanced: vi.hoisted() Pattern

When mocking modules that need shared state with tests, use `vi.hoisted()`. This pattern is essential for mocking libraries like hotkeys-js where you need to:
- Track handlers registered by the code under test
- Trigger those handlers from tests
- Reset mock state between tests

**The Problem:**
```typescript
// ❌ This DOESN'T work - records is not initialised yet inside vi.mock
const records: Array<{key: string; method: (event: KeyboardEvent) => void}> = [];

vi.mock('hotkeys-js', () => ({
  default: (key: string, method: (event: KeyboardEvent) => void) => {
    records.push({key, method}); // records is not available here!
  },
}));
```

**The Solution with vi.hoisted():**
```typescript
// ✓ This WORKS - vi.hoisted() runs before vi.mock() hoisting
const mocks = vi.hoisted(() => {
  // Define all mock state here - this runs BEFORE imports and vi.mock
  const records: Array<{key: string; method: (event: KeyboardEvent) => void}> = [];

  return {
    records,
    // Helper to trigger registered handlers from tests
    simulateKeyPress: (key: string) => {
      const event = {key, preventDefault: vi.fn()} as unknown as KeyboardEvent;
      for (const record of [...records]) {
        if (record.key === key) {
          record.method(event);
        }
      }
      return event;
    },
    handlerCount: () => records.length,
    // Reset function for beforeEach
    reset: () => {
      records.length = 0;
    },
  };
});

// Now vi.mock can access mocks.records
vi.mock('hotkeys-js', () => {
  const hotkeys = vi.fn(
    (keys: string, method: (event: KeyboardEvent) => void) => {
      for (const key of keys.split(',').map(k => k.trim())) {
        mocks.records.push({key, method});
      }
    }
  );
  return {default: hotkeys};
});

// In tests, use the helpers:
describe('KeyboardStepSource', () => {
  beforeEach(() => {
    mocks.reset();
  });

  test('given an active source, when the next key is pressed, then the position advances', async () => {
    const source = new KeyboardStepSource({
      duration: 60,
      verticalMode: 'disabled',
      stepSize: 5,
    });
    await source.init();
    await source.activate();

    mocks.simulateKeyPress('right');

    expect(source.getPosition()).toBe(5);
  });
});
```

The real spec, `src/test/unit/timelineproviders/position-sources/keyboard-step-source.spec.ts`, models hotkeys-js scopes, elements and `unbind` the same way.

**When to use vi.hoisted():**
- Mocking libraries that use callbacks (hotkeys-js, lottie-web)
- When mock state needs to be shared between vi.mock and tests
- When you need to reset mocks between tests
- When the mocked module registers event handlers

**Key points:**
- `vi.hoisted()` callback runs before all imports
- Return an object with all mock state and helpers
- Use getter functions when the mock instance is replaced per test
- Always provide reset functions for `beforeEach`

### Native media elements (HTMLMediaElement) in jsdom

`VideoPositionSource` drives a real `<video>` element, so its spec mocks no library. jsdom (see the version in `package.json`) only stubs the media element:

- `play()`, `pause()` and `load()` log "Not implemented: HTMLMediaElement's play() method" through jsdom's virtual console (vitest forwards it to `console.error`) and return `undefined`; `play()` returns no promise. `canPlayType()` returns `''`.
- `readyState`, `networkState` and `currentTime` are plain values starting at 0 (`currentTime` is assignable and does not seek); `duration` is `NaN`; `seekable`, `buffered` and `played` are empty; there is no `error` property at all.
- No media event ever fires by itself (`canplay`, `playing`, `timeupdate`, `seeked`, `ended`, `error`, ...), and `<source>` children never load.

Use `src/test/fixtures/video-element-factory.ts`:

```typescript
import {
  emitMediaEvent,
  getSourceElements,
  getVideoElement,
  type IMediaElementStubs,
  installMediaElementStubs,
  makeReady,
  setMediaProperty,
  trackEventListeners,
} from '@test/fixtures/video-element-factory.ts';

let media: IMediaElementStubs;
beforeEach(() => {
  // play resolves, pause/load do nothing, canPlayType returns 'maybe';
  // restoreMocks restores the prototype after each test
  media = installMediaElementStubs();
  document.body.innerHTML = '<div id="video-container"></div>';
});

test('given a pending init, when the last source fails, then init() rejects', async () => {
  const source = new VideoPositionSource({selector: '#video-container', sources});
  const pending = source.init();
  const video = getVideoElement();

  // error does not bubble; dispatch it where the browser would
  emitMediaEvent(getSourceElements(video).at(-1)!, 'error');

  await expect(pending).rejects.toThrow(/none of the sources could be played/);
});
```

- `makeReady(video, {duration})` defines `readyState`, `networkState`, `duration` and `seekable`, then dispatches `canplay`.
- `setMediaProperty(video, name, value)` defines read-only members (`duration`, `readyState`, `networkState`, `error`, `currentTime`, `seekable`) per element with `Object.defineProperty`, shadowing the prototype getter.
- `trackEventListeners()` spies on `EventTarget.prototype.addEventListener`/`removeEventListener` (calling through); `activeOn(target)` lists the listeners still registered, to prove nothing leaks.
- Install the stubs in every describe that creates an element, including tests that only call `destroy()`, so no "Not implemented" line reaches the output. Do not stub the prototype globally in `src/test/setup.ts`: it would hide jsdom gaps from other specs.

See `src/test/unit/timelineproviders/position-sources/video-position-source.spec.ts` for the full set.

### GSAP

Specs of tween code run against the real `gsap` package (a devDependency) under jsdom. No ticker is needed: a paused timeline renders synchronously on `totalTime()`. Do not mock `gsap` in `src/test/setup.ts`. Only specs about a missing or still loading GSAP mock the import, in files of their own (`src/test/unit/operation/load-gsap-missing.spec.ts`, `src/test/integration/gsap-missing.spec.ts`). The four DOM-free specs and `src/test/published/optional-gsap.spec.ts` mock `gsap` to throw.

Fixtures:

- `gsap-factory.ts`: `createRecordingTweenLayer()` records what the tween registry asks of a layer. `createFakeFlip()` stands in for GSAP's Flip plugin, which needs layout: it records what the elements looked like (class, inline style, text, parent, connected) at every `getState` and `from` call, and `from` returns an animation that records `progress` and `kill` and only completes when the code under test finishes it. `createStubJumpEngine(roots)` is an engine for the Flip recipe that emits `jumpStart`, `jumpEnd` and `destroyed` and delivers frames when the spec says so.
- `gsap-example-configurations.ts`: the configurations the README shows. Keep both equal; `src/test/unit/lint/gsap-examples.spec.ts` lints and validates them.
- `tween-engine-factory.ts`: `createTweenConfiguration()` and a harness for real engines with `tween` and `runChoreography` actions (`src/test/integration/gsap-tween.spec.ts`, `gsap-choreography.spec.ts`, `gsap-tween-path-independence.spec.ts`; `GSAP_PATH_RUNS` and `GSAP_PATH_SEED` override that property test and the one in `src/test/unit/util/gsap/choreography-path-independence.spec.ts`).

The Flip recipe (`src/recipes/gsap/flip-jumps.ts`) is tested with the fake Flip, against the stub engine in unit specs and against factory-built engines with the manual frame scheduler in `src/test/integration/gsap-flip-jumps.spec.ts`. `flip-inline-styles.spec.ts` runs it with the real Flip under jsdom, for the inline styles only. What a real flip looks like is for the browser checklist.

Leak check: `gsap.globalTimeline.getChildren()` is empty after an action ended and after the engine was destroyed.

jsdom limits: computed transforms are not matrices, so a tween on an element with an authored inline `transform` can do nothing, unless it is written as `matrix(...)`. Leave such cases to the browser checklist (`specs/010-gsap-integration/browser-checklist.md`). jsdom shortens `translate(25px, 0px)` to `translate(25px)`, and a reverted element can keep an empty `style=""`.

### Display frames (frame scheduler)

Code that draws at display rate (the `FrameClock` in `src/util/frame-clock.ts`, and the engine frame API built on it) takes its animation frames from an `IFrameScheduler` (`requestFrame`/`cancelFrame`) instead of calling `requestAnimationFrame` itself. Pass a manual scheduler from `src/test/fixtures/frame-scheduler-factory.ts`, so no global is stubbed and every frame runs exactly when the test says:

```typescript
import {
  createFrameRecorder,
  createManualFrameScheduler,
} from '@test/fixtures/frame-scheduler-factory.ts';

const manual = createManualFrameScheduler();
const clock = new FrameClock(host, manual.scheduler, {maxFrameDelta: 0.1});
const recorder = createFrameRecorder();
clock.subscribe(recorder.handler);

// nothing plays, so the subscriber gets one frame showing the resting position
manual.flush(1000); // runs the callbacks queued before this call, at time 1000

expect(recorder.frames).toHaveLength(1);
expect(recorder.frames[0]).toMatchObject({cause: 'subscribe', deltaTime: 0});
expect(manual.pending()).toBe(0);
```

- `flush(time)` runs every callback queued before the call with `time` as the frame timestamp and returns how many ran; callbacks queued during the flush wait for the next one. `pending()` counts the queued callbacks, `cancelled` lists the handles passed to `cancelFrame`.
- The engine reuses one `IFrameInfo` object for every frame, so never keep the frame a handler received. `createFrameRecorder()` returns a `handler` that copies each frame into `frames` (without `progress`, which reads the live position).
- Do not stub `requestAnimationFrame` with `vi.stubGlobal` for frame specs; the manual scheduler replaces it.

See `src/test/unit/util/frame-clock.spec.ts` for the full set.

**Frame-driven controllers and operations** subscribe through `services.onFrame` (directly or with `BaseController.addFrameListener`). They need no clock and no scheduler: `createMockServices()` from `src/test/fixtures/engine-services-factory.ts` stores every `onFrame` handler per phase, and its `emitFrame(partial)` helper delivers one frame to them:

```typescript
import {createMockServices} from '@test/fixtures/engine-services-factory.ts';

const services = createMockServices();
controller.attach(eventbus, services); // calls addFrameListener(services, ...)

const frame = services.emitFrame({
  position: 4,
  positionDelta: 0.016,
  progress: name => (name === 'Intro' ? 0.5 : undefined),
});

expect(frame.position).toBe(4); // emitFrame returns the delivered frame
expect(services.requestFrame).not.toHaveBeenCalled();
```

- Defaults for the fields you leave out: `time`, `position`, `deltaTime`, `positionDelta` and `duration` 0, `playing` true, `cause` `'frame'`, `jump` false, `timelineUri` the `currentTimelineUri` option (`'timeline'`), and a `progress` that returns `undefined`.
- Phases run like the engine's: every `update` handler, then `render`, then `overlay`, each in subscription order. A handler removed during a frame is skipped.
- `onlyOnChange` is emulated: such a handler that already received a frame skips a `'frame'` frame whose `positionDelta` is 0. Labelled causes (`'pause'`, `'seek'`, ...) always reach it.
- `requestFrame` only records calls (it is a `vi.fn`); no frame follows. Call `emitFrame` yourself to play the `'invalidate'` frame the engine would deliver.
- `getParameterRegistry()` returns one real `ParameterRegistry` per mock, subscribed through the `onFrame` mock, so `emitFrame` drives its bindings (`register` a target, `bind` with `createMockTimelineAction` from `action-factory.ts`, then emit a frame with a `positionDelta` and a `duration`). The `currentTimelineUri` option (default `'timeline'`) is what the registry records for each binding and the default `timelineUri` of `emitFrame`.
- `getRoutes()` returns the `routes` option (default an empty list; pass frozen `IResolvedRoute` objects). `getCurrentRoute()` returns the `currentRoute` option (default `undefined`); change it mid-spec with `services.getCurrentRoute.mockReturnValue(route)` (a controller that follows `timeline-route-change` reads it again, so set it before broadcasting). `getRouteHref(name)` returns the `routeHashPrefix` option (default `'#/'`) plus the name, without checking it. `navigateToRoute` only records calls (it is a `vi.fn` returning `undefined`); it neither checks the name nor navigates, so assert on its calls, for example `expect(services.navigateToRoute).toHaveBeenCalledWith('appendix', {history: 'push'})`.
- `getPosition()` returns the `position` option (default 0) until the first `emitFrame`, which sets it to the position of the delivered frame before the handlers run (0 when you leave `position` out). The helper `services.dispose()` runs the `onDispose` callbacks once, in registration order, and logs one that throws; unlike the real services, the mock keeps answering afterwards.

Do not hand-roll an `onFrame` mock or wire a real engine to test a controller's frame handler; `emitFrame` already follows the engine's ordering and change filter.

### Canvas, renderers and observers

jsdom has no canvas implementation (`getContext` logs "Not implemented" and returns `null`), no WebGL, no layout (`clientWidth` and `clientHeight` are 0), never fires context loss events, and has no `ResizeObserver`, `IntersectionObserver` or `matchMedia`. Two fixtures fill those gaps for code that owns a canvas and drives a host renderer.

`src/test/fixtures/canvas-factory.ts`:

```typescript
import {
  createRecordingRendererClass,
  fireContextLost,
  installFakeContexts,
  setElementSize,
} from '@test/fixtures/canvas-factory.ts';

const contexts = installFakeContexts(); // restoreMocks restores getContext
const canvas = document.createElement('canvas');
setElementSize(canvas, 400, 300); // clientWidth 400, clientHeight 300

const gl = canvas.getContext('webgl2'); // the same fake on every call
contexts.failNext('webgl2'); // the next getContext('webgl2') returns null

canvas.addEventListener('webglcontextlost', e => e.preventDefault());
expect(fireContextLost(canvas, 'webgl2').defaultPrevented).toBe(true);

const Renderer = createRecordingRendererClass({anchors: {ISS: [5, 6]}});
const importer = new EligiusResourceImporter({renderers: {Globe: Renderer}});
// ... attach, emit frames ...
const renderer = Renderer.instances[0];
expect(Renderer.calls.map(call => call.method)).toEqual(['setup', 'render']);
renderer.spies.render.mockImplementation(() => {
  throw new Error('boom');
});
```

- `installFakeContexts()` spies on `HTMLCanvasElement.prototype.getContext` and returns `{getContextSpy, contextFor(canvas, type?), failNext(type)}`. There is one recording fake per (canvas, type); unknown types return `null`.
  - The `'2d'` fake has `vi.fn` `clearRect`, `fillRect`, `drawImage` and `setTransform`.
  - The `'webgl'` and `'webgl2'` fakes have `vi.fn` `viewport`, `clear`, `drawArrays` and `isContextLost`. `getExtension('WEBGL_lose_context')` returns the context's one `{loseContext, restoreContext}` spy object (also `loseContextExtension`); `loseContext()` makes `isContextLost()` return `true` until `restoreContext()`. It dispatches no event: call `fireContextLost` yourself.
  - Every fake records `canvas` and the `attributes` passed to `getContext`.
- `fireContextLost(canvas, type)` and `fireContextRestored(canvas, type)` dispatch a cancelable `'webglcontextlost'`/`'webglcontextrestored'` event (`'contextlost'`/`'contextrestored'` for `'2d'`) and return it, so you can assert `defaultPrevented`.
- `setElementSize(element, width, height)` defines own, configurable `clientWidth`/`clientHeight` getters. Call it again to resize; `vi.spyOn(element, 'clientWidth', 'get')` counts layout reads.
- `createRecordingRendererClass(options?)` returns a new class per call. Its `setup`, `render`, `dispose`, `resize`, `setParameter`, `project`, `contextLost` and `contextRestored` are prototype methods, because registration checks the prototype (`vi.fn` instance fields would be rejected). Each appends `{method, renderer, args}` to the class's shared, ordered `calls` log and delegates to the instance's `spies`; change behaviour through those spies. `instances` lists every instance, and each keeps the `eventbus` it was constructed with. Options:
  - `contextType`, `contextAttributes`, `continuous`, `parameterNames`: set on each instance, absent when left out;
  - `deferredSetup: true`: every `setup` returns a new pending promise, exposed as `instance.setupDeferred` (`{promise, resolve(), reject(reason)}`);
  - `omit: [...]`: deletes those optional hooks from the prototype;
  - `projector(anchor, out)`: answers `project`. Default: writes `{x: 0, y: 0, visible: true}` and returns `true`. With `anchors: {ISS: [5, 6]}` a known name writes its point and any other name returns `false`.

`src/test/fixtures/observer-factory.ts` installs every fake with `vi.stubGlobal`, so `unstubGlobals` removes it after each test. Under the `vmThreads` pool `document.defaultView` is the global object, so code that reads constructors from `element.ownerDocument.defaultView` sees the fakes (the fixture spec locks that):

```typescript
import {
  stubIntersectionObserver,
  stubMatchMedia,
  stubResizeObserver,
} from '@test/fixtures/observer-factory.ts';

const resize = stubResizeObserver();
const intersection = stubIntersectionObserver();
const media = stubMatchMedia(); // devicePixelRatio 1

setElementSize(canvas, 500, 250);
resize.trigger(canvas, {width: 500, height: 250});
intersection.setIntersecting(canvas, false);
media.setPixelRatio(2); // fires 'change' on '(resolution: 1dppx)'

expect(resize.instances[0].disconnect).toHaveBeenCalled();
expect(media.queries().every(query => query.listeners().length === 0)).toBe(true);
```

- `stubResizeObserver()` returns `{instances, trigger(target, {width, height})}`. `observe`, `unobserve` and `disconnect` are spies that also track `targets`. Nothing is reported on `observe`; `trigger` calls the callback of every observer that still observes `target` with one entry carrying `contentRect` (and box sizes), and returns how many it called. It does not change `clientWidth`: pair it with `setElementSize`.
- `stubIntersectionObserver()` returns `{instances, setIntersecting(target, boolean)}`, which reports `isIntersecting` and an `intersectionRatio` of 1 or 0 the same way.
- `stubMatchMedia({pixelRatio?})` stubs `devicePixelRatio` (default 1) and `matchMedia`, which returns one `MediaQueryList` fake per query string. Only `(resolution: Ndppx)` queries match, when N is the current ratio. `addEventListener` and `removeEventListener` are spies; `listeners()` lists the change listeners registered now. `queries()` lists every query list created. `setPixelRatio(n)` stubs `devicePixelRatio` and fires `'change'` on each existing resolution query whose `matches` flips (the old ratio's, and the new ratio's when it already existed); listeners added during that change are not fired.

See `src/test/unit/fixtures/canvas-observer-fixtures.spec.ts` for the full set.

---

## Timer Mocking

### Using Fake Timers

When testing code that uses `setTimeout`, `setInterval`, or other timer APIs, use Vitest's fake timers for deterministic tests.

**The Problem with Real Timers:**
```typescript
// ❌ Flaky - race conditions, slow, unpredictable
test('should handle timeout', async () => {
  const provider = new MyProvider();
  provider.init();

  // This is unreliable - the real setTimeout may not fire in time
  await new Promise(resolve => setTimeout(resolve, 10));

  expect(provider.isReady).toBe(true);
});
```

**The Solution with Fake Timers:**
```typescript
// ✓ Deterministic - precise control over time
describe('MyProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('should handle timeout', async () => {
    const provider = new MyProvider();
    const initPromise = provider.init();

    // Advance time precisely
    await vi.advanceTimersByTimeAsync(1);

    // Now the setTimeout(0) has fired
    expect(provider.isReady).toBe(true);

    await initPromise;
  });
});
```

### Timer API Reference

```typescript
// Enable fake timers
vi.useFakeTimers();

// Restore real timers
vi.useRealTimers();

// Advance all timers by specified milliseconds
vi.advanceTimersByTime(100);

// Async version - also flushes promises
await vi.advanceTimersByTimeAsync(100);

// Run all pending timers
vi.runAllTimers();

// Run only currently pending timers (not ones scheduled by those)
vi.runOnlyPendingTimers();

// Get current fake time
vi.getMockedSystemTime();

// Set specific time
vi.setSystemTime(new Date('2024-01-01'));
```

### Common Patterns

**Pattern 1: Initialize provider with async ready callback**

```typescript
async function initProvider(provider: MyProvider): Promise<void> {
  const initPromise = provider.init();
  // Advance timers to fire setTimeout(0) in the implementation
  await vi.advanceTimersByTimeAsync(1);
  // Trigger any events needed to resolve the promise
  mocks.triggerOneEvent('ready');
  await initPromise;
}

test('should initialize', async () => {
  const provider = new MyProvider();
  await initProvider(provider);
  expect(provider.isReady).toBe(true);
});
```

**Pattern 2: Testing intervals**

```typescript
test('should tick every second', async () => {
  const callback = vi.fn();
  startInterval(callback, 1000);

  await vi.advanceTimersByTimeAsync(3000);

  expect(callback).toHaveBeenCalledTimes(3);
});
```

**Pattern 3: Testing debounced functions**

```typescript
test('should debounce calls', async () => {
  const callback = vi.fn();
  const debounced = debounce(callback, 100);

  debounced();
  debounced();
  debounced();

  expect(callback).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(100);

  expect(callback).toHaveBeenCalledTimes(1);
});
```

### Why Use advanceTimersByTimeAsync?

Always prefer `vi.advanceTimersByTimeAsync()` over `vi.advanceTimersByTime()` when:
- Your code uses Promises
- Your code uses async/await
- Timer callbacks trigger async operations

```typescript
// ❌ May not work - doesn't flush promise queue
vi.advanceTimersByTime(100);
expect(asyncResult).toBe(true); // May still be undefined!

// ✓ Works - advances time AND flushes promises
await vi.advanceTimersByTimeAsync(100);
expect(asyncResult).toBe(true);
```

### Timer Mocking Checklist

When adding fake timers to a test file:

- [ ] Add `vi.useFakeTimers()` in `beforeEach`
- [ ] Add `vi.useRealTimers()` in `afterEach`
- [ ] Replace `await new Promise(r => setTimeout(r, N))` with `await vi.advanceTimersByTimeAsync(N)`
- [ ] Use `advanceTimersByTimeAsync` (not sync version) for async code
- [ ] Create helper functions like `initProvider()` for common init patterns
- [ ] Test that timeouts actually work (not just that code doesn't crash)

### Real-World Example

See `src/test/unit/timelineproviders/position-sources/keyboard-step-source.spec.ts` for a complete example that combines:
- `vi.hoisted()` for shared mock state
- `vi.useFakeTimers()` for deterministic async testing
- Event handler tracking and triggering
- Helper functions for common initialization patterns

`src/test/unit/timelineproviders/position-sources/video-position-source.spec.ts` shows the native media element pattern: prototype stubs from `video-element-factory.ts`, media events dispatched by the test, and a listener tracker instead of library mocks.

---

## Test Context Patterns

### Typed Test Context

Use TypeScript for type-safe test contexts:

```typescript
import {beforeEach, describe, type TestContext, test} from 'vitest';

// Define context type
type MyTestContext = {
  controller: MyController;
  mockEventbus: IEventbus;
  operationData: any;
} & TestContext;

// Type assertion helper
function withContext<T>(_ctx: unknown): asserts _ctx is T {}

// Use in describe block
describe<MyTestContext>('MyController', () => {
  beforeEach(context => {
    withContext<MyTestContext>(context);

    context.controller = new MyController();
    context.mockEventbus = createMockEventbus();
    context.operationData = {
      selectedElement: createMockJQueryElement(),
    };
  });

  test<MyTestContext>('should initialize', context => {
    const {controller, operationData} = context;
    controller.init(operationData);
    expect(controller.operationData).toBeDefined();
  });
});
```

### Setup with Event Handler Registration

For controllers that request data via eventbus:

```typescript
beforeEach(context => {
  withContext<MyTestContext>(context);

  context.mockEventbus = createMockEventbus();

  // Pre-register handlers that provide test data
  context.mockEventbus.on('request-current-language', (...args: any[]) => {
    args[0]('en-GB'); // Callback receives language
  });

  context.mockEventbus.on('request-label-collection', (...args: any[]) => {
    args[1]([{id: '1', label: 'Test'}]); // Second arg is callback
  });
});
```

---

## Assertion Patterns

### Basic Assertions

```typescript
// Equality
expect(value).toBe(expected);           // Strict equality
expect(value).toEqual(expected);        // Deep equality

// Truthiness
expect(value).toBeTruthy();
expect(value).toBeFalsy();
expect(value).toBeNull();
expect(value).toBeUndefined();
expect(value).toBeDefined();

// Numbers
expect(value).toBeGreaterThan(5);
expect(value).toBeLessThan(10);

// Collections
expect(array).toHaveLength(3);
expect(array).toContain(item);
```

### Mock Assertions

```typescript
const mockFn = vi.fn();

expect(mockFn).toHaveBeenCalled();
expect(mockFn).toHaveBeenCalledTimes(2);
expect(mockFn).toHaveBeenCalledWith(arg1, arg2);
expect(mockFn).toHaveBeenCalledWith(expect.any(Function));
expect(mockFn).toHaveBeenCalledWith(expect.objectContaining({key: 'value'}));
expect(mockFn).not.toHaveBeenCalled();
```

### Property Removal Assertions

Operations typically remove consumed properties:

```typescript
test('should remove className from operationData', () => {
  const operationData = {
    className: 'test',
    selectedElement: mockElement,
  };

  const result = applyOperation(addClass, operationData);

  expect('className' in result).toBe(false);
  expect('selectedElement' in result).toBe(true);
});
```

### Async Assertions

```typescript
test('should complete async operation', async () => {
  const result = await applyOperation(asyncOp, operationData);
  expect(result).toBeDefined();
});

test('should reject with error', async () => {
  await expect(failingOp()).rejects.toThrow('Expected error');
});
```

---

## Integration vs Unit Tests

### Unit Tests

**Location:** `src/test/unit/`

**Characteristics:**
- Test single function/class in isolation
- Mock all external dependencies
- Fast execution
- High isolation

```typescript
// Unit test example
describe('addClass', () => {
  test('should add class to element', () => {
    const mockElement = {addClass: vi.fn()};
    const operationData = {
      className: 'active',
      selectedElement: mockElement as any,
    };

    applyOperation(addClass, operationData);

    expect(mockElement.addClass).toHaveBeenCalledWith('active');
  });
});
```

### Integration Tests

**Location:** `src/test/integration/`

**Characteristics:**
- Test multiple components together
- Use real class instances
- Test complete workflows
- Slower but more realistic

```typescript
// Integration test example
describe('for-each loop', () => {
  beforeEach(context => {
    context.eventbus = new Eventbus(); // Real eventbus
    context.action = new Action('test', [], context.eventbus); // Real action
  });

  test('should iterate collection', async context => {
    const {action} = context;

    action.startOperations.push({
      instance: forEach, // Real operation
      operationData: {collection: ['a', 'b', 'c']},
    });

    const result = await action.start();

    expect(result.loopIndex).toBe(3);
  });
});
```

### When to Use Each

| Scenario | Unit Test | Integration Test |
|----------|-----------|------------------|
| Single operation logic | ✓ | |
| Controller initialization | ✓ | |
| Event handler behavior | ✓ | |
| Complete action workflow | | ✓ |
| Multi-operation sequences | | ✓ |
| for-each/when/otherwise flows | | ✓ |

---

## Helper Utilities

### applyOperation

Standard way to execute operations in tests:

```typescript
import {applyOperation} from '../../../util/apply-operation.ts';

// Basic usage (uses default scope)
const result = applyOperation(myOperation, operationData);

// With custom scope
const result = applyOperation(myOperation, operationData, {
  currentIndex: 0,
  eventbus: mockEventbus,
  operations: [op1, op2],
});

// Async operations
const result = await applyOperation(asyncOperation, operationData);
```

**Default Scope:**
```typescript
{
  currentIndex: -1,
  eventbus: {} as any,
  operations: [],
}
```

---

## Best Practices

### 1. Arrange-Act-Assert Pattern

```typescript
test('should add class to element', () => {
  // Arrange
  const mockElement = createMockJQueryElement();
  const operationData = {className: 'active', selectedElement: mockElement};

  // Act
  const result = applyOperation(addClass, operationData);

  // Assert
  expect(mockElement.hasClass('active')).toBe(true);
  expect('className' in result).toBe(false);
});
```

### 2. Test Isolation

Each test must be independent:

```typescript
beforeEach(context => {
  // Fresh instances every test
  context.controller = new MyController();
  context.mockEventbus = createMockEventbus();
});

// Tests run in any order
test('test 1', () => { /* independent */ });
test('test 2', () => { /* independent */ });
```

Shared state to watch for: the jsdom `document` is shared by all tests **in the same file** (reset `document.body.innerHTML` in `beforeEach`), and anything put on `window`/`globalThis` without `vi.stubGlobal` leaks into later tests in that file. See [Mocking Globals](#mocking-globals-window-document-fetch-timers).

### 3. Use Fixtures Over Inline Mocks

```typescript
// GOOD: Reusable, consistent
import {createMockEventbus} from '../../fixtures/eventbus-factory.ts';
const eventbus = createMockEventbus();

// AVOID: Inline classes for common mocks
class MockEventbus {
  broadcast = vi.fn();
}
```

### 4. Descriptive Test Names

```typescript
// GOOD: Describes behavior
test('should remove className property from operationData after adding class', () => {});

// AVOID: Vague
test('works correctly', () => {});
```

### 5. One Assertion Focus

```typescript
// GOOD: Focused assertion
test('should add class', () => {
  applyOperation(addClass, operationData);
  expect(element.hasClass('active')).toBe(true);
});

test('should remove className from operationData', () => {
  const result = applyOperation(addClass, operationData);
  expect('className' in result).toBe(false);
});

// AVOID: Testing multiple unrelated behaviors
test('should work', () => {
  const result = applyOperation(addClass, operationData);
  expect(element.hasClass('active')).toBe(true);
  expect('className' in result).toBe(false);
  expect(result.selectedElement).toBe(element);
  // ... many more assertions
});
```

### 6. Cleanup After Tests

```typescript
afterEach(context => {
  context.controller?.detach(context.eventbus);
  context.eventbus?.clear();
  $('[data-test]').remove(); // Clean DOM if needed
});
```

### 7. Async Test Patterns

```typescript
// Use async/await
test('should complete async', async () => {
  const result = await asyncOperation();
  expect(result).toBeDefined();
});

// Avoid setTimeout in assertions
// BAD:
test('async test', () => {
  asyncOperation();
  setTimeout(() => {
    expect(result).toBe(true); // May not run!
  }, 100);
});
```

---

## Running Tests

### Commands

```bash
# Run all tests
npm test

# Run specific file
npm test -- src/test/unit/operation/add-class.spec.ts

# Run with pattern match
npm test -- --grep "should add class"

# Watch mode
npm test -- --watch

# Coverage report
npm run test:coverage -- --run

# CI mode (verbose output)
npm run test:ci
```

### Test Pool & Performance

`src/vitest.config.ts` sets `pool: 'vmThreads'`. Vitest's default pool (`forks`) creates a fresh jsdom environment for every spec file, which accounted for ~93% of wall-clock time (~46s for the suite). With `vmThreads` the environment is created once per worker and each file runs in its own VM context with a fresh `window`, bringing the run to ~8s while keeping per-file isolation (`isolate: false` is not applicable to VM pools — they are always isolated).

Trade-offs to be aware of (from the Vitest docs, verified against this suite):

- **Memory:** the VM pool keeps imported ES modules cached for the worker's lifetime and Node's `vm` module can leak with ESM. Vitest restarts a worker when it exceeds `vmMemoryLimit` (default: 1/64 of system memory). This suite (~148 files) runs well within that; if CI ever OOMs or slows down late in the run, set `vmMemoryLimit` (e.g. `'512MB'`) or fall back to `pool: 'threads'`/`'forks'` (slower, no code changes required).
- **The test global *is* the jsdom window.** Non-configurable window properties (`location`) can't be redefined or deleted — use the History API, see [Mocking Globals](#mocking-globals-window-document-fetch-timers).
- **Native module globals differ from test globals** inside the VM (e.g. `instanceof` checks against Node built-ins across the boundary). Not currently an issue for this codebase.

**Tests that assert on elapsed time do not run in CI**, because its machines are too noisy. Give them `test.skipIf(process.env.CI)` (or `describe.skipIf`); they still run locally. Such a test may hold nothing but timing, or CI would miss the rest.

If a new test only passes under `pool: 'forks'`, it is almost always mutating a global directly; fix the test rather than the pool.

### Viewing Coverage Reports

The coverage table is printed at the end of the test output, after all test results. On Windows with PowerShell, use `Select-Object` to extract the relevant portion:

```powershell
# View the coverage table (last 60 lines contain the table)
powershell.exe -Command "cd 'f:\projects\eligius\eligius' ; npm run test:coverage -- --run 2>&1 | Select-Object -Last 60"

# Search for a specific file's coverage
powershell.exe -Command "cd 'f:\projects\eligius\eligius' ; npm run test:coverage -- --run 2>&1 | Select-Object -Last 80" | Select-String "my-file"
```

**Coverage Table Columns:**
- `% Stmts` - Statement coverage
- `% Branch` - Branch coverage (if/else, ternary, etc.)
- `% Funcs` - Function coverage
- `% Lines` - Line coverage
- `Uncovered Line #s` - Specific lines not covered by tests

**Note:** The script is `npm run test:coverage`, not `npm run coverage`.

### Debugging

```typescript
// Focus single test
test.only('debug this test', () => {});

// Skip test
test.skip('skip this', () => {});

// Log in tests (visible with --reporter=verbose)
test('with logging', () => {
  console.log('Debug:', someValue);
});
```

---

## Common Testing Patterns by Feature

### Testing Operations

```typescript
import {applyOperation} from '../../../util/apply-operation.ts';
import {myOperation} from '../../../operation/my-operation.ts';

describe('myOperation', () => {
  test('should perform expected behavior', () => {
    const operationData = {
      requiredProp: 'value',
      selectedElement: createMockJQueryElement(),
    };

    const result = applyOperation(myOperation, operationData);

    expect(result.selectedElement).toBeDefined();
    expect('requiredProp' in result).toBe(false); // Consumed
  });
});
```

### Testing Controllers

```typescript
import {createMockEventbus} from '../../fixtures/eventbus-factory.ts';
import {createMockJQueryElement} from '../../fixtures/jquery-factory.ts';

describe('MyController', () => {
  let controller: MyController;
  let mockEventbus: IEventbus;

  beforeEach(() => {
    controller = new MyController();
    mockEventbus = createMockEventbus();
  });

  test('should initialize with operationData', () => {
    const operationData = {selectedElement: createMockJQueryElement()};
    controller.init(operationData);
    expect(controller.operationData).toBe(operationData);
  });

  test('should register event handlers on attach', () => {
    controller.init({selectedElement: createMockJQueryElement()});
    controller.attach(mockEventbus);
    expect(mockEventbus.on).toHaveBeenCalled();
  });

  test('should cleanup on detach', () => {
    controller.init({selectedElement: createMockJQueryElement()});
    controller.attach(mockEventbus);
    controller.detach(mockEventbus);
    // Verify cleanup occurred
  });
});
```

### Testing Event-Driven Code

```typescript
test('should handle event broadcast', () => {
  const mockEventbus = createMockEventbus();
  const handler = vi.fn();

  mockEventbus.on('my-event', handler);
  mockEventbus.broadcast('my-event', ['data']);

  expect(handler).toHaveBeenCalledWith('data');
});
```

### Testing Async Operations

```typescript
test('should execute async operations in sequence', async () => {
  const action = new Action('test', [], new Eventbus());

  action.startOperations.push({
    instance: async (op) => {
      await delay(10);
      return {...op, step1: true};
    },
  });

  action.startOperations.push({
    instance: async (op) => {
      await delay(10);
      return {...op, step2: true};
    },
  });

  const result = await action.start();

  expect(result.step1).toBe(true);
  expect(result.step2).toBe(true);
});
```

---

## Test File Checklist

When creating a new test file:

- [ ] File uses `.spec.ts` extension
- [ ] Located in correct directory (`unit/` or `integration/`)
- [ ] Imports from `vitest` (describe, test, expect, vi, beforeEach)
- [ ] Uses typed TestContext if needed
- [ ] Uses fixture factories instead of inline mock classes
- [ ] Follows Arrange-Act-Assert pattern
- [ ] Each test is independent
- [ ] Globals mocked with `vi.stubGlobal` inside `test`/`beforeEach` — never assigned to `global`/`window`, no private `JSDOM`
- [ ] Async tests use async/await
- [ ] Test names describe expected behavior
- [ ] Runs successfully: `npm test -- path/to/test.spec.ts`

---

## Summary

1. **Use fixtures** from `src/test/fixtures/` for common mocks
2. **Type your contexts** with TestContext for TypeScript safety
3. **Unit tests mock dependencies**, integration tests use real instances
4. **applyOperation** is the standard way to test operations
5. **One behavior per test**, clear naming, AAA pattern
6. **Clean up** in afterEach if tests modify shared state
7. **90% coverage** is the project requirement
8. **`vi.stubGlobal` for globals** — direct assignment to `global`/`window` breaks under Vitest 5 and the `vmThreads` pool
