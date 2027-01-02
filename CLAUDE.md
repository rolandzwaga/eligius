# Eligius Development Guidelines

Last re-aligned with the codebase: 2026-12-28

Eligius is a configuration-driven timeline engine for the browser. A JSON configuration describes timelines, actions, and operations; the engine executes those actions at the right timeline positions against the DOM.

## Technology Stack

All versions live in [package.json](package.json). Do not hardcode version numbers in docs, comments, or tests; read them from `package.json` when a version matters.

**Language and tooling** (devDependencies):
- TypeScript, strict mode, `module: NodeNext`, `.ts` import specifiers throughout
- Vitest (tests, jsdom environment, istanbul coverage)
- Biome (format, import sorting, general lint)
- Oxlint with oxlint-tsgolint (type-aware lint, see "Oxlint" below)
- tsdown (ESM build)
- TypeDoc (API docs)
- tsx (runs the code generators in `src/tools/`)
- ts-morph and ts-json-schema-generator (metadata and JSON schema generation)

**Runtime dependencies**:
- hotkeys-js (keyboard position source)
- rosetta (locale manager)
- ts-is-present (type guards)
- uuid (identifiers)

**Peer dependencies** (consumer provided, externalized by the build):
- jquery (DOM manipulation)
- lottie-web (LottieController), optional, loaded with a dynamic `import()` on first use
- gsap (spec 010), optional, `^3.15.1`; externalized together with `gsap/*`. Its licence is not open source: never copy its files into the repository or `dist`

Never import lottie-web or gsap statically outside type imports; that would make them required again. Their dynamic `import()` must be directly inside a `try` block (`await import(...)`, not `.then(ok, fail)`): otherwise webpack fails the build of a host that does not have them (`src/test/published/optional-gsap.spec.ts` checks the built files).

**Node and npm**: `engines.node` in `package.json` is the minimum Node for consumers. CI runs on the Node version in `.nvmrc`. The npm version is pinned exactly in `devEngines.packageManager` (npm refuses `install`, `ci` and `run` with any other version, `EBADDEVENGINES`); both workflows install that version after setup-node, which does not do it on its own.

## Project Structure

```
eligius/
  src/
    @types/                 # Ambient typings
    action/                 # Action, EndableAction, TimelineAction
    adapters/               # Bridges between engine/locale manager and the eventbus
    configuration/          # Configuration types + ConfigurationResolver
      api/                  # Fluent ConfigurationFactory and editors
    controllers/            # UI controllers (Label, Lottie, Navigation, ...)
      metadata/             # GENERATED controller metadata (gitignored except types.ts)
    eventbus/               # Eventbus, listeners, interceptors
      events/               # One file per event interface
        metadata/           # GENERATED event metadata (gitignored except types.ts)
    importer/               # EligiusResourceImporter, createImporter
    lint/                   # DOM-free configuration linter (eligius/lint), alias @lint/*
    locale/                 # LocaleManager (rosetta), LocaleLoader
    operation/              # Atomic operations, one file each
      helper/               # Operation helper utilities
      metadata/             # GENERATED operation metadata (gitignored except types.ts)
    recipes/                # Host recipes published as source (package.json "files"), to be copied; no import statements
      gsap/                 # flip-jumps.ts: Flip across jumps (spec 010 phase 3)
    test/
      fixtures/             # action-factory, canvas-factory, engine-services-factory, eventbus-factory, frame-scheduler-factory, jquery-factory, observer-factory, position-source-factory, video-element-factory, gsap-factory, gsap-example-configurations, tween-engine-factory, playback-factory
      published/            # Specs against the built package (npm run test:published only): lint entry, shared singletons, frame exports, optional gsap
      integration/
      unit/                 # Mirrors src/ layout
      setup.ts              # Global vitest setup (mocks lottie-web)
    timelineproviders/      # Decomposed timeline architecture (see below)
      container-providers/
      playlist/
      position-sources/
    tools/                  # Code generators (metadata, schema, READMEs)
    util/                   # Utilities
      gsap/                 # Internal GSAP layer: loader, structural types, tween vars, layer, registry (spec 010)
      guards/               # Type guards
    eligius-engine.ts       # EligiusEngine
    engine-factory.ts       # EngineFactory
    engine-services.ts      # IEngineServices / EngineServices (per-engine lookups)
    devtools-types.ts       # Developer tools contract: IDevtoolsHook, IOperationObserver
    index.ts                # Public API entry (dist/index.mjs)
    metadata.ts             # Metadata-only entry (dist/metadata.mjs, no DOM deps)
    configuration-api.ts    # Fluent ConfigurationFactory entry (dist/configuration-api.mjs, no DOM deps)
    runtime.ts              # Engine without the fluent API and EligiusResourceImporter (dist/runtime.mjs)
    lint.ts                 # Linter entry (dist/lint.mjs, no DOM deps)
    types.ts                # Core types
    vitest.config.ts        # Vitest config (lives in src/, not root)
  build/                    # Importer template
  dist/                     # Build output
  docs/                     # Generated TypeDoc site (gitignored, deployed to GitHub Pages by .github/workflows/docs.yml)
  jsonschema/               # Generated configuration schema
  specs/                    # Feature specs and TESTING-GUIDE.md (009-routing: browser-checklist.md, browser-check/index.html, eligian-handoff.md; 010-gsap-integration: the same plus roadmap.md; 011-player-controls: browser-checklist.md and browser-check/index.html)
  tsdown.config.ts          # Four independent builds: index+runtime (one build, shared chunks), metadata, configuration-api, lint
```

Generated files are gitignored and recreated by `npm run metadata` and `npm run generate-schema`. Never edit them by hand. See `.gitignore` for the exact list.

## Windows Workarounds

### File path tools (Edit, Glob, Grep, Read)

- ALWAYS use Windows-style paths with backslashes, e.g. `F:\projects\eligius\eligius\src\index.ts`.
- ALWAYS expand `~` to the full home directory path, e.g. `C:\Users\some.user`.

### Running npm via the Bash tool

Git Bash passes Unix-style paths that make Vitest fail with "No test suite found in file". Run npm scripts through PowerShell, and call `npm.cmd`, not `npm`: PowerShell resolves `npm` to `npm.ps1`, which swallows the `--` separator, and npm 12 rejects the stray flag (`EUNKNOWNCONFIG`):

```bash
powershell.exe -Command "cd 'f:\projects\eligius\eligius' ; npm.cmd test -- --run"
```

## Commands

Scripts are defined in `package.json`. The important ones:

```bash
# Build (cleans dist, regenerates metadata + schema, then tsdown)
npm run build

# Testing (config at src/vitest.config.ts)
npm test -- --run           # run once
npm test -- --watch         # watch mode
npm run test:ci             # verbose, used in CI
npm run test:coverage -- --run   # coverage report (there is no `npm run coverage`)
npm run test:published           # build, then specs that import the built package (src/test/published/)

# Code quality
npm run typecheck           # tsc --noEmit
npm run lint                # biome lint --write, then npm run oxlint (CI runs this)
npm run oxlint              # oxlint only, type-aware, config in .oxlintrc.json
npm run format              # biome format --write
npm run fix                 # biome check --write (lint + format + import sort)

# Generated code
npm run metadata            # opers-metadata + ctrls-metadata + events-metadata
npm run opers-metadata
npm run ctrls-metadata
npm run events-metadata
npm run generate-schema     # jsonschema/eligius-configuration.json

# Published type declarations (after npm run build)
npm run check:types         # type-checks dist/*.d.mts in throwaway consumers (NodeNext, Bundler, Node10)

# Documentation
npm run docs                # schema + typedoc + copy-schema + READMEs
npm run typedoc
npm run generate-readmes
```

## Code Style

### TypeScript
- Strict mode is on. Avoid `any` where a real type is available (Biome's `noExplicitAny` is off, so the compiler will not catch it for you).
- Explicit types for exported function parameters and return values.
- Prefer functional patterns. Operations are plain functions, not classes.
- Import specifiers include the `.ts` extension (`import {x} from '@/types.ts'`).
- Type-only imports use `import type`.

### Biome formatting (biome.json)
- Single quotes, 2-space indent, 80 column line width
- No bracket spacing: `{a, b}` not `{ a, b }`
- Arrow parentheses as needed: `x => x` not `(x) => x`
- Trailing commas ES5 style
- Run `npm run fix` and `npm run lint` before committing. Biome does not lint spec files; Oxlint does.

### Oxlint (.oxlintrc.json)

Oxlint adds what Biome cannot do: type-aware rules (tsgolint backend, TypeScript 7 semantics; `npm run typecheck` stays on `tsc`). It runs the `correctness` category plus `no-misused-promises`, `only-throw-error`, `prefer-promise-reject-errors` and `switch-exhaustiveness-check`, with warnings denied and unused disable comments reported as errors.

- A promise started on purpose without waiting (engine tick path, tests that check state mid-flight) gets `void`: `void this._runActionMethod(action, 'start');`. Otherwise `await` it.
- Suppress with `// oxlint-disable-next-line <rule> -- <reason>`; `eslint-disable` comments are ignored.
- Off on purpose: `unbound-method` (`BaseController.addListener` binds handlers), `unicorn/no-useless-spread` (`[...set]` snapshots callbacks before calling them), `unicorn/no-thenable` (Biome's `noThenProperty` covers it).
- Spec, bench and `src/test/**` files skip rules that tests break on purpose (eval, `this` aliasing, string throws, async mocks where void is expected) and `await-thenable`: `applyOperation` is typed with the operation's data type, so awaiting an asynchronous operation's result looks like awaiting a non-promise.
- `src/test/differential/reference-interpreter/` is a pinned copy and is not linted.

### Naming
- Files: kebab-case (`timeline-action.ts`, `label-controller.ts`)
- Classes: PascalCase (`EligiusEngine`, `LabelController`)
- Functions and variables: camelCase
- Interfaces: `I` prefix (`IEngineConfiguration`, `IPositionSource`)
- Type aliases: `T` prefix (`TOperation`, `TOperationData`, `TLanguageCode`)
- Operation files: verb-noun kebab-case (`select-element.ts`, `animate-with-class.ts`)
- Operation data interfaces: `I<OperationName>OperationData`

### Path Aliases (REQUIRED for cross-module imports)

Defined in `tsconfig.json`, resolved by Vitest via `resolve.tsconfigPaths` and by tsdown via `@rollup/plugin-alias` in `tsdown.config.ts`. Keep the three in sync when adding an alias.

| Alias | Target |
|---|---|
| `@/*` | `src/*` |
| `@action/*` | `src/action/*` |
| `@adapters/*` | `src/adapters/*` |
| `@configuration/*` | `src/configuration/*` |
| `@controllers/*` | `src/controllers/*` |
| `@eventbus/*` | `src/eventbus/*` |
| `@importer/*` | `src/importer/*` |
| `@lint/*` | `src/lint/*` |
| `@locale/*` | `src/locale/*` |
| `@messages/*` | `src/messages/*` |
| `@operation/*` | `src/operation/*` |
| `@timelineproviders/*` | `src/timelineproviders/*` |
| `@util/*` | `src/util/*` |
| `@test/*` | `src/test/*` |

Import order (Biome sorts automatically with `npm run fix`):

```typescript
// 1. External dependencies
import {v4 as uuidv4} from 'uuid';

// 2. Path alias imports (required across module boundaries)
import type {IEngineConfiguration} from '@configuration/types.ts';
import type {TOperation} from '@operation/types.ts';
import {createMockEventbus} from '@test/fixtures/eventbus-factory.ts';

// 3. Relative imports (only within the same module directory)
import {helperFunction} from './helper.ts';
```

Never use `../../..` paths across modules.

### ESM
- ESM only. No `require()`.
- Public API is exported through `src/index.ts`. Internal helpers are not exported.
- `src/metadata.ts` and `src/configuration-api.ts` are separate entries that must stay free of jquery and lottie-web imports (they only import types and generated metadata). Both are independent builds in `tsdown.config.ts`; see the comment there. `src/test/unit/configuration/api/node-environment.spec.ts` guards the configuration API in a Node environment.
- `src/runtime.ts` (`eligius/runtime`) exports everything `src/index.ts` does except the fluent API barrel and `EligiusResourceImporter`, so bundlers can drop unused operations. It is built in the SAME tsdown build as index (shared chunks, one copy of every singleton); `src/test/published/shared-singletons.spec.ts` checks that. `package.json` declares `"sideEffects": false`; the fluent `...ByType` registration survives because it lives in `dist/index.mjs`, which is only loaded when something from it is used (verified for Vite 8, webpack 5 and esbuild by `specs/007-aot-compiler/phase-2/measure.mjs`).
- `src/lint.ts` (`eligius/lint`) is its own build, like `metadata`. It imports the real `ConfigurationResolver`, the action classes, the chain and expression helpers and the generated metadata, never an operation or controller implementation. **Every module reachable from `src/configuration/configuration-resolver.ts` must stay free of jquery and lottie-web**; `src/test/unit/lint/node-environment.spec.ts` and `src/test/published/lint-entry.spec.ts` mock both to throw.
- Published declarations are self-contained: the DOM-free entries type-check without jquery or lottie-web, and the main entry references `@types/jquery` (optional peer). Lottie types in the public API are local structural copies in `src/controllers/types.ts`. Consumers still need `"DOM"` in their TypeScript `lib`. `npm run check:types` guards this.

## Testing

**Read [specs/TESTING-GUIDE.md](specs/TESTING-GUIDE.md) before writing or changing tests.** It covers fixtures, mocking patterns, timer mocking, `vi.hoisted()`, and the vmThreads pool.

- Tests live in `src/test/unit/` (mirroring `src/`), `src/test/integration/` and `src/test/differential/` (interpreter vs a pinned reference copy; see its README). Extension `.spec.ts`. Benchmarks live in `src/test/bench/` and run with `npm run bench` only.
- Example: `src/operation/add-class.ts` is tested by `src/test/unit/operation/add-class.spec.ts`.
- Environment is jsdom with `globals: true`. `pool: 'vmThreads'` gives each file its own VM context. Mock globals with `vi.stubGlobal`, never assign to `window` or `global`.
- `clearMocks`, `restoreMocks`, `unstubEnvs`, `unstubGlobals` are all on, so mocks reset between tests automatically.
- Mock peer dependencies. `src/test/setup.ts` already mocks `lottie-web` globally.
- Use the fixtures in `src/test/fixtures/` (`action-factory`, `canvas-factory`, `engine-services-factory`, `eventbus-factory`, `frame-scheduler-factory`, `jquery-factory`, `observer-factory`, `position-source-factory`, `video-element-factory`, `gsap-factory`, `gsap-example-configurations`, `tween-engine-factory`, `playback-factory`) instead of hand-rolling mocks. `createPlayback({state, position, duration, texts})` (`playback-factory`) stands in for an engine in specs of the player controls: a real `Eventbus` that answers from a mutable `playback` object, services, and the broadcast commands. `createManualPositionSource(duration?)` (`position-source-factory`) is a seekable source for engines constructed directly (one per timeline through `timelineProvidersByUri`); `report(position)` moves it and emits while active. `createMockServices({actions, imports, engineRoot, routes, currentRoute, routeHashPrefix})` stands in for `this.services` in operation and controller specs. Its `services.onFrame` handlers are driven with `services.emitFrame(partial)` (engine defaults, phase order and `onlyOnChange` emulated, returns the frame); `services.requestFrame` only records calls; `services.getParameterRegistry()` is one real `ParameterRegistry` per mock, driven by `emitFrame` (option `currentTimelineUri`, default `'timeline'`); `services.getRoutes()` returns the `routes` option, `services.getCurrentRoute()` the `currentRoute` option, `services.getRouteHref(name)` the `routeHashPrefix` option (default `'#/'`) plus the name, and `services.navigateToRoute` only records calls; `services.getPosition()` returns the `position` option until the first `emitFrame`, and `services.dispose()` runs the `onDispose` callbacks. `createMockTimelineAction(duration?, name?, timelineUri?)` (`action-factory`) follows the real `active`, `runId` and `addRunCleanup` rules. GSAP specs run against the real `gsap` package under jsdom (no mock in `setup.ts`); see TESTING-GUIDE "GSAP". Flip needs layout, so specs of the Flip recipe use `createFakeFlip()` (`gsap-factory`). See TESTING-GUIDE "Display frames".
- Frames: pass `createManualFrameScheduler()` (`src/test/fixtures/frame-scheduler-factory.ts`) as the `IFrameScheduler` and drive frames with `flush(time)`; never stub `requestAnimationFrame` for frame clock specs. `createFrameRecorder()` copies each frame, because the engine reuses one `IFrameInfo` object. For a real engine on RAF ticks (`src/test/integration/frame-parameters.spec.ts`): fake timers, a mocked `performance.now`, a `requestAnimationFrame` stub that runs the tick at once (ticks only), and the manual scheduler as `engineOptions.frameScheduler` for the display frames.
- Media elements: jsdom does not implement `play`/`pause`/`load` and never fires media events; use `src/test/fixtures/video-element-factory.ts` (prototype stubs, event helpers, listener tracker).
- Canvas and observers: jsdom has no canvas contexts, no WebGL, no layout, and no `ResizeObserver`, `IntersectionObserver` or `matchMedia`. Use `src/test/fixtures/canvas-factory.ts` (`installFakeContexts`, `fireContextLost`/`fireContextRestored`, `setElementSize`, `createRecordingRendererClass`) and `src/test/fixtures/observer-factory.ts` (`stubResizeObserver`, `stubIntersectionObserver`, `stubMatchMedia`). See TESTING-GUIDE "Canvas, renderers and observers".
- Prefer Given-When-Then test names: `test('given paused timeline, when start called, then playState is playing')`.
- Coverage reports come from `npm run test:coverage -- --run`. Coverage excludes `src/tools`, `src/test`, generated `metadata/` dirs, `types.ts`, and `index.ts` files.

## Core Architecture

### Engine lifecycle

```typescript
import {EngineFactory, EligiusResourceImporter} from 'eligius';

const factory = new EngineFactory(new EligiusResourceImporter(), window, {
  routeHistory: true, // optional: URL hash <-> routes, see Adapters
});
const {engine, localeManager, eventbus, services, destroy} =
  factory.createEngine(config);

await engine.init(); // with routeHistory, #/<route> is applied as the next transport command
await engine.start();
await engine.navigate('chapter-2');
engine.pause();
engine.stop();
await engine.seek(10.5);
await engine.switchTimeline('other-timeline', 0);
await destroy();
```

`IEligiusEngine` exposes read-only `position`, `duration`, `playState` (`'playing' | 'paused' | 'stopped'`), `currentTimelineUri`, `container`, `engineRoot`, `routes`, `currentRoute`, `navigationPending` and `pushNavigationPending`, and `navigate(name, options?)`. It is a `TypedEventEmitter<EngineEvents>` with events such as `start`, `pause`, `stop`, `time`, `duration`, `seekStart`, `seekComplete`, `timelineComplete`, `routeChange`, and `error` (an `EngineActionError` naming the action, phase and failing operation, with `operationPath` (outermost first) through called actions, forwarded to the eventbus as `engine-error`). `EngineEventbusAdapter` forwards `routeChange` as the eventbus event `timeline-route-change` (`[routeName, previousRouteName, cause]`, names only, no route objects and no history mode). See `src/types.ts` for the full list.

**Jump events** (spec 010 phase 3): `jumpStart(jump)` and `jumpEnd(jump, completed)` (`IJump` in `src/types.ts`: frozen, `id` from a per-engine counter, `kind` `'seek' | 'navigate' | 'switch'`, from and to timeline and position, `routeName` for a navigation) bracket a `seek()`, a `navigate()` (also to the current route) and a timeline switch. `_seekSourceAndReconcile` emits `jumpStart` (`_startJump`) directly before the frame hold and `seekStart`, while nothing has changed, and returns without `seekStart` when a listener destroyed the engine or superseded the seek; `_finishSeek` emits `jumpEnd(jump, true)` after `time`. `_endJump` emits at most once per jump (`_openJumps`) and nothing after destroy, so every give-up path (superseded, a rejecting source seek, a switch that began to leave the timeline, `_switchCount` via `_isCutOffBySwitch`, which also ends the seek's wait and frame hold at once through `_seekCutOff`) ends its jump with `false` from a `finally`. A superseding jump may start before the superseded one ends. `_switchTimeline` (kind `'switch'`, or `'navigate'` with the route name for a route on another timeline; `toPosition` is the requested position) emits `jumpStart` after `_prepareProvider` and `_assertRouteReachable`, directly before `_switching = true`, returns when a listener destroyed the engine, and emits `jumpEnd` after `_reconcileActions` and before the source is activated: `true` when the wait for the old timeline's end operations was not cut short by a `seek()`, `navigate()` or `stop()` (`endsSettled`), `false` otherwise and, from the `finally`, when the new source failed to seek. A jump does not wait for end operations that a superseded jump left running. A seek that returns before its task moves anything, a switch to the current timeline or one that fails before `jumpStart`, playback, `pause()`, `stop()` and loop wraps emit neither. `EngineEventbusAdapter` does not forward them. User docs: README "Jump events" and "Animated jumps with Flip". Spec: `src/test/unit/eligius-engine-jump.spec.ts`.

**Flip recipe** (spec 010 phase 3): `src/recipes/gsap/flip-jumps.ts` is host code published as source (`src/recipes` is in `files` of `package.json`), not an entry and not exported from `src/index.ts`. It has no import statement (`src/test/unit/recipes/flip-jumps.spec.ts` checks that): Flip is passed in, and the engine is typed by the structural `IJumpEngineLike` declared in the file (`on` for `jumpStart`, `jumpEnd` and `destroyed`, `onFrame`, `requestFrame`, `engineRoot`), which `IEligiusEngine` must keep fitting (type test in the same spec). `createFlipJumps({Flip, selector = '[data-flip-id]', kinds = ['navigate', 'switch'], vars})` returns `{connect(engine), finish(), operations}`; `finish` finishes every flip that runs (`runningFlips`), for the host to call on `language-change`, after which `TweenRegistry` rebuilds the layers in the next `update` phase and would measure a half-animated wrapper (a layer built during a flip by playback still does, a documented limit); `connect` returns the disconnect function (the same one for an engine that is connected already). Per engine: at `jumpStart` of a listed kind it finishes a running flip (`progress(1)`, `kill()`) and holds `Flip.getState` of the matches inside `engine.engineRoot`; at `jumpEnd` of the last jump it subscribes one `overlay` frame handler and calls `requestFrame()`; in that frame it removes the handler and, when the jump completed, calls `Flip.from(state, {...vars, targets})` with newly queried targets, otherwise drops the picture. A picture is kept until that frame, also when its jump gave up, and a jump that starts earlier only becomes the last jump (its frame handler is removed until that jump ends): a navigation superseded behind a slow end operation ends with `false` before its successor starts, and the flip still starts from the first picture. Disconnect and `destroyed` finish a running flip and remove the listeners, the frame handler and the picture. Inline styles: `takePicture` finishes the flips that run on the elements (`Flip.killFlipsOf`), and gives the elements their `cssText` back after `Flip.getState`, which folds `translate`, `rotate` and `scale` into `transform`; `foldTransforms` calls `getState` once more before the measurement for elements that have those, because GSAP measures such an element wrong the first time; `startFlip` puts back the `cssText` from before the flip at its end, plus what other code changed meanwhile, which it reads in a timeline callback just before Flip's own restore (not for the transform, the size without `scale`, and the opacity with `fade`, `onEnter` or `onLeave`: Flip owns those). `startFlip` finishes other flips of its targets before it reads their styles, and at its end removes GSAP's `_flip` from the targets and from the elements of the picture, which otherwise keeps the pictures of all earlier flips, with their removed elements, in memory. `operations` holds the host operations `captureFlipState` (`selector`, default `'[data-flip-id]'`, inside `selectedElement`; stores `flipState`, `null` without a match or while a jump of any kind of the connected engine that contains `selectedElement` is in progress, until the flip frame or the dropped picture) and `playFlip` (`duration`, `ease` over the recipe's `vars`; queries the captured selection and selector again, finished through `services.onDispose`); they have no metadata, and every operation between them must be synchronous. Specs: the unit specs `flip-jumps.spec.ts` and `flip-operations.spec.ts` (`createStubJumpEngine()` from `gsap-factory.ts`) and `src/test/integration/gsap-flip-jumps.spec.ts` (factory-built engines, manual frame scheduler), both with `createFakeFlip()` from `src/test/fixtures/gsap-factory.ts`, which records what the elements looked like at each `getState` and `from` call and returns an animation that records `progress` and `kill`. `flip-inline-styles.spec.ts` runs the recipe with the real Flip under jsdom, for the inline styles only. Real flips are for the browser checklist (items 11 to 16), whose page loads the recipe as JavaScript from the gitignored `browser-check/recipe` (the `tsc` command is in the checklist).

**Frames** (spec 008 phase 1): `engine.onFrame(handler, {phase?, onlyOnChange?})` returns a remover; `engine.requestFrame()` asks for one `'invalidate'` frame while nothing plays; while playing the next frame comes anyway and stays a plain `'frame'` with its real `deltaTime` (a one-shot flag makes it count as changed for `onlyOnChange` subscribers). `IParameterRegistry.set()` requests a frame unless it runs inside the registry's own frame, so `setParameter` redraws a paused engine. One internal `FrameClock` (`src/util/frame-clock.ts`, not exported) per engine, created on the first `onFrame()`; no rAF and no allocation without subscribers. Handlers get one reused `IFrameInfo` (`time`, `position` continuous between source ticks, `deltaTime`, `positionDelta`, `duration`, `playing`, `cause`, `jump`, `timelineUri`, `progress(actionName)`), run in phase order `update`, `render` (default), `overlay`, and a throwing handler is removed and logged once. `onlyOnChange` skips `'frame'` frames with `positionDelta` 0. Every transport transition delivers one labelled frame (`TFrameCause`: `start`, `pause`, `seek`, `switch`, `stop`, `loop`, `complete`, `gap`, `subscribe`, `invalidate`; `frame` otherwise); frames are held (no handler runs) only while the position the source reports does not match the dispatched or reconciled actions (`_isHoldingFrames`): from `seekStart` until `_finishSeek` has settled (`_pendingSeeks`, counted in `_seekSourceAndReconcile`, not at the `seek()`/`navigate()` call), while a source seeks (`_seekDepth`), from the deactivation of the old source until `timelineChange` (`_switching`), and after a seek that was superseded once its source had moved (`_uncommittedSeek`, until the superseding command commits a position, a `stop()`, or no `seek()`/`navigate()` call is left unsettled, `_unsettledSeeks`). A queued command, `_prepareProvider` and `source.activate()` hold nothing; `_endedAt` is cleared when a hold starts, not at the call. `frame.progress(name)` uses `getActionProgress` (`src/action/action-progress.ts`, exported) over a lazy per-timeline name index. Engine options: `frameScheduler` (`IFrameScheduler`; `EngineFactory` defaults to its window's `requestAnimationFrame`, a directly constructed engine to the global one, looked up on the first `onFrame()` only) and `maxFrameDelta` (seconds, default 0.1; a larger gap while playing is a `'gap'` frame). The frame clock is not an eventbus event on purpose (60 Hz broadcasts would run event actions). README "Frame clock and action progress" has the full semantics table. Pause is exact: `pause()` dispatches up to the paused position and emits `time` before `pause`.

**Routes** (spec 009 phase 1): `engine.routes` is the frozen `IResolvedEngineConfiguration.routes` (declaration order, available before `init()`). `engine.currentRoute` is the route of the current timeline with the greatest position <= the committed position (undefined before its first route or without routes; a natural end keeps it). `routeChange(route, previous, cause: TRouteChangeCause, history: TRouteHistoryMode)` fires only when the route object changes: `'init'`/`'none'` before `initialized`, `'playback'`/`'replace'` after the `time` of a position update (loop wraps and the exact pause position included, so before `pause`), `'stop'`/`'replace'` after `stop`, `'seek'`/`'replace'` in `_seekSourceAndReconcile` right after the source reached the target and before `_reconcileActions` (so ticks during a slow end operation never announce it first; a superseded seek emits none), `'switch'`/`'replace'` in `_switchTimeline` after `timelineChange`. The engine builds a per-timeline table (sorted positions) in `_createTimelineLookup`; `_updateRoute` checks the cached index first and binary-searches otherwise, allocating nothing unless the route changes. A `time` listener that moves the engine (stop, seek) wins over the stale playback position. `engine.navigate(name, {history})` (`INavigateOptions`, history default `'push'`) is one transport task like `seek()` (position token, `_pendingSeeks`, shared `_finishSeek`): it checks `_initCalled` and the name at call time, the duration and seekability when the task runs, and reports `'navigate'` with its history mode; without `play` it never starts the engine and keeps the play state taken at call time (`resume` = playing, or a `start()` still queued, `_scheduledStartToken`; a paused engine stays paused on its own timeline but is left `'stopped'` by a route on another timeline, roadmap decision 7). `_navigate` awaits once before it does anything (never runs inside the caller, so a RAF/video source ending in the callback that called it has deactivated itself first), and a same-timeline navigate with `resume` activates a source left inactive by such a natural end. `{play: true}` (4.6.0) sets `resume` whatever the play state was, plus `announceStart` (emit `start` when the engine was not playing at the call nor when the task runs) and `haltToken` (`_haltToken`, bumped by every `pause()`/`stop()`, also before the first timeline has a source, when they return early without touching `_playToken`); `_mayPlay` is the one check before activation, for both `_navigate` and `_switchTimeline`. A superseded navigation does not play, and `RouteHistoryAdapter` never passes `play`. `navigationPending` counts unsettled `navigate()` calls, `pushNavigationPending` those with history `'push'` (`_pendingPushNavigations`). A route on another timeline runs `_switchTimeline` with `ISwitchOptions` mode `'navigate'`: `_assertRouteReachable` after `_prepareProvider` and before the old source is deactivated, a seek of the new source whenever it is seekable and not at the route (also 0), and activation only with `resume` and an unchanged play token. Mode `'switch'` (public `switchTimeline`, `request-timeline-uri`, keyboard timeline switch) is unchanged. A started switch is not superseded by a later navigate. URL sync is the opt-in `IEngineFactoryOptions.routeHistory` (see Adapters). Configuration navigates with the `navigateToRoute` operation (`src/operation/navigate-to-route.ts`, `routeName`, `ParameterType:string`; optional `play`): it calls `services.navigateToRoute` without awaiting (no transport deadlock from init actions), with history `'replace'` when `this.automatic` (D3: the engine started the outermost run, see `IActionRunContext` under Actions) and `'push'` otherwise, so an event action on `timeline-complete` that navigates to the next chapter chains chapters without an entry per chapter, provided `navigateToRoute` runs before any asynchronous operation of that action (the source deactivates itself right after `'end'`, and `resume` is taken at call time); only the engine event names in `src/eventbus/playback-events.ts` count, a custom event broadcast from a timeline action pushes (two `timeline-route-change` actions navigating to each other's routes, or one on `timeline-time`, loop forever), and rethrows an unknown name prefixed with `navigateToRoute:`. README "Routes and deep links" has the user rules (cause and history tables, the URL semantics, the H1 authoring rule: a jump rebuilds covering and open-ended actions only, source caveats). jsdom fires no popstate/hashchange and has no layout or shared session history, so `specs/009-routing/browser-checklist.md` (page `specs/009-routing/browser-check/index.html`, serves the repo root after `npm run build`) is run by hand in Chrome, Firefox and Safari before a release that changes routing.

**Tweens** (spec 010 phase 1): the `tween` operation (`src/operation/tween.ts`, `from`, `to`, in that order because Eligian passes them by position; start operations of a timeline action only) shows a paused GSAP timeline at `position - action.start` seconds, clamped to the action length. It always returns synchronously: it binds at once when `getImportedGsap()` has an instance, otherwise when `importGsap()` resolves and the run is still current; late errors go to `eventbus.reportError` (source `'tween'`). `loadGsap` (`src/operation/load-gsap.ts`, no data, meant for `initActions`) awaits `importGsap()` so later tweens bind in the tick their action starts; a failed load is reported (source `'loadGsap'`), never rethrown, because the engine awaits init actions without a catch. Internals in `src/util/gsap/` (not exported): `gsap-loader.ts` (the only module that may `import('gsap')`), `types.ts` (structural GSAP types), `tween-vars.ts` (allowlist, copy, property groups; free of DOM, jquery and gsap imports), `css-property-groups.ts` (shorthand and logical properties to longhands, for the conflict check), `inline-styles.ts` (gives back what GSAP's revert forgets: CSS variables, longhands of a tweened shorthand, `!important`, `translate`/`rotate`/`scale` next to an inline transform, attributes the element did not have), `tween-layer.ts` (one paused timeline in a `gsap.context`), `subtree-state.ts` (the same for a whole subtree, for choreographies), `tween-registry.ts` (one per engine; `rebuild()` reverts and builds all shown layers in the next frame, and `followLanguage(eventbus)`, called by `bind-gsap-layer.ts`, does that after every `language-change`, a frame later so that all labels have their text; renders in the `update` phase, reverts through `action.addRunCleanup` before the end operations, one writer per property of an element). Nothing reachable from the configuration resolver or `engine-services.ts` may import the loader.

**Choreographies** (spec 010 phase 2): the `runChoreography` operation (`src/operation/run-choreography.ts`, `choreography`, `options`, in that order because Eligian passes them by position) shows the animation that a class registered under `choreographies` builds. Name, shape and options (chains resolved, prototype keys refused, frozen deep copy) are checked synchronously, also while GSAP loads. It shares `src/operation/helper/bind-gsap-layer.ts` with `tween` (run guard, loading, late errors); only `runChoreography` throws what `build` throws while the operation runs, later it is reported (source `'runChoreography'`). Claims: every selected element (`build` gets them all) with its subtree, all properties. The registry's `operationName` per binding names the right operation in a conflict message. `createChoreographyLayer` (`tween-layer.ts`) makes a new instance's animation follow the layer: callbacks, `clearProps`, `repeatRefresh` and `addPause` marks are taken out of the created animations, also when `build` fails (GSAP calls some callbacks even when it reverts silently), an animation left out of the result throws, the end is rendered once so every start value is read, and `subtree-state.ts` gives back the inline styles and attributes the animation changed and leaves what other code wrote. A choreography layer goes back in time by way of its start, or a `fromTo` after a gap would show its from values there. Both layers stop at the turning points of repeating animations on their way (`turning-points.ts`): GSAP jumps over them, and then shows something else than playback does (`choreography-path-independence.spec.ts` compares random timelines). README "Choreographies" has the rules for `build`.

**Frame parameters** (spec 008 phase 2): configuration drives named parameter targets frame by frame. An `IParameterTarget` (`setParameter(name, value)`, optional `parameterNames`) is registered per engine with `services.getParameterRegistry().register(name, target)` or `BaseController.addParameterTarget`. The operations `setParameter` (writes once, immediately) and `animateParameter` (start operations of a timeline action only; ramps `from` to `to`, numbers or equal-length number arrays, eased with one of the 13 `easings`, over the action's progress) go through that registry. The registry (`src/util/parameter-registry.ts`, internal, DOM-free) subscribes to the `update` phase only while it holds bindings. A binding belongs to one run of its action (`TimelineAction.runId`): once the action ends or restarts, the binding is released in the next frame, writing the value at that frame's position on the same timeline and nothing after a switch or when a `set()` on the parameter came after the run was over (`superseded`, decided by call order in `set()`, not by position), so loop wraps and scrubs never accumulate bindings. Per (target, parameter) the last binding wins; a binding whose target is missing waits (warned once). A binding starts when its start operations run, so up to one dispatch interval of a ramp is skipped, never replayed. `LottieController` is a target through its `target` property (`progress` 0..1, `frame`). README "Declarative frame parameters" has the rules.

### Timeline providers (decomposed architecture)

There is no monolithic timeline provider class. `EngineFactory` composes three pieces per timeline from `timelineProviderSettings` in the configuration:

- **`IPositionSource`**: where time comes from. Lifecycle `init`, `activate`, `suspend`, `deactivate`, `destroy`; state is `'active' | 'suspended' | 'inactive'`; reports via `onPosition`, `onBoundaryReached`, `onActivated`. Sources that can seek implement `ISeekable` (check with `isSeekable()`). Clocked sources implement `IFramePositionSource.getFramePosition(frameTime)` (check with `isFramePositionSource()`, exported) to report their position at an animation frame timestamp between their own updates; the engine reads it per frame and falls back to `getPosition()` for other sources. Only clocked sources turn `'end'`/`'start'` boundaries into `'complete'`/`'loop'` frames. `suspend()` of a clocked source may move its position to the exact paused time without emitting it.
  - `RafPositionSource` (requestAnimationFrame clock; `getFramePosition` is the session clock, clamped to `[last tick, duration]`; pause latches the exact time)
  - `VideoPositionSource` (native `<video>` element with `<source>` children; browser-playable media only, no HLS/DASH player; no `options` key since 4.0.0; `getFramePosition` is `video.currentTime` while active; reports the duration before `'end'`)
  - `ScrollPositionSource` (scroll position mapped to time; an offset less than one CSS pixel, or one device pixel when that is larger, from a route reports exactly the route's position, because browsers round scroll snaps; the engine passes the positions through the optional `IPositionSource.setRoutePositions`, `_passRoutePositions`, each time a timeline becomes current)
  - `KeyboardStepSource` (hotkeys-js stepping; binds in the `'all'` scope and never changes the global scope; reports its position on activation like the other sources; in `timeline-switch` mode the engine switches to the previous/next timeline)
  - `BasePositionSource` is the shared base class.
- **`IContainerProvider`**: supplies the DOM container (`DomContainerProvider`).
- **`IPlaylist`**: ordered timeline items (`SimplePlaylist`, with optional `hasItem`).

A timeline may override its type's settings with `positionSource` / `containerProvider` (merged field by field; a different `systemName` replaces them). The merge lives in `src/configuration/timeline-provider-overrides.ts` and is shared by the resolver and `EngineFactory.createTimelineProvidersByUri`. Sources that render their own container (video) are shared per type and per identical merged settings. After any activation the engine reconciles the first reported position like a seek.

Timeline `type` is `'animation'` or `'mediaplayer'`. Position is reported in seconds with fractional values. Actions are dispatched by range: an update from the last position to the new one starts and ends every action whose boundary it crosses (backward jumps reconcile like a seek). `RafPositionSource` ticks every 100 ms by default. Transport commands (`init`, `start`, `seek`, `switchTimeline`, `stop`) run through one queue in call order, and nothing resumes after `destroy()`. Each factory-created engine has its own eventbus unless `options.eventbus` is passed.

Requirements for new position sources: extend `BasePositionSource`, keep state transitions synchronous, make seeking idempotent, release all resources in `destroy()`. `deactivate()` resets the position also when the source is inactive already, because a seek can have moved it (`stop()` relies on that).

### Engine services

Every engine has its own `IEngineServices` (`src/engine-services.ts`): `prefersReducedMotion()` (the factory option `motion`, `'full'` by default, `'system'` reads the media query of the factory window live; never throws, `false` without an engine and after destroy; GSAP layers follow it at every render through `src/util/gsap/calm-animation.ts`, which wraps the eases of the tweens that move something so that a step jumps to its end at its own start), `getPosition()` (`engine.position` at call time, 0 without an active source), `onDispose(callback)` (returns a remover; callbacks run once, in registration order, before the parameter registry is disposed, when every lookup already throws; nothing reachable from this file may import the GSAP loader), `getAction(name)` (throws with a "did you mean" hint), `getImport(name)` (whatever the resource importer provides), `createInstance(name)` (a new instance of a registered class, constructed with the engine's eventbus), `getEngineRoot()`, `onFrame(handler, options?)` and `requestFrame()` (delegate to the engine's frame clock; `EngineServices` tracks the removers and runs the remaining ones on dispose), `getParameterRegistry()` (one `ParameterRegistry` per engine, created on the first call, wired to these services' `onFrame` and `requestFrame` and to `engine.currentTimelineUri`, disposed first on dispose), `getRoutes()` (`engine.routes`), `getCurrentRoute()` (`engine.currentRoute` at call time; a `timeline-route-change` listener reads it again instead of trusting the event's name, which can be stale or, on a shared eventbus, another engine's), `getRouteHref(name)` (the route's URL hash: the `RouteHistoryAdapter.prefix` the factory passes through `setRouteHashPrefix`, `'#/'` without `routeHistory`; throws for an unknown name), and `navigateToRoute(name, options?)` (throws synchronously for an unknown name with a "did you mean" hint; otherwise starts `engine.navigate` and returns nothing, because an init action awaiting it would deadlock the transport queue; a rejection is logged and broadcast as `engine-command-error` `['navigate', error]` on the services' eventbus). `EngineFactory.createEngine` creates an `EngineServices`, passes it to `ConfigurationResolver` (which hands it to every action it constructs), supplies the action lookup and the engine once they exist, and disposes it when the engine is destroyed (every lookup throws afterwards). Operations reach it as `this.services`, controllers as the second argument of `attach(eventbus, services)`, host code as `IEngineFactoryResult.services`. These lookups never go through the eventbus, so they answer for the right engine also when several engines share one. `createUnavailableServices(context)` gives services whose every lookup throws (used by the linter and `createDefaultScope`).

### Actions

- `Action` runs `startOperations`.
- `EndableAction` adds `endOperations`.
- `TimelineAction` adds a `duration: {start, end}` and is scheduled by the engine. Its `runId` counts its starts (0 before the first) and is incremented synchronously in `start()` the moment `active` becomes true, so an end and restart within one tick is a new run.
- `addRunCleanup(runId, cleanup)` (required on `ITimelineAction`) calls `cleanup` once, synchronously inside `end()` right after `active` becomes false and before the end operations, in reverse registration order; for a run that is already over it runs at once. It returns a remover; a throwing cleanup is logged and the others run.
- `start(data?, context?)` and `end(data?, context?)` take an optional `IActionRunContext {rootAction, automatic}` (`src/action/types.ts`), threaded through `_runOperations`, `_createScopeStack` and `_pushScope` into the scope's `rootAction` and `automatic`. Without one the action is its own root, automatic only for a `TimelineAction` (`_isAutomaticByDefault`). The engine passes an automatic context for init actions (init and destroy); `ActionRegistryEventbusListener` passes `automatic: PLAYBACK_EVENT_NAMES.has(eventName)` (`src/eventbus/playback-events.ts`, DOM-free, name before the `:topic` suffix); `startAction`/`endAction` pass the caller's context on. Controllers and host code pass none (not automatic).
- Event actions run in response to eventbus events; init actions run once at engine init.

### Operations

An operation is a function typed `TOperation<TInput, TOutput>`. It receives the current `operationData`, is called with `this` bound to an `IOperationScope`, and returns the (possibly transformed) operation data, synchronously or as a promise. Operation data flows through the chain: each operation's output is the next one's input.

```typescript
import type {TOperation} from '@operation/types.ts';

export interface IAddClassOperationData {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * @type=ParameterType:className
   * @required
   * @erased
   */
  className: string;
}

/**
 * Adds the class name to the selected element.
 *
 * @category DOM
 */
export const addClass: TOperation<
  IAddClassOperationData,
  Omit<IAddClassOperationData, 'className'>
> = operationData => {
  const {selectedElement, className} = operationData;
  delete (operationData as any).className;
  selectedElement.addClass(className);
  return operationData;
};
```

**Metadata doc tags** on operation data properties drive `npm run opers-metadata` and the JSON schema:
- `@dependency`: supplied by a previous operation, not by configuration
- `@required`: must be present in configuration
- `@erased`: removed from operation data by this operation
- `@type=ParameterType:<name>`: editor hint for the parameter type
- `@category <Name>` on the operation itself (Animation, DOM, Data, Control, Controller, Form, Text, Utility, ...)

**`IOperationScope`** (`this` inside an operation) carries `action` (the running action, also inside `when` and `forEach` blocks; undefined with `createDefaultScope`), `rootAction` (the outermost action of the run), `automatic` (read-only, true when the engine started the outermost run; `false` with `createDefaultScope`), `bySeek` (read-only, true when a seek started or ended the outermost timeline action, not for playback, `navigate` or a timeline switch; `setFocus` does nothing then), `runId` (timeline actions), `eventbus`, `services` (see Engine services), `operations`, `currentIndex`, loop bookkeeping (`loopIndex`, `loopLength`, `loopStartIndex`, `loopEndIndex`, `newIndex`), `whenEvaluation`, `variables`, `currentItem`, `owner`, and `parent`. `when` and `evaluate` accept arithmetic, `~` (joins texts), comparisons, `&&`, `||`, `!` and parentheses (`src/operation/helper/parse-expression.ts`, operands from `parse-operand.ts`); unknown operands throw. Control-flow operations (`when`, `otherwise`, `endWhen`, `forEach`, `endForEach`, `breakForEach`, `continueForEach`, `startAction`, `endAction`) manipulate this scope.

**Adding an operation**:
1. Check `src/operation/` for an existing operation that already does it.
2. Write the spec first in `src/test/unit/operation/<name>.spec.ts`.
3. Implement `src/operation/<name>.ts` with a `TOperation` export and annotated data interface.
4. Export both the operation and its data interface from `src/operation/index.ts`.
5. Run `npm run metadata` and `npm run generate-schema`.
6. Document with TypeDoc comments.
7. Regenerate the committed `src/operation/README.md`: `npx typedoc --options typedoc-metadata.json` (writes the gitignored `docs.json`, without touching the `docs/` site) and then `npm run generate-readmes`. `src/test/unit/tools/doc-tools/operations-readme.spec.ts` fails when an exported operation is missing from it. The same command pair refreshes `src/controllers/README.md` after a controller change.

### Operation helpers (`src/operation/helper/`)
- `getPropertyChainValue`, `resolvePropertyChain`, `resolveExternalPropertyChain`, `resolvePropertyValues`, `internalResolve`: property path resolution against operation data. `chain-cache.ts` parses chain text once (`getParsedChain`, `parseSegments`, `walkChain`); `expression-cache.ts` caches parsed `when` and `evaluate` expressions. Both caches are cleared when the last engine is destroyed.
- `flow-control-index.ts` holds the block scans used by `when`, `otherwise`, `forEach` and the loop jumps; `flow-control-names.ts` holds the control-flow system names
- `getElementData`, `modifyDimensions`, `attachControllerToElement`: DOM helpers
- `mergeOperationData`, `removeProperties`, `deepCopy`: data helpers
- `getTimelineActionRun`, `isCurrentRun`, `bindGsapLayer` (`bind-gsap-layer.ts`): what `tween` and `runChoreography` share
- `isTimelineAction`: guard for operations that only work in a timeline action (`animateParameter`, `tween`)
- `getGlobals`, `setGlobals`, `clearGlobals` (`globals.ts`) and `setGlobal`, `removeGlobal`: global variable store
- `resolveEventArguments`

### Controllers

Controllers are stateful components attached to DOM elements via the `addControllerToElement` operation. They implement `IController<T>`:

```typescript
interface IController<T extends TOperationData> {
  name: string;
  init(operationData: T): void;
  attach(eventbus: IEventbus, services: IEngineServices): Promise<any> | void;
  detach(eventbus: IEventbus): void;
}
```

Controllers that look up actions, classes or the engine root use `services`; the others can leave the parameter out.

Extend `BaseController`, which provides `addListener`, `addFrameListener(services, handler, options?)` (subscribes to `services.onFrame`, handler bound to the controller), `addParameterTarget(services, name, target)` (registers a parameter target with the engine's parameter registry) and `beginAttach` (detaches first on a second attach), and removes all listeners, frame subscriptions and parameter targets in `detach`. `BaseController` is public: exported directly from `src/index.ts` and `src/runtime.ts` so hosts can write controllers, but NOT from the `src/controllers/index.ts` barrel, which is the built-in controller set of `EligiusResourceImporter`; the metadata generator skips it. Available controllers: `CanvasController` (draws a host renderer registered under `renderers` on a canvas inside the selected element; validated settings `renderer`, `target`, `rendererOptions`, `maxPixelRatio`, `renderWhenHidden`), `DOMEventListenerController`, `KeyboardController` (document-level keys, wins over the play toggle and KeyboardStepSource on a shared key), `LabelController`, `LottieController`, `MutationObserverController`, `PlayToggleController`, `ScrubberController`, `PositionTextController` and `CssParameterController` (see "Player controls" below), `LanguageController` (the `button[value]` elements inside the selected element choose the language, `aria-current` from `request-current-language`; no settings), `NavigationController` (a menu of the routes in one of three forms: the author's `data-route="<name>"` elements inside the selected element when there are any, else copies of `itemTemplate` (`data-route-link`, `data-route-label`, `data-route-index`), else a `ul > li > a` list; the last two show the routes whose `menu` is not `false`; settings `play`, `itemTemplate`, `currentClass`, in that order because Eligian passes them by position; all forms go through `_addItem`, which records every change in `_undo`, so detach restores the author's elements exactly and only removes what was rendered; anchors have the href `services.getRouteHref(name)` and leave a click with a modifier key or another button to the browser, `button`/`input` rely on the native key click, other elements get `role`, `tabindex` and an Enter/Space handler that stops propagation, because the play toggle only leaves Space to links and buttons; activating calls `services.navigateToRoute`; the current route's items get `aria-current="page"` and `currentClass` (default `current-menu-item`), from `services.getCurrentRoute()`, read again on every `timeline-route-change` (the event is only a trigger); `translationKey` text through an internal `LabelController` from `services.createInstance`), `PinnedLabelController` (pins the selected DOM label to a world point or named anchor that a CanvasController `target` projects; settings `target`, `anchor` (number array or anchor name), `translationKey` (text through an internal `LabelController`); writes only `position`, `left`, `top`, `transform` and `visibility` inline and restores them on detach), `ProgressbarController`, `SubtitlesController`. **Configuration keys** (spec 008 decision 21): every built-in controller declares `static readonly configurationKeys = [...] as const satisfies readonly (keyof <data interface>)[]`, the keys a configuration sets for it (never a `@dependency` key). After a successful attach `addControllerToElement` deletes those that the configured operation data of that step or an earlier one in the list set, so they do not leak to the next controller in the same list; a value an earlier operation produced (`json` from `loadJson`) stays. Nothing is erased when `init` or `attach` fails. Controllers therefore copy the data in `init` instead of keeping the passed object. `TControllerClass.configurationKeys` is optional: a host controller opts in by declaring it. `src/test/unit/controllers/configuration-keys.spec.ts` checks every list against the generated metadata (LottieController against a literal, because the generator drops inherited properties).

**Captions**: `VideoPositionSource` makes one `<track kind="captions">` per entry of `tracks` and writes every track's `mode` itself (one `showing` at most, the rest `disabled`, so only that file is requested). `CaptionsEventbusAdapter` (`src/adapters/`) passes the locale to every source that implements `ICaptionSource` (`isCaptionSource`), switches them all on `captions-toggle-request`, broadcasts `captions-change` and answers `captions-state-request` for the current timeline; `CaptionsToggleController` is the button. jsdom has no `HTMLTrackElement.track`, so the source guards for it.

**Player controls** (4.9.0): `PlayToggleController`, `ScrubberController` and `PositionTextController` treat eventbus events as triggers only and read the engine again with `readPlayback` (`src/controllers/helper/playback.ts`): play state from `timeline-play-state-request`, duration (0 when unknown or infinite), position from the services. `EngineEventbusAdapter` answers `'ended'` when the engine is stopped and nothing has moved or started it since `timelineComplete` (`_reachedEnd`); the engine itself is back at 0 then, so `readPlayback` gives the duration as position. While `timeline-complete` is dispatched the source is still active, so the button reads the state in a microtask, which also keeps a loop at `playing`. A switch that plays on emits no `timeline-play`, only `timeline-firstframe`. The button prevents the `keyup` of Space only when the `keydown` was prevented by another handler (Firefox clicks otherwise). The scrubber sends one seek at a time (`_running`, `_wanted`) and gives up waiting on `timeline-seeked`, an `engine-command-error` for `seek`, a stop, a switch, or after 500 ms, because the engine ignores or supersedes some seeks without an event. Releasing the handle sends the waiting seek before `timeline-play-request`, so the transport queue orders them. `helper/restore-element.ts` remembers attributes and inline style properties for detach, `helper/time-text.ts` has the `{{position}}` placeholders. `CssParameterController` registers its element as a parameter target and writes `--<parameter>`. Specs: the unit specs, `src/test/integration/player-controls.spec.ts`, and `specs/011-player-controls/browser-checklist.md` for dragging, touch and keys.

**Renderers**: `CanvasController` (`src/controllers/canvas-controller.ts`) drives an `IRenderer` (types in `src/controllers/types.ts`) from the frame clock in the `'render'` phase; `PinnedLabelController` places labels in the `'overlay'` phase through the `IProjectionTarget` the canvas registers under its `target` (internal guard `src/util/guards/is-projection-target.ts`). README "Canvas rendering" and "Labels pinned to 3D points" have the contracts and the manual browser checklist.

**Adding a controller**:
1. Write the spec first in `src/test/unit/controllers/<Name>.spec.ts`.
2. Implement `src/controllers/<name>-controller.ts` extending `BaseController`, with an annotated operation data interface (same doc tags as operations) and `static readonly configurationKeys`. Copy the data in `init`; make `detach` idempotent and safe after a partial `attach` (`addControllerToElement` detaches a controller whose attach failed).
3. Register it in `src/controllers/index.ts` (that makes it a built-in name, exported from `eligius` and `eligius/runtime`), run `npm run ctrls-metadata`, and regenerate `src/controllers/README.md` (see step 7 of "Adding an operation"). `configuration-keys.spec.ts` and the lint `conformance.spec.ts` must stay green.
4. Record the new built-in name as Breaking in `CHANGELOG.md` (a host controller with that name is rejected without `override`) and add it to the controller list above.

### Developer tools

Contract in `src/devtools-types.ts`, README "Developer tools".

- `createEngine` ends with `_registerWithDevtools`: `window.__ELIGIUS_DEVTOOLS_HOOK__.registerEngine(...)` when a tool installed that hook on the factory window, before `init()`. A throwing hook is logged.
- `services.operationObserver` (optional, per engine, cleared by `dispose()`) watches operations. `Action._runOperations` reads it once per run and creates an `ObservedRun` (`src/action/observed-run.ts`, internal) only when it is set; `executeOperation` gets that as its last parameter. **Without an observer an operation must cost no more than one check of a local variable**: do not capture loop variables such as `scope` in the closures of `executeOperation`, that allocates per operation. Compare `npm run bench` before and after a change there.
- `startAction` and `endAction` pass their scope as `IActionRunContext.caller`; only `ObservedRun` reads it (it becomes `IOperationRun.caller`), it is not on the operation scope.
- Raise `IDevtoolsEngine.protocolVersion` when a change of the contract breaks existing tools.

### Eventbus

`Eventbus` (`src/eventbus/`) is a typed pub/sub bus. `IEventbus` provides `on`, `off`, `once`, `broadcast`, `broadcastForTopic`, `onRequest`, `request`, `requestForTopic`, `registerEventlistener`, `registerInterceptor`, `clear`, and optional `reportError` (lets controllers report action failures through the same path). A throwing or rejecting handler, listener or interceptor never stops dispatch or throws into the broadcaster; it is logged and passed to the optional `onHandlerError` constructor option. Request responders still throw to the requester. Event names and argument tuples are typed through `EventMap` and `EventName`, generated from the interfaces in `src/eventbus/events/`.

```typescript
eventbus.broadcast('timeline-seek-request', [5.0]);
eventbus.on('timeline-seek-request', position => {
  // position: number
});
```

`ActionRegistryEventbusListener` dispatches eventbus events to registered event actions. The engine registers no interceptor of its own; `registerInterceptor` is there for host code.

**Adding an event**:
1. Create `src/eventbus/events/<event-name>.ts` exporting an interface with `name: '<event-name>'` and `args: [label: Type]` (labeled tuple).
2. Mark internal events `@private` in the JSDoc so they are excluded from metadata.
3. Export it from `src/eventbus/events/index.ts`.
4. Run `npm run events-metadata`. This regenerates `src/eventbus/events/types.ts` (including `RequestMap`) and `src/eventbus/events/metadata/`, and fails when an event file is missing from `src/eventbus/events/index.ts`. Request events declare the responder's `args` and a `returns` type.

Conventions: kebab-case names, category prefix (`timeline-`, `request-`, `language-`), `-request` suffix for request/response pairs, labeled tuple args, `[]` for no args.

### Adapters

`src/adapters/` holds the glue between components and the eventbus so that neither depends on the other directly: `EngineEventbusAdapter` (engine events to eventbus and back), `EngineInputAdapter`, `LocaleEventbusAdapter`, `CaptionsEventbusAdapter`. All implement `IAdapter`. `EngineFactory.createEngine` wires them up and the returned `destroy()` tears them down. `EngineInputAdapter` is configured through `IEngineFactoryOptions.input` (`playToggle`, `resize`, `scope`); with several engines on a page one key press toggles a single engine. `RouteHistoryAdapter` (`src/adapters/route-history-adapter.ts`, exported) keeps the factory window's URL hash (`#/<route name>`, `IRouteHistoryOptions.prefix`) in step with the engine's routes; `EngineFactory` creates one per engine only with `IEngineFactoryOptions.routeHistory` (`true` or `IRouteHistoryOptions`, default off), connects it in `createEngine` (so `popstate`/`hashchange` listeners and the window claim exist before `init()`), adds it to the adapter list before `EngineInputAdapter` (so a failing later `connect()` disconnects it), and disconnects it synchronously in the returned `destroy()` and on `destroyed`. It writes what each `routeChange` asks for (`push`, `replace` coalesced to one per 250 ms, `none`), reads the hash on `initialized` (the deep link, `navigate(name, {history: 'none'})`, which runs as the transport command after the init task, so it lands right after `init()` resolves and before a `start()` called then), and follows Back/Forward with history `none`. A push navigation already pending at `initialized` (`engine.pushNavigationPending`, a click during init) wins over the initial hash; an automatic (replace) one, such as an event action on the `'init'` route change, does not. While a URL-following navigation is unsettled, replace writes are held (restored to the current route once it settles); a push first flushes a pending trailing replace onto the entry it leaves. One adapter per window owns the URL (`src/adapters/url-owner-registry.ts`, internal WeakMap); a second warns once and stays inert. An engine without routes never touches the URL. Integration: `src/test/integration/route-history.spec.ts`. `LanguagePreference` (`src/adapters/language-preference.ts`, internal, not an `IAdapter` because it is needed before the locale manager exists) implements `IEngineFactoryOptions.languagePreference` (default off): `createEngine` passes `chooseFirst()` (`?lang=`, then local storage, then the configured language) to the `LocaleManager` as `locale`, and `follow(localeManager)` writes each later `change` to storage and, with `replaceState` on the query only, to the address; `disconnect()` runs next to that of the route adapter and when `createEngine` throws. It has its own window owner map, so it works next to `routeHistory`. It never sets a `lang` attribute, by decision of the owner: that of `<html>` belongs to the host. Integration: `src/test/integration/language-preference.spec.ts`.

**Messages between presentations**: `MessageAdapter` (`src/adapters/message-adapter.ts`, exported) exists only when the configuration has `messages` (`IMessagesConfiguration`: `channel`, `declarations` with `name`, `argumentTypes`, `kept`). It opens a transport in `connect()` (`IEngineFactoryOptions.messages`: default `createBroadcastChannelTransport`, `{transport}`, or `false` for none), sends `hello`, and broadcasts what arrives as the eventbus event `message` with the name as the topic, held until `initialized`. `EngineServices.sendMessage` goes to its `send` (set with `setMessageSender`; without `messages` it throws, also with `messages: false` a wrong name or argument does). Rules shared by the resolver, the linter and the adapter: `src/messages/message-declarations.ts` (DOM-free). What arrives is never trusted: checked against the declaration, dropped with a warning, at most 10 warnings; a message never repeats a value, which can be user data. Kept messages have one owner, the engine that sent the last one, and only that one answers a `hello`; an answer never overwrites a kept message sent or received since `connect()`. A send with `bySeek` only passes for `kept`. `destroy()` stops receiving first and closes the channel after the end operations. The channel name has no page address in it: presentations on one channel usually have different addresses. Integration: `src/test/integration/messages.spec.ts` (channels in memory: `src/test/fixtures/message-transport-factory.ts`).

### Locale

`LocaleManager` (wrapping rosetta) implements `ILocaleManager`. It starts in `locale` (default `defaultLocale`, which stays the fallback), also when that locale is loaded later. `LocaleLoader` loads locale data, including `ILocaleReference` entries that point to external files. Configuration uses a `locales` object; labels are looked up with dot-notation `translationKey` values (used by `LabelController`). Language codes are typed as `TLanguageCode` (`xx-XX`). The old `LanguageManager` and `labels` array were removed in 2.2.0; see `CHANGELOG.md`.

### Configuration

- JSON configurations are validated against `jsonschema/eligius-configuration.json`, generated from `src/configuration/types.ts` by `npm run generate-schema`. Published at https://rolandzwaga.github.io/eligius/jsonschema/eligius-configuration.json.
- `ConfigurationResolver` turns an `IEngineConfiguration` into an `IResolvedEngineConfiguration` with operations and controllers resolved to functions and classes. Configuration is immutable after resolution.
- Invalid configuration must fail fast with a message naming the JSON path.
- `routes` (`TRouteConfiguration[]`: `name`, `timelineUri`, exactly one of `action` or `position`) is checked and resolved by the DOM-free `src/configuration/route-resolution.ts`: `assertRouteShapes` runs first in `ConfigurationResolver.process` (before placeholders, so the list and names cannot be placeholders), `resolveRoutes` after `resolveTimelines` into frozen `IResolvedRoute {name, timelineUri, position}` (an action route gets the action's `duration.start`). The rules (URL-unreserved unique names, no ambiguous or zero-length action, no two routes at one position on a timeline, position within a non-`mediaplayer` duration) and their user docs are in README "Routes and deep links"; the linter reports them as `E001` with the path.

**Linting** (`src/lint/`, entry `eligius/lint`): `lintConfiguration(configuration, options)` deep-copies the configuration, runs the real resolver with a metadata-backed stub importer (`lint-importer.ts`) and reports its error as `E001` with its JSON path (`ConfigurationPathError`; paths are written with `childPath`, `src/util/json-path.ts`), then runs the rules in `rules.ts` over every operation list (`operation-lists.ts`). Codes: E101 flow structure, E111/W111 required, E120 literal union, E130/E131 `when` or `evaluate` expression, E140/E141 forbidden chain segment and `__proto__` key, E160/E161/W160 `setData` target (E161: the run context, `RUN_CONTEXT_KEYS`, which `setData` refuses at run time), E310 `requestAction` name, E320 `CanvasController` `renderer` outside the `customRenderers` option (only when that option is given; keyed on the last literal `getControllerInstance` of the list), E321 literal `runChoreography` `choreography` outside the `customChoreographies` option (only when given, did-you-mean), E340 `tween` or `runChoreography` outside the start operations of a timeline action (neither E321 nor E340 for a host operation that replaces it through `customOperations`), E341 a refused var in `from` or `to` of a `tween`, a timing key in `from` next to a `to`, or a missing duration in an action without an end (`findTweenVarsProblems` from `src/util/gsap/tween-vars.ts`, so that module stays DOM-free), E342 `tween` with neither `from` nor `to`, E330 literal `navigateToRoute` `routeName` that no route has (names from `routes[].name`, did-you-mean), W331 `navigateToRoute` in a list that re-runs on every seek or deep link (`automatic-lists.ts`: timeline and init start and end operations, event actions on `timeline-time`, `timeline-route-change`, `timeline-current-timeline-change` and `timeline-firstframe` (`EVENT_REASONS`; they run on every seek or deep link), and transitively the actions those request by a literal `requestAction` name followed by `startAction`/`endAction` and the event actions on an event they broadcast with a literal `broadcastEvent` name and topic; one message per case; event actions on `timeline-complete`, `timeline-restart` and other events are not seeded), W110 dependency, W150 chain in a non-resolving field (table in `resolving-fields.ts`, kept in sync with the operation sources by `src/test/unit/lint/conformance.spec.ts`), W151 `$operationdata` read nothing provides. Data-flow rules only fire for lists that start with empty data (timeline and init actions) and stop after an undescribed operation. The seeded corpus (`seeded-corpus.spec.ts`) and the resolver parity suite (`resolver-parity.spec.ts`) are the exit criteria of spec 007 Phase 3.

`ConfigurationResolver` reports the E101 shapes as warnings (`IConfigurationResolverOptions.onWarning`, console by default) through `findFlowControlProblems` in `src/operation/helper/flow-control-structure.ts`, shared with the linter. They become errors in the next major version.

**Schema update process**: change the types in `src/configuration/types.ts`, run `npm run generate-schema`, verify existing configurations still validate, update docs. Breaking schema changes need a major version bump.

**Fluent API** (`src/configuration/api/`): `ConfigurationFactory` with `ActionEditor`, `EndableActionEditor`, `TimelineActionEditor`, `OperationEditor`, `SubtitleEditor`, `TimelineProviderSettingsEditor`, and `ActionCreatorFactory`.

```typescript
import {ConfigurationFactory} from 'eligius';

const factory = new ConfigurationFactory();
factory
  .init('en-US')
  .setContainerSelector('#app')
  .addTimeline('main', 'animation', 60, false, '#timeline');

factory
  .createTimelineAction('main', 'ShowTitle')
  .addDuration(0.5, 3)
  .addStartOperation('selectElement', {selector: '#title'})
  .next()
  .addStartOperation('animateWithClass', {className: 'show'})
  .next()
  .end();

const config = factory.getConfiguration();
```

`next()` returns to the action creator; `end()` returns to the `ConfigurationFactory`. Unknown operation names throw unless declared through `new ConfigurationFactory(config, {customOperations: [...]})`.

**Custom resources**: `new EligiusResourceImporter({operations, functions, controllers, templates, json, renderers, choreographies, override})` registers host code for the engine (`customFunction`, `getImport`, `template:`, `json:`, controllers, `CanvasController` renderers, GSAP choreographies). Built-in names cannot be shadowed without `override: true`; `override` never applies to renderers and choreographies. `createImporter({engines, operations, controllers, providers, functions, templates, json, renderers, choreographies})` builds an importer from explicit maps only (no built-ins, no `override`; `engines` defaults to `{EligiusEngine}`). Names are unique across all maps. Both importers have `getRendererNames()` and `getChoreographyNames()` (optional on `IResourceImporter`), which the resolver uses to reject a renderer or choreography named as an operation or provider `systemName`. A renderer is a class whose prototype has `setup`, `render` and `dispose` (`TRendererClass`, constructed with the eventbus); a choreography is a class whose prototype has `build` (`TChoreographyClass`, constructed without arguments; the types in `src/util/gsap/types.ts` are exported type-only from `eligius` and `eligius/runtime`); the shape checks are shared in `src/importer/registration-shape.ts`. Shaders are `template:` names inside `rendererOptions` (not sanitised, for renderers only). See README "Extending Eligius" and "Smaller bundles".

## Utilities (`src/util/`)

- Guards: `isString`, `isObject`, `isPlainObject` (cross-realm safe; `deep-copy.ts` re-exports it), `isFunction`, `isPromise` (null-safe)
- Strings: `dashToCamelCase`, `camelCaseToDash`, `uppercaseFirstChar`
- Data: `mergeIfMissing`; `clearGlobals` and `clearJsonCache` are exported and run when the last engine is destroyed
- `applyOperation` and `createDefaultScope`: run a single operation with a fresh scope (used by operation specs)
- `animationInterval`: RAF-based interval helper (its callback receives elapsed milliseconds since start)
- `easings` (13 easing functions keyed by `TEasingName`) and `interpolateValue(from, to, t, out?)` (`easing.ts`, exported): used by `animateParameter`
- `ParameterRegistry` (`parameter-registry.ts`, internal): the per-engine registry behind `services.getParameterRegistry()`
- `sanitizeHtml`: allowlist HTML sanitizer used before inserting translation or subtitle text into the DOM (internal, not exported)
- `TypedEventEmitter`: typed emitter used by the engine and position sources

## Design Rules

### State
- Engine state is owned by `EligiusEngine`; time comes from the active `IPositionSource`.
- State transitions are synchronous. Seeking is idempotent.
- Avoid global state. Share data between operations through operation data and `IOperationScope`; share across modules through the eventbus.

### Performance
- Timeline tick processing must stay under 16ms. Never block the RAF loop.
- Batch DOM operations to limit reflow.
- Long-running timelines must not accumulate memory. Remove listeners and DOM references on `detach`/`destroy`.

### Error handling
- Operations throw with the operation name and relevant data in the message. Errors must not corrupt engine state.
- Configuration errors pinpoint the JSON path and suggest a fix.

### Security
- Never execute arbitrary code from configuration. Guard against prototype pollution when resolving property chains.
- Sanitize user-provided content before inserting it into the DOM.
- Never log configuration secrets or user data.

### Public API stability
- Public API changes require a major version bump; new exports or optional parameters are minor.
- Deprecate for one major version before removal.
- Internal APIs are not exported from `src/index.ts`.
- Record breaking changes and migration steps in `CHANGELOG.md`.

### TypeDoc
All public APIs carry TypeDoc comments with `@param`, `@returns`, `@throws`, and an `@example` for non-trivial APIs. Operations use `@category`. Docs are generated into `docs/` by `npm run typedoc` (two configs: `typedoc.json` and `typedoc-metadata.json`). `docs/` is not committed: `.github/workflows/docs.yml` runs `npm run metadata` and `npm run docs` on every push to `main` that touches code or doc config (or by hand, `workflow_dispatch`) and deploys the result to GitHub Pages, which must have its source set to "GitHub Actions".

## Research and Documentation Standards

Use the Context7 MCP tools (`mcp__context7__resolve-library-id`, `mcp__context7__get-library-docs`) before writing code against external libraries (jQuery, lottie-web, Vitest, TypeScript, hotkeys-js, rosetta). Training data goes stale; Context7 serves versioned docs. Check the version in `package.json` first and ask Context7 for that version.

## Feature Workflow

Feature work is workflow based. Speckit was removed on 2026-12-19; do not propose it. Older specs in `specs/001`–`006` still have speckit-shaped `plan.md`/`tasks.md` files, which are history only.

Workflows are scripts in `.claude/workflows/*.js`, run with the Workflow tool by name (e.g. `codebase-audit`). Each script exports a `meta` (`name`, `description`, `whenToUse`, `phases`) and orchestrates subagents in phases. The existing ones are the templates:

- `aot-compiler-plan.js`: feature research. Parallel code readers, then planners with opposite angles, adversarial critics, and a roadmap synthesizer. The main agent writes the returned data into `specs/<nnn>-<feature>/` (`research.md`, `plans.md`, `critiques.md`, `roadmap.md`, a `README.md` with the verdict, `phase-<n>/` folders during implementation). See `specs/007-aot-compiler/`.
- `codebase-audit.js`: periodic health check (module auditors, expansion proposers, verification, judge).
- `verify-bugs.js`: adversarial verification of reported bugs, one skeptic per report.

For a new feature: copy the shape of `aot-compiler-plan.js` into a new `.claude/workflows/<feature>.js` with the feature idea and the hypotheses to test, propose it to the owner with its phases and rough agent count, and run it only after they agree. Implementation then proceeds phase by phase from the roadmap, each phase with its own exit criteria and tests. Update this file when a feature adds operations, controllers, events, aliases, or scripts.

## Additional Resources

- [Eligius Documentation](https://rolandzwaga.github.io/eligius/)
- [JSON Schema](https://rolandzwaga.github.io/eligius/jsonschema/eligius-configuration.json)
- [Eligian Language](https://github.com/rolandzwaga/eligian) (DSL for Eligius)
- [TESTING-GUIDE.md](specs/TESTING-GUIDE.md)
- [CHANGELOG.md](CHANGELOG.md)

<!-- MANUAL ADDITIONS START -->
<!-- Add any project-specific guidelines that don't fit above categories here -->
<!-- MANUAL ADDITIONS END -->

## TypeScript Navigation (typegraph-mcp)

Use the `ts_*` MCP tools before `rg`/`grep` for TypeScript navigation and Effect-aware editor feedback. They resolve through barrel files, re-exports, and project references; return semantic results instead of string matches; and expose TSGo LSP hover, diagnostics, and code actions when available.

- Point queries: `ts_find_symbol`, `ts_definition`, `ts_references`, `ts_type_info`, `ts_navigate_to`, `ts_trace_chain`, `ts_blast_radius`, `ts_module_exports`
- TSGo LSP tools: `ts_hover`, `ts_layer_hover`, `ts_effect_diagnostics`, `ts_code_actions`
- Graph queries: `ts_dependency_tree`, `ts_dependents`, `ts_import_cycles`, `ts_shortest_path`, `ts_subgraph`, `ts_module_boundary`
- Agent helpers: `ts_project_info`, `ts_document_symbols`, `ts_symbol_overview`, `ts_dead_exports`

`ts_navigate_to` searches exported symbols by default and returns exact counts. Pass `includeLocals` to also reach non-exported locals and class members — that half is capped at 256 and sets `localsTruncated`; never compare counts from a truncated result. Pass `file` to also search one file's document symbols, the only way to find object-literal keys such as RPC handler maps. `maxResults` (default 10) trims the returned list only — the counts always describe the full result set.

Use `ts_project_info` once at the start of a session to confirm the project root, tsconfig, backend, and graph/index sizes. Use `ts_document_symbols` for route tables, RPC handler maps, and object-literal keys in a known file. Use `ts_symbol_overview` as the first pass for change-risk questions. Use `ts_hover` when editor hover presentation matters; on Effect projects it can include expanded Success/Failure/Requirements blocks. Use `ts_layer_hover` for Effect Layer graph hover content. Use `ts_effect_diagnostics` for Effect LSP rule feedback and `ts_code_actions` for available quick fixes/refactors. If `ts_effect_diagnostics` returns `unavailable: true`, the current project is using the plain TypeScript TSGo fallback rather than `@effect/tsgo`; continue with non-Effect semantic tools. Use `ts_dead_exports` for explicit dead-export audits.

Start with TypeGraph MCP before reading entire files or grepping TypeScript. Use `rg`/`grep` for non-TypeScript assets, docs, config, and broad syntactic discovery when there is no symbol/type/navigation question.
