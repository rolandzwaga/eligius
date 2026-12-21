# Spec 009: Routing for linear presentations, roadmap

Date: 2026-12-20. Branch: `feat/routing`. Target release: eligius 4.5.0 (minor; breaking changes are allowed because Eligian is the only consumer, and they are recorded in CHANGELOG.md).

## Summary

A configuration declares a top-level `routes` array. Each route is a named place on a timeline: either the start of a named timeline action (recommended, D4) or a fixed position (fallback, D4). The DOM-free `ConfigurationResolver` validates the array, reporting a JSON path in every error, and resolves every route to a frozen `{name, timelineUri, position}`. The engine therefore never looks up action names at run time.

The engine provides:
- `routes`;
- `currentRoute`, the last route at or before the committed position on the current timeline;
- a `routeChange(route, previous, cause, history)` event;
- `navigate(name, {history})`, ONE task in the transport queue. At run time it decides between a seek on the current timeline and a switch to another timeline that keeps the play state, so a deep link never autoplays.

With `routeHistory: true` on `EngineFactory`, the `RouteHistoryAdapter` connects to the factory's own window. It reads `#/<route>` on `initialized` and navigates there, after the init actions and before any `start()` the host calls after `await init()`. It obeys the history mode the engine reports: push only for user navigation, replace for everything playback-like (D3). It turns Back, Forward and edited hashes into navigations that never write. One engine per window owns the URL.

A fire-and-forget `navigateToRoute` operation lets configuration buttons (and Eligian) create Back entries.

Phase 1 delivers all of this on its own. Phase 2 adds tooling reach (eventbus event, lint). Phase 3 rebuilds the NavigationController menu from routes and removes the legacy navigation code.

### Hypothesis verdicts

| | Verdict | Consequence |
|---|---|---|
| H1 (a seek rebuilds everything) | PARTLY TRUE. Reconcile starts every action covering the target, including controllers it attaches (eligius-engine.ts:2138-2153). It never starts or ends actions lying wholly before the target, and it does not replay their DOM/global/variable changes, their broadcasts to event actions, `animateParameter` end values or language switches. An active covering action is not restarted. | No replay mode. The README documents the authoring rule: state must live in actions that cover the route position, or in open-ended actions. |
| H2 (navigating to `action.start` starts it) | TRUE. `coversPosition` has an inclusive start and exclusive end (:302-314). Actions ending exactly there end first. Actions sharing the start begin in configuration order. Other timelines work through the switch reconcile. Exception: zero-length actions are never started by a seek. | Action routes resolve to `duration.start`. The resolver rejects routes onto zero-length actions and ambiguous action names. |
| H3 (tracking costs nothing) | TRUE. Each tick already does a binary search (`upperBound`) and allocates for the eventbus. A cached-index bracket check plus a fallback binary search over a prebuilt array allocates nothing. | Proved with a deterministic "1000 updates inside a route, no emission" test. No bench gate. |
| H4 (all sources) | TRUE WITH CAVEATS. RAF: fine. Video: seek while paused works and `play()` may reject `NotAllowedError`. Reconcile uses the requested position. The duration is only known at run time. Scroll: seek scrolls instantly, but only when layout exists. Keyboard: seek stores the position, and the first key press after start reconciles. | Run-time duration check in navigate. Cross-timeline navigate keeps the play state. Caveats go in the README and the 1.13 matrix tests. |
| H5 (removal breaks only Eligian; DSL can express routes) | Removal: TRUE, deferred to phase 3. DSL: NOT YET. Eligian names timeline actions `timeline-action-<start>-<end>` (eligian timeline-transformer.ts:938), so it must emit POSITION routes. It needs a `route` element, a `navigate to route` verb and a bundler opt-in (runtime-bundler.ts:251 passes no factory options). | Covered by the Eligian hand-off document (1.14). |

## Decision record

### Fixed owner decisions (not reopened)
- **D1.** The URL holds the route name only (`#/chapter-2`). Reload starts at the route. The parser reads only the text up to the next `/`, so a later offset (`#/chapter-2/12.5`) stays possible.
- **D2.** Hash URLs. The adapter uses only `windowRef.location.hash`, `windowRef.history` and `windowRef` listeners, never the global window, so it works in iframes.
- **D3.** Only user-started navigation pushes. Playback crossing a route replaces. In this design, `engine.navigate()` defaults to `history: 'push'`. Every other cause (`playback`, `seek`, `switch`, `stop`) reports `replace`, and `init` reports `none`.
- **D4.** A route targets an action start (`action`) or a fixed position (`position`), exactly one of the two.

### What was taken from which plan
- **Plan A:** phase 1 scope; `routeChange` emitted at the position commit inside `_seekSourceAndReconcile` and `_switchTimeline` (not in the `seek().then` chain); rollback of the URL after a rejected navigation; checks before deactivation, so a failed cross-timeline navigation leaves the current timeline untouched; a fake-window adapter spec; optional `IResolvedEngineConfiguration.routes`; the position-source matrix increment.
- **Plan B:** URL-unreserved route names; reading the hash on `initialized`; split resolution and validation increments; the exact seek also at position 0 on a re-entered timeline; the browser checklist and Eligian hand-off documents; test-local controllers for the `add-controller-to-element` json-sharing test (phase 3); the `timeline-`-prefixed eventbus event.

### What the critics changed
1. **History intent travels through the engine** (navigation critic, fatal flaw of Plan A). `navigate(name, {history})` plus a 4th `routeChange` argument `history: 'push' | 'replace' | 'none'`. The adapter only obeys it. A popstate-driven navigation passes `'none'`, so even a superseded cross-timeline switch that completes later can never push. `cause` keeps meaning *why* the route changed (API critic).
2. **Emission at commit** (navigation critic, fatal flaw of Plan B). A playing source keeps ticking while end operations run, so emitting after `seekComplete` let a `playback` replace swallow the user's push.
3. **Resume decided at call time** (navigation critic, Plan B's continuation fatal flaw). `resume = playState === 'playing'` is captured when `navigate()` is called, combined with the play token. RAF and video deactivate themselves in the same callback as their final position (raf-position-source.ts:296-310, video-position-source.ts:755-773), so reading `previousSource.state` after an await is wrong. Plan B's autoNext-replacement continuation is cut entirely.
4. **`engine.routes` exists before `init()`** (API critic, both plans). It is frozen from `configuration.routes ?? []` in the constructor (eligius-engine.ts:549). Only the per-timeline tables are built in `_createTimelineLookup` (:1754), which runs from `init()` (:1229). Adapters connect before `init()` (engine-factory.ts:318).
5. **Placeholders** (API critic). The lint importer resolves an undeclared `json:` to `{}`, so the list shape and the route names are validated *before* `resolvePlaceholders`. The name pattern excludes `:`, so a placeholder name is rejected identically by the resolver and the linter.
6. **`timelineFlow`** (API critic). No resolver migration error: it would have an empty lint path once the key leaves `TOP_LEVEL_KEYS`, and the generated schema already rejects it (`additionalProperties: false`).
7. **History API hygiene** (navigation critic). replaceState writes are coalesced (at most one per 250 ms, with a trailing write of the latest hash) and every history call is wrapped in try/catch, because WebKit and Firefox throw `SecurityError` when the API is called too often. Popstate cancels a pending trailing write, so it cannot land on the wrong entry.
8. **Dead Back presses** (navigation critic). Back to an empty or bare-prefix entry navigates to the home route (`routes[0]`). Back to an entry that names the current route rewinds to the route start instead of doing nothing. The empty initial entry is tagged with the init route on `initialized`.
9. **Popstate and hashchange dedupe per traversal** (navigation critic). It is not a persistent "last handled name": popstate remembers its hash, and only the immediately following hashchange with the same hash is skipped.
10. **Events before `initialized` are ignored and the hash is read on `initialized`** (navigation critic). This means a click during a slow video init is not overridden by a stale initial hash, and a popstate before `init()` never calls a rejecting navigate.
11. **`navigateToRoute` in phase 1** (value critic), with no configuration-level history field (API critic). Inside a timeline action it replaces; elsewhere it pushes. It uses `ParameterType:string`, so Eligian's validator needs no change.
12. **Cuts:** Plan B's `INavigateOptions.cause`, services `onRouteChange`/`getCurrentRoute` and `BaseController.addRouteListener` (only phase 3 needs `getCurrentRoute`), `ParameterType:routeName`, the bench exit gate, the required resolved `routes`, and the NavigationController rewrite and legacy removal from the routing delivery (they are now phase 3). RoutingController removal also moves to phase 3. Phase 1 documents that it must not be combined with `routeHistory`.
13. **Factory option as an object from the start** (API critic): `routeHistory?: boolean | IRouteHistoryOptions` with `prefix` (default `'#/'`), so a page with its own `#/` hash router can use `'#!/'`.
14. **Increment sizes** (value critic). Phase 1 has 14 increments, re-estimated at about 7 days.

## Goals and non-goals

### Goals (phase 1)
- Deep links: `page.html#/chapter-2` lands on `chapter-2` after the init actions and before a `start()` called after `await init()`, on any timeline, without autoplay. This includes Eligian's `engine.init().then(() => engine.start())` sequence.
- Back and Forward between places. Only `navigate` with history `push` adds an entry. Playback, seeks, switches, stop and loop wraps replace the current entry, so a long presentation adds no entries by itself.
- Typed, schema-generated `routes` with path-cited resolver errors, DOM-free and reachable from `src/lint.ts`. Route errors arrive in the linter as E001 with a correct path.
- `engine.navigate`, `engine.routes`, `engine.currentRoute` and `routeChange`, all correct under supersession (the last call wins).
- Per-tick route tracking with no allocation unless the route changes.
- One URL owner per window, nothing left behind after destroy, the global window never touched.
- `navigateToRoute` for configuration buttons (fire-and-forget, no deadlock from init actions).

### Non-goals
- Branching presentations. User choices or variables that survive a deep link would need a serialisable state snapshot in `history.state` and a restore or replay step. This roadmap does not design for that.
- An exact-resume offset in the URL (D1 defers it; the parser leaves room for it).
- Path URLs (D2).
- A replay-from-0 navigation mode (H1 gap); the authoring rule is documented instead.
- Cross-timeline auto-continuation (NavigationController `autoNext` replacement).
- Document title updates and scroll restoration management (documented only).
- A takeover of the URL by a second engine after the owning engine is destroyed (the second engine stays inert).
- Changing `switchTimeline`, `seek` or `request-timeline-uri` semantics. `switchTimeline` still always activates.

## API design

### Configuration types (`src/configuration/types.ts`, DOM-free)
Re-exported by `src/index.ts`/`src/runtime.ts` (`export *`), and type-only by `src/lint.ts` and `src/configuration-api.ts` (`export type *`). No entry file edits are needed.

```ts
export interface IRouteConfigurationBase {
  /** URL-safe, unique: a letter or digit, then letters, digits, '.', '_', '~' or '-'. Shown as #/<name>. */
  name: string;
  /** The uri of the timeline the route lies on. */
  timelineUri: string;
}
/** A route at the start of a named timeline action (recommended). */
export interface IActionRouteConfiguration extends IRouteConfigurationBase {
  /** Name of exactly one timeline action on that timeline, not zero-length. */
  action: string;
  position?: never;
}
/** A route at a fixed position in seconds (fallback). */
export interface IPositionRouteConfiguration extends IRouteConfigurationBase {
  position: number;
  action?: never;
}
export type TRouteConfiguration = IActionRouteConfiguration | IPositionRouteConfiguration;

/** A route after resolution. */
export interface IResolvedRoute {
  readonly name: string;
  readonly timelineUri: string;
  /** Seconds; for an action route, the action's duration.start. */
  readonly position: number;
}

IEngineConfiguration.routes?: TRouteConfiguration[];          // replaces timelineFlow
IResolvedEngineConfiguration.routes?: IResolvedRoute[];       // optional; the engine uses `?? []`
// REMOVED: timelineFlow (both interfaces), ITimelineFlow
```

Schema note: ts-json-schema-generator with this repository's options drops the `never` properties and ignores `@minimum`. Action XOR position holds in the schema only through per-branch `additionalProperties: false`. A schema spec asserts this, and the resolver enforces it with paths anyway.

`src/configuration/route-resolution.ts` (internal, DOM-free; imports only types, `@util/find-closest-names.ts` and `@util/guards/*`):
```ts
/** Raw shape check, run BEFORE placeholder resolution. */
export function assertRouteShapes(routes: unknown): void;
/** Full resolution after resolveTimelines; throws `Invalid configuration at routes[i].<field>: ...`. */
export function resolveRoutes(routes: unknown, timelines: readonly IResolvedTimelineConfiguration[]): IResolvedRoute[];
```

### Engine (`src/types.ts`, `src/eligius-engine.ts`)
```ts
export type TRouteChangeCause = 'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop';
/** What a URL integration should do with this route change. */
export type TRouteHistoryMode = 'push' | 'replace' | 'none';

export interface INavigateOptions {
  /** Default 'push'. 'none' for navigations that follow the URL (deep link, Back, Forward). */
  history?: TRouteHistoryMode;
}

EngineEvents.routeChange: [
  route: IResolvedRoute | undefined,
  previous: IResolvedRoute | undefined,
  cause: TRouteChangeCause,
  history: TRouteHistoryMode,   // navigate: options.history ?? 'push'; init: 'none'; others: 'replace'
];

interface IEligiusEngine {
  /** All routes in declaration order; available from construction. */
  readonly routes: readonly IResolvedRoute[];
  /** Route of the current timeline with the greatest position <= the committed position;
   *  undefined before its first route or without routes; kept after a natural end. */
  readonly currentRoute: IResolvedRoute | undefined;
  /**
   * One transport task. At run time: a seek on the current timeline, else a switch that
   * keeps the play state (activates only if the engine was playing when navigate() was called
   * and no start/pause/stop/destroy came after). Supersedes earlier seeks and navigations.
   * Never await it from an operation or an init action (transport queue deadlock).
   * @throws (rejects) before init(); unknown name (did-you-mean); position beyond the source
   *   duration at run time; non-seekable target source with position > 0; activation failure
   *   of a playing cross-timeline navigate (the route has been reached and announced by then).
   * Resolves without effect after destroy() or when superseded before it ran.
   */
  navigate(name: string, options?: INavigateOptions): Promise<void>;
}
```

Internal (not exported):
- `_routesByName: Map<string, IResolvedRoute>` and per-uri tables `{positions: number[]; routes: IResolvedRoute[]}` sorted by position, built in `_createTimelineLookup`.
- `_updateRoute(position, cause, history)`: a fast bracket check on the cached index, then a binary search; it emits only on change.
- `_seekSourceAndReconcile(position, token, route?)`.
- `_switchTimeline(config, position, playToken, options?)`, where options are `{cause, history, mode: 'switch' | 'navigate', resume?}`.
- `_finishSeek(step, token)`, extracted from `seek()`.

### Factory and adapter (`src/types.ts`, `src/engine-factory.ts`, `src/adapters/`)
```ts
export interface IRouteHistoryOptions {
  /** Hash prefix of route URLs. Default '#/'. Must start with '#'. */
  prefix?: string;
}
IEngineFactoryOptions.routeHistory?: boolean | IRouteHistoryOptions;   // default off

// src/adapters/route-history-adapter.ts, exported from src/adapters/index.ts (eligius, eligius/runtime only)
export class RouteHistoryAdapter implements IAdapter {
  constructor(engine: IEligiusEngine, windowRef: Window, options?: IRouteHistoryOptions);
  connect(): void;     // idempotent; inert without routes; claims the window or warns once and stays inert
  disconnect(): void;  // idempotent; removes listeners and timer; releases the claim only if owner; never writes the URL
}
// src/adapters/url-owner-registry.ts (internal): module-level WeakMap<Window, object>; claimWindow / releaseWindow
```

### Services and operation (phase 1, `src/engine-services.ts`, `src/operation/navigate-to-route.ts`)
```ts
interface IEngineServices {
  getRoutes(): readonly IResolvedRoute[];
  /** Fire-and-forget. Throws synchronously for an unknown name; a rejected navigation is
   *  logged and broadcast as engine-command-error ['navigate', error]. Never returns the promise. */
  navigateToRoute(name: string, options?: INavigateOptions): void;
}
// TServicesEngine gains 'routes' | 'navigate'

export interface INavigateToRouteOperationData {
  /**
   * @type=ParameterType:string
   * @required
   * @erased
   */
  routeName: string;
}
/** @category Action */
export const navigateToRoute: TOperation<INavigateToRouteOperationData, Omit<INavigateToRouteOperationData, 'routeName'>>;
// history: 'replace' when this.action is a TimelineAction (automatic, D3), else 'push'
```

### Phase 2 additions
- Event `timeline-route-change`, with args `[routeName: string | undefined, previousRouteName: string | undefined, cause: 'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop']`. The union is written inline because the generator copies the type text.
- Lint E330 (unknown literal `routeName`) and W331 (`navigateToRoute` in a timeline or init action list).
- ~~Fluent `addRoute`, `removeRoute` and `getRoute`.~~ Dropped by the owner on 2026-12-20 (increment 2.3).

### Phase 3 additions
- Route menu fields `label`, `translationKey` and `menu`.
- `services.getCurrentRoute()`.
- NavigationController rebuilt on routes.
- RoutingController, `navigation-data.ts`, `RequestVideoUriInterceptor`, `before-request-timeline-uri` and nine legacy events removed.

## Semantics table

Example: `intro`@0 and `chapter-2`@20 on `main` (RAF, 60 s); `appendix`@0 on `extra`. The URL columns apply only with `routeHistory` and only to the engine that owns the window. "Hash equal" means the hash already shows the route, so nothing is written. "Replace" is coalesced to at most one write per 250 ms (the latest hash wins).

| Situation | Engine | currentRoute after | URL | Events |
|---|---|---|---|---|
| `init()` | init actions, then route at the source position | `intro` (undefined if no route at 0) | none (history `none`) | `routeChange(intro, undefined, 'init', 'none')`, `initialized` |
| Deep link `#/chapter-2` | adapter on `initialized`: `navigate('chapter-2', {history:'none'})`, queued behind the init task and ahead of a `start()` called after `await init()`; same timeline → seek, play state kept | `chapter-2` | none | `seekStart`, `routeChange(chapter-2, intro, 'navigate', 'none')`, `seekComplete`, `time` |
| Deep link `#/appendix` (other timeline) | switch without activation: checks, deactivate `main`, end its actions, seek `extra` to 0, `timelineChange`, route, reconcile | `appendix` | none | `timelineChange`, `routeChange(..., 'navigate', 'none')` |
| Deep link, unknown `#/chapter-9` | one warn (did-you-mean plus known names); replace the URL with the home route (`routes[0]`) and navigate there with `none` | `routes[0]` | replace once | `routeChange` only if it changed |
| Deep link, empty `''`, `#`, `#/` | no navigation | `intro` | replace with `#/intro` if a route is current (tags the first entry) | none |
| Deep link, foreign `#section` | nothing | `intro` | none; the next route change replaces it | none |
| `engine.navigate('chapter-2')` while playing at 5 | seek 20, keeps playing | `chapter-2` | push `#/chapter-2` (unless hash equal); cancels a pending replace | `seekStart`, `routeChange(..., 'navigate', 'push')`, `seekComplete`, `time` |
| `navigate` while a slow async end operation runs on a playing engine | route committed at `_lastPosition = position` before the reconcile; later ticks inside the route emit nothing | target | exactly one push | one `routeChange` |
| `navigate` to the route already current (at 25) | seek to 20; actions ending before 20 end; an active covering action is not restarted | unchanged | none | seek events only |
| `navigate(a)`, `navigate(b)` back to back | position token: `a`'s queued task is skipped (a switch of `a` that already runs completes and emits its own change) | `b` | `b`'s mode (plus `a`'s if its switch had started) | one or two `routeChange` |
| `navigate` then `seek(5)` | seek wins | route at 5 | replace | `routeChange(..., 'seek', 'replace')` if changed |
| `navigate` unknown name, or before `init()` | rejects (did-you-mean / "call init() first"); nothing scheduled | unchanged | none | none |
| `navigate` beyond the source duration (video) | rejects at run time before anything changes | unchanged | adapter: rollback replace to currentRoute | none |
| Cross-timeline `navigate` while playing, target `play()` rejects `NotAllowedError` | route reached and announced, then activation rejects | target | the push has already happened (or none for `'none'`) | `timelineChange`, `routeChange`; navigate rejects |
| Playback crosses 20 | dispatch, `time`, route | `chapter-2` | replace | `time`, `routeChange(chapter-2, intro, 'playback', 'replace')` |
| 1000 ticks inside one route | bracket check only, no allocation | unchanged | none | `time` only |
| Loop wrap 60 → 0 | backward dispatch through `_onTimeHandler` | `intro` | replace (coalesced) | `routeChange(..., 'playback', 'replace')` |
| Natural end (no loop) | the source resets to 0 without dispatch; route kept | last route | none | `timelineComplete` |
| `start()` after a natural end | reconcile at 0 | `intro` | replace | `routeChange(..., 'playback', 'replace')` |
| `seek(25)`, `timeline-seek-request`, progress-bar scrub | unchanged seek; route at commit | `chapter-2` | replace | `seekStart`, `routeChange(..., 'seek', 'replace')`, `seekComplete`, `time` |
| `switchTimeline`, `request-timeline-uri` (Eligian's current `navigate` verb), keyboard timeline-switch | unchanged (always activates) | route at the target, or undefined | replace (nothing if undefined) | `timelineChange`, `routeChange(..., 'switch', 'replace')` |
| `pause()` | exact paused position through `_onTimeHandler` | route there | replace if crossed | `time`, maybe `routeChange`, `pause` |
| `stop()` | deactivate, end actions; route at 0 | `intro` (or undefined) | replace (nothing if undefined) | `stop`, `routeChange(..., 'stop', 'replace')` |
| Back / Forward to `#/intro` | pending replace cancelled; `navigate('intro', {history:'none'})`, also when `intro` is current (rewind) | `intro` | none | `routeChange(..., 'navigate', 'none')` if changed |
| popstate then hashchange for one traversal | the hashchange with the same hash right after the popstate is skipped | | | one navigate |
| Back to the empty first entry | navigate to the home route (`routes[0]`) with `none` | `routes[0]` | none | as navigate |
| Back to `#/unknown` | one warn per name; replace back to the current route | unchanged | replace | none |
| Back to `#section` (foreign) | ignored (host page anchor) | unchanged | none | none |
| Click on `<a href="#/appendix">` | the browser pushes and fires popstate and/or hashchange; adapter navigates with `none` | `appendix` | none (the browser already pushed) | as navigate |
| popstate/hashchange before `initialized` | ignored; the hash is read on `initialized` | | | |
| A Back traversal while two cross-timeline navigations are in flight | each change carries `none` | last target | never pushes; Forward entries survive | |
| Second engine with `routeHistory` on the same window | warns once, stays inert | tracked normally | never from it | engine events only |
| `destroy()` (returned) or `engine.destroy()` | adapter disconnected synchronously in `destroyEngine` / on `destroyed`; navigate after destroy resolves without effect | frozen | none; URL left alone; timer cleared | no `routeChange` |
| RafPositionSource | 100 ms ticks; a route flips on the tick that starts its action; navigate is exact | | | |
| VideoPositionSource | timeupdate about 4 Hz (flips up to about 250 ms late); init waits for `canplay`; duration checked at run time; reconcile at the requested position | | | |
| ScrollPositionSource | navigate scrolls the element instantly, also while inactive; with no layout the position is pinned without scrolling; every user scroll across a route is `playback`, so it is replaced and coalesced | | | |
| KeyboardStepSource | navigate stores the position; after `start()` the first key press reconciles; key steps across a route are `playback` | | | |

## Configuration example

```json
{
  "id": "deck",
  "engine": {"systemName": "EligiusEngine"},
  "containerSelector": "#presentation",
  "language": "en-US",
  "availableLanguages": [{"id": "l1", "languageCode": "en-US", "label": "English"}],
  "layoutTemplate": "<nav class=\"chapters\"><a href=\"#/intro\">Intro</a> <a href=\"#/chapter-2\">Chapter 2</a> <a href=\"#/appendix\">Appendix</a></nav><button id=\"skip\">Skip to appendix</button><div id=\"stage\"></div><div id=\"extra-stage\"></div>",
  "timelineProviderSettings": {
    "animation": {"positionSource": {"systemName": "RafPositionSource"}}
  },
  "initActions": [
    {"id": "i1", "name": "WireSkipButton", "startOperations": [
      {"id": "i2", "systemName": "selectElement", "operationData": {"selector": "#skip"}},
      {"id": "i3", "systemName": "getControllerInstance", "operationData": {"systemName": "DOMEventListenerController"}},
      {"id": "i4", "systemName": "addControllerToElement", "operationData": {"eventName": "click", "actions": ["GoToAppendix"]}}
    ], "endOperations": []}
  ],
  "actions": [
    {"id": "n1", "name": "GoToAppendix", "startOperations": [
      {"id": "n2", "systemName": "navigateToRoute", "operationData": {"routeName": "appendix"}}
    ], "endOperations": []}
  ],
  "eventActions": [],
  "timelines": [
    {"id": "t1", "uri": "main", "type": "animation", "duration": 60, "loop": false, "selector": "#stage",
     "timelineActions": [
       {"id": "a1", "name": "Intro", "duration": {"start": 0, "end": 20}, "startOperations": [], "endOperations": []},
       {"id": "a2", "name": "ChapterTwo", "duration": {"start": 20, "end": 60}, "startOperations": [], "endOperations": []}
     ]},
    {"id": "t2", "uri": "extra", "type": "animation", "duration": 30, "loop": false, "selector": "#extra-stage",
     "timelineActions": []}
  ],
  "routes": [
    {"name": "intro", "timelineUri": "main", "position": 0},
    {"name": "chapter-2", "timelineUri": "main", "action": "ChapterTwo"},
    {"name": "appendix", "timelineUri": "extra", "position": 0}
  ]
}
```

```ts
import {EligiusResourceImporter, EngineFactory} from 'eligius';

const factory = new EngineFactory(new EligiusResourceImporter(), window, {
  routeHistory: true, // or {prefix: '#!/'} on a page that has its own #/ router
});
const {engine, destroy} = factory.createEngine(config);

engine.on('routeChange', route => {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.chapters a')) {
    a.toggleAttribute('aria-current', a.getAttribute('href') === `#/${route?.name}`);
  }
});

await engine.init();   // #/chapter-2 is applied here, after the init actions, paused
await engine.start();  // await init() first, or the first actions at 0 show before the jump
void engine.navigate('appendix'); // pushes #/appendix; Back returns to the previous route
```

## Migration

### Breaking in 4.5.0 (CHANGELOG "Breaking")
| Change | Affected | Migration |
|---|---|---|
| `timelineFlow` and `ITimelineFlow` removed | Eligian `ast-transformer.ts:319` and three compiler specs (`emitter.spec.ts:39`, `optimizer.spec.ts:37`, `type-checker.spec.ts:41`), `generate-knowledge.ts:1121`; Eligius `engine-smoke.spec.ts:96`, `configuration-resolver.spec.ts:64,1217-1233` | Delete the property. The JSON schema rejects the key; the resolver ignores it. |
| `IEligiusEngine` gains `routes`, `currentRoute`, `navigate`; `EngineEvents` gains `routeChange` | custom engine classes | Implement them (EligiusEngine does). |
| `IEngineServices` gains `getRoutes`, `navigateToRoute` | hand-written services objects | Add them; `createUnavailableServices` and `createMockServices` are updated. |
| New built-in operation name `navigateToRoute` | a host operation with that name | Rename it, or register it with `override`. |
| `engine-command-error` `command` may be `'navigate'` | listeners switching on `command` | Handle the new value. |

Unchanged in phases 1 and 2 (on purpose):
- NavigationController and its navigation json.
- RoutingController.
- The legacy video-url events.
- `RequestVideoUriInterceptor` and `before-request-timeline-uri`.
- `request-timeline-uri` keeps calling `switchTimeline`: cause `switch`, history `replace`.

The README tells authors not to combine NavigationController (it reads the global `window.location` hash as its own entry id, navigation-controller.ts:148) or RoutingController (it writes `#/<id>/<seconds>` on the global window) with `routeHistory`. Phase 3 resolves this.

### Eligian hand-off (`specs/009-routing/eligian-handoff.md`, written in 1.14)

Eligian changes are not part of this roadmap (owner decision 13). The steps below are suggestions for a separate session in the Eligian repository; this repository only delivers the hand-off document.

1. Bump the exact eligius pin (`package.json:37`, `packages/cli/package.json:63`) to 4.5.0. Remove the `timelineFlow: undefined` literals listed above and the `generate-knowledge.ts:1121` text. Regenerate `completion/metadata/*.generated.ts` and `compiler/operations/registry.generated.ts`.
2. Add a route program element, for example `route "chapter-2" in <Timeline> at <TimeExpression>`. It must emit **position** routes with compile-time resolved times (`at intro.start` through the label table, timeline-transformer.ts:86-147), because timeline actions are named `timeline-action-<start>-<end>` (:938). `timelineUri` is the timeline's uri (for mediaplayer timelines, the source path, `timelineUri(timeline)` l.190-192). Validators: the name pattern `/^[A-Za-z0-9][A-Za-z0-9._~-]*$/`, duplicate names, unknown timeline, time past the duration, and two routes at one time on one timeline.
3. Add a `navigate to route "x"` verb, compiled like today's `navigate` (DOMEventListenerController plus a synthetic action) but emitting `navigateToRoute {routeName}`. Its parameter type is `ParameterType:string`, which `isTypeSingleCompatible` already accepts. The existing `navigate "<Timeline>" at <t>` keeps working, records `switch`/replace, and creates no Back entry (see open decisions).
4. The standalone bundler (`runtime-bundler.ts:251`) passes `{routeHistory: true}` when `CONFIG.routes` is non-empty. Its `engine.init().then(() => engine.start())` sequence is supported: the deep link is queued before `start()`.
5. Add a knowledge curriculum page "routes and deep links". LANGUAGE_SPEC gains the route element and the verb.
6. Phase 3 only: Eligian's event-validation specs use `before-request-video-url` as a fixture (`argument-count-validation.spec.ts`, `argument-type-validation.spec.ts`, `event-name-validation.spec.ts`, `event-name-completion.spec.ts`, `completion/event-action-skeleton.ts`). Re-point them before the legacy events are removed. Delete `RoutingController.md` and rewrite `NavigationController.md`.

## Testing strategy

All tests follow `specs/TESTING-GUIDE.md`: vmThreads, jsdom, Given-When-Then names, fixtures over hand-rolled mocks. Each increment writes its specs first.

- **Resolution (DOM-free).** `src/test/unit/configuration/route-resolution.spec.ts` calls `assertRouteShapes` and `resolveRoutes` directly over resolved timelines, with one test per error asserting the exact path. `configuration-resolver.spec.ts` covers the wiring: order before the event-action registration, and the pre-placeholder check. `lint/node-environment.spec.ts` resolves a configuration with routes while jquery and lottie-web throw on import. `lint-configuration.spec.ts` proves the E001 paths. `resolver-parity.spec.ts` adds the route cases. `tools/schema-tools/generate-schemas.spec.ts` covers `routes` present, `timelineFlow` absent, and a both-target or neither-target route invalid.
- **Engine.** A new fixture `src/test/fixtures/position-source-factory.ts` holds `createManualPositionSource`, moved from `eligius-engine-transport.spec.ts:30`. `src/test/unit/eligius-engine-routes.spec.ts` (tracking and hooks) and `src/test/unit/eligius-engine-navigate.spec.ts` construct `EligiusEngine` directly, with one manual source per timeline through `timelineProvidersByUri`, `createMockServices`, deferred promises in `seek`/`activate`/end operations for interleavings, and one ordered event log (`seekStart`, `routeChange`, `seekComplete`, `time`, `timelineChange`). The existing transport, engine and frame specs must stay green unchanged. That is the regression proof that public `seek` and `switchTimeline` did not move.
- **Adapter.** `src/test/unit/adapters/route-history-adapter.spec.ts` uses a fake engine (a `TypedEventEmitter<EngineEvents>` with `routes`, a mutable `currentRoute`, and `navigate` as a `vi.fn` that resolves or rejects) and a fake window: an `EventTarget` with `location.hash`, `history.state`, `pushState`/`replaceState` as `vi.fn` that write the hash like a browser without firing events, and `setTimeout`/`clearTimeout`. A spy on the jsdom `window.history` proves the global window is never touched. Popstate and hashchange are dispatched by hand. Fake timers drive the 250 ms coalescing.
- **Integration.** `src/test/integration/route-history.spec.ts` uses a real `EngineFactory` and `EligiusResourceImporter` on the jsdom window with the RAF recipe of `frame-parameters.spec.ts`. It resets the hash in `beforeEach` and asserts `history.length` as deltas. `src/test/integration/route-navigation-sources.spec.ts` covers video (`video-element-factory.ts`), scroll (stubbed `scrollHeight`/`clientHeight`/`scrollTo`) and keyboard.
- **Manual.** `specs/009-routing/browser-checklist.md` runs in Chrome, Firefox and Safari against `specs/009-routing/browser-check/index.html`. It covers popstate/hashchange on Back, Forward, a typed hash and an anchor click; double Back across timelines; scrub then Back; an iframe embed; a deep link into video with autoplay blocked; a scroll deep link and scroll restoration; two engines on one page; and fast scrubbing across a boundary (no `SecurityError`).
- **Gates per increment:** `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test -- --run`. After type, operation or event changes: `npm.cmd run metadata` and `npm.cmd run generate-schema`. In the last increment of each phase: `npm.cmd run build`, `npm.cmd run check:types`, `npm.cmd run test:published`.

## Phased plan

### Phase 1: Deep links and Back/Forward
**Goal:** Typed routes validated by the resolver; `engine.navigate`, `currentRoute`, `routes` and `routeChange`; the opt-in `RouteHistoryAdapter` on the factory's window; and a fire-and-forget `navigateToRoute` operation. Deep links and Back/Forward work from host code, layout anchors and configuration buttons, released as 4.5.0.
**Estimate:** 7 days for one developer with an AI assistant (14 increments of half a day or less), plus about 1 day in Eligian outside this repository.

#### 1.1 Route types, resolution of valid routes, timelineFlow removed
In `src/configuration/types.ts`:
- Add `IRouteConfigurationBase {name, timelineUri}`, `IActionRouteConfiguration {action: string; position?: never}`, `IPositionRouteConfiguration {position: number; action?: never}`, `TRouteConfiguration` (their union) and `IResolvedRoute {readonly name; readonly timelineUri; readonly position}`.
- Add `routes?: TRouteConfiguration[]` to `IEngineConfiguration` and `routes?: IResolvedRoute[]` to `IResolvedEngineConfiguration` (optional, so hand-built resolved configurations need no edit).
- Delete `timelineFlow` from both and delete `ITimelineFlow`.

Create `src/configuration/route-resolution.ts`, DOM-free (it imports only types, `@util/find-closest-names.ts` and `@util/guards/*`), exporting `resolveRoutes(routes: unknown, timelines: readonly IResolvedTimelineConfiguration[]): IResolvedRoute[]`. In this increment it:
- returns `[]` for `undefined`;
- maps an action route to the `duration.start` of the TimelineAction with that name on that timeline;
- keeps a position route's position;
- freezes each result and keeps declaration order.

Validation comes in 1.2.

In `ConfigurationResolver.process`, replace `timelineFlow: deepCopy(configuration.timelineFlow)` (`configuration-resolver.ts:171`) with `routes: resolveRoutes(configuration.routes, <resolved timelines>)`, computed after `resolveTimelines` and before the event-action registration loop. There is no migration error for a leftover `timelineFlow`: the generated schema rejects the key and the resolver ignores unknown keys.

In `src/lint/lint-configuration.ts`, replace `'timelineFlow'` with `'routes'` in `TOP_LEVEL_KEYS`.

Test fixes:
- Remove `timelineFlow: undefined` from `src/test/integration/engine-smoke.spec.ts:96` and `configuration-resolver.spec.ts:64`.
- Move the `json:data` placeholder test (`configuration-resolver.spec.ts:1217-1233`) to an untyped extra key.

Run `npm run generate-schema`.

- **Files:** `src/configuration/types.ts`, `src/configuration/route-resolution.ts`, `src/configuration/configuration-resolver.ts`, `src/lint/lint-configuration.ts`, `src/test/unit/configuration/route-resolution.spec.ts`, `src/test/unit/configuration/configuration-resolver.spec.ts`, `src/test/integration/engine-smoke.spec.ts`, `src/test/unit/lint/node-environment.spec.ts`, `src/test/unit/tools/schema-tools/generate-schemas.spec.ts`
- **Tests first:**
  - route-resolution.spec.ts: given an action route, when routes are resolved, then its position is that timeline action's duration.start
  - route-resolution.spec.ts: given a position route, when routes are resolved, then its position is kept
  - route-resolution.spec.ts: given no routes, when resolved, then the result is an empty array
  - route-resolution.spec.ts: given routes on two timelines, when resolved, then declaration order is kept and every route is frozen
  - configuration-resolver.spec.ts: given a configuration with routes, when processed, then resolvedConfiguration.routes holds absolute positions
  - configuration-resolver.spec.ts: given a json: placeholder on an untyped extra key, when processed, then it is resolved (moved test)
  - node-environment.spec.ts: given jquery and lottie-web that throw on import, when a configuration with routes is resolved, then it succeeds
  - generate-schemas.spec.ts: given the generated configuration schema, then it has a routes property and no timelineFlow property
- **Exit criteria:** Typecheck, lint and all tests green; the regenerated schema has routes and no timelineFlow; grep finds no timelineFlow in src except CHANGELOG history.

#### 1.2 Route validation with JSON paths
Two passes, both throwing `Invalid configuration at <path>: ...` in the existing style.

**(a) Raw pass.** Export `assertRouteShapes(routes: unknown)` from `route-resolution.ts` and call it in `ConfigurationResolver.process` BEFORE `resolvePlaceholders`, so the linter (whose importer stubs `json:` placeholders with `{}`, `lint-importer.ts:123-124`) reports exactly what the runtime reports. It checks:
- `routes`, when present, is an array (`routes`; the message says placeholders are not supported for the list);
- every element is a plain object (`routes[i]`);
- `name` is a string matching `/^[A-Za-z0-9][A-Za-z0-9._~-]*$/` (`routes[i].name`; the message lists the allowed characters, and this also rejects placeholder strings).

**(b) Checks in `resolveRoutes`, after placeholders:**
- duplicate name: `Duplicate route name 'x' at routes[a].name and routes[b].name`, found with a Map so `__proto__` is safe;
- `timelineUri` is not a known timeline uri, with did-you-mean (`routes[i].timelineUri`);
- both or neither of `action`/`position` (`routes[i]`);
- `action` is not a string, names no timeline action on that timeline (did-you-mean over that timeline's action names), names more than one (ambiguous), or names a zero-length action (start === end; a seek never starts it) (`routes[i].action`);
- `position` is not a finite number >= 0 (`routes[i].position`);
- the resolved position is greater than `timeline.duration` on a timeline whose type is not `'mediaplayer'` (`routes[i].position` or `routes[i].action`; mediaplayer durations are only known at run time, where navigate checks);
- two routes resolve to the same position on one timeline (`routes[b]`, naming `routes[a]`).

- **Files:** `src/configuration/route-resolution.ts`, `src/configuration/configuration-resolver.ts`, `src/test/unit/configuration/route-resolution.spec.ts`, `src/test/unit/configuration/configuration-resolver.spec.ts`, `src/test/unit/lint/lint-configuration.spec.ts`, `src/test/unit/lint/resolver-parity.spec.ts`, `src/test/unit/tools/schema-tools/generate-schemas.spec.ts`
- **Tests first:**
  - route-resolution.spec.ts: given routes that is not an array, when shapes are asserted, then it throws at routes
  - route-resolution.spec.ts: given a route name with a slash or a space, when shapes are asserted, then it throws at routes[0].name listing the allowed characters
  - route-resolution.spec.ts: given a route name 'json:x', when shapes are asserted, then it throws at routes[0].name
  - route-resolution.spec.ts: given two routes named intro, when resolved, then it throws 'Duplicate route name' citing both paths
  - route-resolution.spec.ts: given timelineUri 'mian', when resolved, then it throws at routes[0].timelineUri with Did you mean 'main'
  - route-resolution.spec.ts: given a route with both action and position, or neither, when resolved, then it throws at routes[0]
  - route-resolution.spec.ts: given an action name that exists only on another timeline, when resolved, then it throws at routes[0].action with a did-you-mean over this timeline's actions
  - route-resolution.spec.ts: given an action name shared by two actions on the timeline, when resolved, then it throws at routes[0].action as ambiguous
  - route-resolution.spec.ts: given an action route onto a zero-length action, when resolved, then it throws at routes[0].action
  - route-resolution.spec.ts: given position -1 or NaN, when resolved, then it throws at routes[0].position
  - route-resolution.spec.ts: given position 61 on a 60 s animation timeline, when resolved, then it throws at routes[0].position; given the same on a mediaplayer timeline, then it resolves
  - route-resolution.spec.ts: given a position route at 20 and an action route whose action starts at 20 on one timeline, when resolved, then it throws at routes[1] naming routes[0]
  - route-resolution.spec.ts: given a route named __proto__ is rejected by the name pattern; given a route named 'constructor', when resolved, then it resolves and no prototype is touched
  - configuration-resolver.spec.ts: given routes 'json:routes', when processed, then it throws at routes before placeholders are resolved
  - configuration-resolver.spec.ts: given an invalid route and event actions, when processed, then it throws and no event action was registered
  - lint-configuration.spec.ts: given a route on an unknown timeline, when linted, then E001 is reported at path routes[1].timelineUri
  - lint-configuration.spec.ts: given routes 'json:routes', when linted, then E001 is reported at path routes with the same message as the runtime
  - resolver-parity.spec.ts: given each route error case, when linted and resolved, then the messages match
  - generate-schemas.spec.ts: given the generated schema, when a route with both action and position or with neither is validated, then it fails, and an action route and a position route pass
- **Exit criteria:** All gates green; every check has a test asserting its exact path; route errors have a non-empty lint E001 path.

#### 1.3 Engine route table, currentRoute and routeChange for init and playback
Move `createManualPositionSource` (and its `ManualSource` type) unchanged from `src/test/unit/eligius-engine-transport.spec.ts:30` into a new fixture `src/test/fixtures/position-source-factory.ts`. The transport spec imports it (pure move).

In `src/types.ts` add:
- `TRouteChangeCause = 'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop'`;
- `TRouteHistoryMode = 'push' | 'replace' | 'none'`;
- `EngineEvents.routeChange: [route: IResolvedRoute | undefined, previous: IResolvedRoute | undefined, cause: TRouteChangeCause, history: TRouteHistoryMode]`;
- `IEligiusEngine.routes` (readonly `IResolvedRoute[]`) and `currentRoute` (`IResolvedRoute | undefined`), with TypeDoc.

In `EligiusEngine`:
- `routes` is a getter over an array frozen in the constructor from `configuration.routes ?? []`. It must be available before `init()`, because adapters connect before `init()`.
- `_createTimelineLookup` also builds `_routesByName` (a Map) and per-timeline tables `{positions: number[]; routes: IResolvedRoute[]}` sorted by position, and resets `_currentRoute` and the cached index.
- Add private `_updateRoute(position, cause, history)`. It uses the current timeline's table. The fast path applies when the cached index still brackets the position (`positions[i] <= p < positions[i+1]`, or `p < positions[0]` for "before the first route"). Otherwise it binary-searches for the last position <= p. It emits `routeChange` only when the route object changes and allocates nothing otherwise.

Call `_updateRoute`:
- in `_onTimeHandler`, after `time` is emitted in both branches (cause `'playback'`, history `'replace'`);
- in `stop()`, after `stop`, with position 0 (cause `'stop'`, `'replace'`);
- at the end of `_initializeTimelineProvider`, before `emit('initialized')`, with `source.getPosition()` (cause `'init'`, history `'none'`).

A natural end changes nothing (the route stays). Fix the IEligiusEngine test doubles that fail to typecheck. Add the fixture to the CLAUDE.md and TESTING-GUIDE fixture lists and the engine API to the CLAUDE.md engine section.

- **Files:** `src/types.ts`, `src/eligius-engine.ts`, `src/test/fixtures/position-source-factory.ts`, `src/test/unit/eligius-engine-transport.spec.ts`, `src/test/unit/eligius-engine-routes.spec.ts`, `specs/TESTING-GUIDE.md`, `CLAUDE.md`
- **Tests first:**
  - eligius-engine-routes.spec.ts: given a configuration with routes, when the engine is constructed and before init(), then engine.routes lists them in declaration order
  - eligius-engine-routes.spec.ts: given routes intro@0 and chapter-2@20 on the first timeline, when init completes, then currentRoute is intro and routeChange(intro, undefined, 'init', 'none') fired before 'initialized'
  - eligius-engine-routes.spec.ts: given a started engine at 19.9, when the source reports 20, then routeChange(chapter-2, intro, 'playback', 'replace') fires once, after time
  - eligius-engine-routes.spec.ts: given currentRoute chapter-2, when 1000 positions inside [20, 60) are reported, then no further routeChange fires
  - eligius-engine-routes.spec.ts: given a timeline whose first route is at 3, when the source reports 1, then currentRoute is undefined
  - eligius-engine-routes.spec.ts: given a looping timeline at 59.9 in chapter-2, when the source wraps to 0, then routeChange(intro, chapter-2, 'playback', 'replace') fires
  - eligius-engine-routes.spec.ts: given a playing engine at 19.95 and a paused time of 20.02, when pause() is called, then routeChange(chapter-2, intro, 'playback', 'replace') fires before pause
  - eligius-engine-routes.spec.ts: given currentRoute chapter-2, when stop() is called, then routeChange(intro, chapter-2, 'stop', 'replace') fires after stop
  - eligius-engine-routes.spec.ts: given chapter-2 and a natural end, when the timeline completes, then currentRoute stays chapter-2 and no routeChange fires
  - eligius-engine-routes.spec.ts: given a routeChange listener that throws, when playback crosses a route, then later time events still fire
  - eligius-engine-routes.spec.ts: given a configuration without routes, when playing, then routes is empty, currentRoute is undefined and no routeChange fires
  - eligius-engine-routes.spec.ts: given init() called twice, when the second init completes, then the tables are rebuilt and routeChange 'init' fires again
- **Exit criteria:** All existing engine, transport and frame specs green unchanged apart from the fixture import; the routes spec green; no array or object literal on the fast path of `_updateRoute`.

#### 1.4 routeChange for seek and switchTimeline
Give `_seekSourceAndReconcile` a third parameter `route: {cause, history}`, defaulting to `{cause: 'seek', history: 'replace'}`. Call `_updateRoute(position, ...)` right after `this._lastPosition = position` (`eligius-engine.ts:999`) and before `_reconcileActions`, so no source tick dispatched while the reconcile settles can report the route first.

Give `_switchTimeline` a fourth parameter `options`, defaulting to `{cause: 'switch', history: 'replace'}` (extended in 1.6). Call `_updateRoute(target, ...)` right after `this._lastPosition = target` (`:1191`).

Public `seek()` and `switchTimeline()` pass the defaults and keep every other behaviour.

- **Files:** `src/eligius-engine.ts`, `src/test/unit/eligius-engine-routes.spec.ts`
- **Tests first:**
  - eligius-engine-routes.spec.ts: given currentRoute intro, when seek(25) completes, then the event log is seekStart, routeChange(chapter-2, intro, 'seek', 'replace'), seekComplete, time
  - eligius-engine-routes.spec.ts: given a playing engine and an end operation that resolves after three source ticks inside chapter-2, when seek(25) settles, then exactly one routeChange fired, with cause 'seek'
  - eligius-engine-routes.spec.ts: given timeline extra with route appendix@0, when switchTimeline('extra') completes, then routeChange(appendix, chapter-2, 'switch', 'replace') fired after timelineChange
  - eligius-engine-routes.spec.ts: given a timeline without routes, when switchTimeline to it completes, then routeChange(undefined, previous, 'switch', 'replace') fires
  - eligius-engine-routes.spec.ts: given a superseded seek, when it settles, then it emitted no routeChange
- **Exit criteria:** All gates green; every existing seek and switchTimeline spec unchanged and green.

#### 1.5 engine.navigate on the current timeline
Add `INavigateOptions {history?: 'push' | 'replace' | 'none'}` (default `'push'`) and `navigate(name, options?): Promise<void>` to `IEligiusEngine` and `EligiusEngine`. The TypeDoc has `@throws`, an `@example`, and the warning "never await it from an operation or init action".

At call time:
- destroyed → resolve;
- `!_initCalled` → reject with `EligiusEngine.navigate('x'): the engine is not initialised, call init() first`;
- unknown name → reject with a did-you-mean over the route names plus the known names (like `_unknownTimelineError`);
- otherwise capture `resume = (playState === 'playing')` and the play token, bump the position token, call `_cancelPendingStarts()`, do `_pendingSeeks++` and `_endedAt = undefined`, and `_schedule` ONE task.

Extract the post-step of `seek()` (wait unless superseded, `seekComplete`, `'seek'` frame, `time`) into private `_finishSeek(step, token)` and use it from both `seek()` and `navigate`.

The task returns early when superseded. When the route's timeline is `_currentTimelineUri` (decided at run time), it:
- rejects if `route.position > source.getDuration()` (`route beyond the timeline duration`, naming both);
- rejects if the source is not seekable and `route.position > 0`;
- otherwise runs `_seekSourceAndReconcile(route.position, token, {cause: 'navigate', history})` and then `_finishSeek`.

In `finally`: `_pendingSeeks--` and `_releaseFrameHold()`. The other-timeline branch rejects with "not supported yet" until 1.6.

Navigating to the current route rewinds to its start. No routeChange fires, because the route object does not change, and an already active covering action is not restarted.

- **Files:** `src/types.ts`, `src/eligius-engine.ts`, `src/test/unit/eligius-engine-navigate.spec.ts`
- **Tests first:**
  - eligius-engine-navigate.spec.ts: given an initialised, not started engine, when navigate('chapter-2') resolves, then the source is at 20, the actions covering 20 were started, playState is still 'stopped' and routeChange(chapter-2, intro, 'navigate', 'push') fired
  - eligius-engine-navigate.spec.ts: given navigate on the current timeline, when it completes, then the event log is seekStart, routeChange, seekComplete, time
  - eligius-engine-navigate.spec.ts: given options {history: 'none'}, when navigate completes, then routeChange carries cause 'navigate' and history 'none'
  - eligius-engine-navigate.spec.ts: given a playing engine and a slow async end operation while the source keeps ticking inside the target route, when navigate settles, then the only routeChange is the 'navigate' one
  - eligius-engine-navigate.spec.ts: given an engine before init, when navigate is called, then it rejects with 'call init() first'
  - eligius-engine-navigate.spec.ts: given route 'chapter-2', when navigate('chapter-3') is called, then it rejects with "Did you mean 'chapter-2'" and nothing is scheduled
  - eligius-engine-navigate.spec.ts: given the engine at 25 inside chapter-2, when navigate('chapter-2') completes, then the position is 20, the active ChapterTwo action was not restarted and no routeChange fired
  - eligius-engine-navigate.spec.ts: given two actions starting at 20 and one ending at 20, when navigate to the route at 20 completes, then the ending one was ended first and both starting ones were started in configuration order
  - eligius-engine-navigate.spec.ts: given the engine at 0 and navigate('chapter-2') then navigate('intro') in the same tick, when both settle, then the position is 0 and no routeChange fired
  - eligius-engine-navigate.spec.ts: given navigate('chapter-2') then seek(5) in the same tick, when both settle, then the position is 5 and no 'navigate' routeChange fired
  - eligius-engine-navigate.spec.ts: given a route at 12 and a source duration of 10, when navigate runs, then it rejects naming the route and the duration and the engine is unchanged
  - eligius-engine-navigate.spec.ts: given a non-seekable source and a route at 5, when navigate is called, then it rejects and the engine is unchanged
  - eligius-engine-navigate.spec.ts: given navigate called from an 'initialized' listener and start() called after awaiting init(), when both settle, then the init actions finished before the seek and the seek happened before activation
  - eligius-engine-navigate.spec.ts: given a destroyed engine, when navigate is called, then it resolves and nothing is emitted
- **Exit criteria:** Same-timeline navigate green; `seek()` behaviour unchanged (all transport and engine specs green); typecheck and lint green.

#### 1.6 engine.navigate across timelines, keeping the play state
Extend the `_switchTimeline` options to `{cause, history, mode: 'switch' | 'navigate', resume?: boolean}`.

Mode `'switch'` (public `switchTimeline`, `request-timeline-uri`, KeyboardStepSource timeline-switch) keeps today's behaviour exactly.

Mode `'navigate'`:
- After `_prepareProvider` and BEFORE `previousSource.deactivate()`, reject if `position > source.getDuration()`, or if the source is not seekable and `position > 0`. A failed navigation therefore leaves the current timeline untouched.
- Seek the new source whenever it is seekable and `source.getPosition() !== target`, including target 0, so a source left mid-way earlier is rewound.
- Call `_updateRoute(target, {cause: 'navigate', history})` as in 1.4.
- Activate the source only when `resume` is true and the play token is unchanged. `resume` is captured at navigate CALL time, not read from `previousSource.state` after the await: a source that ended naturally deactivates itself in the same callback.

The navigate task's other-timeline branch calls `_switchTimeline` with these options. A switch that is already running is not superseded by a later navigate: it completes and emits its own routeChange with its own history mode, and the later navigate runs after it.

- **Files:** `src/eligius-engine.ts`, `src/test/unit/eligius-engine-navigate.spec.ts`
- **Tests first:**
  - eligius-engine-navigate.spec.ts: given a stopped engine on main, when navigate('appendix') on extra resolves, then timelineChange fired, extra's source was not activated and routeChange(appendix, intro, 'navigate', 'push') fired after timelineChange
  - eligius-engine-navigate.spec.ts: given a playing engine on main, when navigate('appendix') resolves, then extra's source is active
  - eligius-engine-navigate.spec.ts: given a playing engine and pause() called right after navigate('appendix'), when it settles, then extra's source is not active
  - eligius-engine-navigate.spec.ts: given a playing engine whose source reaches its natural end in the same callback that dispatches the action calling navigate, when navigate to another timeline settles, then the new source is active
  - eligius-engine-navigate.spec.ts: given extra's source left at 3 earlier, when navigate to the route at 0 on extra resolves, then extra's source was seeked to 0
  - eligius-engine-navigate.spec.ts: given extra's source duration 10 and a route at 12 on extra, when navigate is called, then it rejects and main is still current with its actions active
  - eligius-engine-navigate.spec.ts: given switchTimeline('extra') queued, when navigate to a route on main is called before it runs, then the engine ends on main at the route
  - eligius-engine-navigate.spec.ts: given a cross-timeline navigate with history 'none' whose provider preparation is deferred and a second navigate with history 'none' called meanwhile, when both settle, then every routeChange carries history 'none'
  - eligius-engine-navigate.spec.ts: given a playing engine and extra's source activate rejecting NotAllowedError, when navigate('appendix') settles, then it rejects, currentRoute is appendix and routeChange 'navigate' had fired
  - eligius-engine-navigate.spec.ts: given an initialised engine navigated to appendix on extra, when start() is called, then extra plays from the route (not timelines[0])
  - eligius-engine-navigate.spec.ts: given switchTimeline('extra') on a paused engine, when it resolves, then extra is activated as before
- **Exit criteria:** Cross-timeline navigate green; every existing switchTimeline spec (transport, engine, keyboard timeline-switch, factory lifecycle) green unchanged; the 'not supported yet' branch is gone.

#### 1.7 RouteHistoryAdapter: URL codec and outgoing writes
Create `src/adapters/route-history-adapter.ts`: `class RouteHistoryAdapter implements IAdapter`, with `constructor(engine: IEligiusEngine, windowRef: Window, options?: IRouteHistoryOptions)`. Add `IRouteHistoryOptions {prefix?: string}` to `src/types.ts` (default `'#/'`; a prefix that does not start with `'#'` throws in the constructor). Export the class from `src/adapters/index.ts`.

Internal codec:
- `formatRouteHash(name) = prefix + name` (names are URL-unreserved, so no encoding);
- `parseRouteHash(hash)` returns `{kind: 'empty'}` for `''`, `'#'` and the bare prefix; `{kind: 'foreign'}` when the hash does not start with the prefix; otherwise `{kind: 'route', name}` with the text up to the next `'/'`.

`connect()` is idempotent. With `engine.routes` empty it stays inert. Otherwise it subscribes to engine `'routeChange'`:
- route undefined or history `'none'` writes nothing;
- when `windowRef.location.hash` already equals the route's hash, nothing is written;
- `'push'` cancels a pending trailing replace and calls `windowRef.history.pushState(null, '', hash)`;
- `'replace'` calls `windowRef.history.replaceState(windowRef.history.state, '', hash)`, coalesced: the first replace runs at once, and further replaces within 250 ms collapse into one trailing write of the latest hash (`windowRef.setTimeout`).

Every history call is wrapped in try/catch, with one `console.warn` per adapter (browsers throw `SecurityError` when the history API is called too often). Only `windowRef` is used, never the global window.

`disconnect()` is idempotent, sets a disconnected flag, removes the subscriptions and clears the timer. Ownership and incoming URL handling follow in 1.8 and 1.9.

- **Files:** `src/types.ts`, `src/adapters/route-history-adapter.ts`, `src/adapters/index.ts`, `src/test/unit/adapters/route-history-adapter.spec.ts`
- **Tests first:**
  - route-history-adapter.spec.ts: given a connected adapter, when the engine emits routeChange(chapter-2, intro, 'navigate', 'push'), then windowRef.history.pushState is called with '#/chapter-2'
  - route-history-adapter.spec.ts: given history 'replace', when routeChange fires, then replaceState is called with the existing history.state and no pushState
  - route-history-adapter.spec.ts: given history 'none' or route undefined, when routeChange fires, then nothing is written
  - route-history-adapter.spec.ts: given location.hash '#/chapter-2', when routeChange(chapter-2, ..., 'navigate', 'push') fires, then nothing is written
  - route-history-adapter.spec.ts: given ten replace changes within 100 ms, when the timers run, then replaceState was called twice and the URL shows the last route
  - route-history-adapter.spec.ts: given a pending trailing replace, when a push change fires, then the trailing replace never runs
  - route-history-adapter.spec.ts: given replaceState throwing SecurityError, when two replace changes fire, then nothing throws and console.warn was called once
  - route-history-adapter.spec.ts: given prefix '#!/', when routeChange(chapter-2, ..., 'push') fires, then pushState writes '#!/chapter-2'; given prefix 'x/', when constructed, then it throws
  - route-history-adapter.spec.ts: given a fake window, when routes change, then the global window.history.pushState and replaceState are never called
  - route-history-adapter.spec.ts: given the real jsdom window, when 50 replace routeChanges fire, then history.length is unchanged, and when 1 push routeChange fires, then it grows by 1
  - route-history-adapter.spec.ts: given an engine without routes, when connected, then no engine listener is added
  - route-history-adapter.spec.ts: given a disconnected adapter with a pending trailing replace, when the timers run or routeChange fires, then nothing is written; when disconnect is called twice, then it does not throw
- **Exit criteria:** Outgoing behaviour green against a fake window and the real jsdom window; exported from eligius and eligius/runtime (typecheck); lint green.

#### 1.8 RouteHistoryAdapter: window ownership and the deep link on initialized
Create `src/adapters/url-owner-registry.ts` (internal, not exported from an entry): a module-level `WeakMap<Window, object>` with `claimWindow(win, owner): boolean` and `releaseWindow(win, owner)`, which only releases for the owner.

`connect()` claims `windowRef`. When another live adapter owns it, it calls `console.warn` once (`[RouteHistoryAdapter] another engine already owns the URL of this window; this engine will not sync it`) and stays inert. `disconnect()` releases only if it owns the window.

Subscribe to engine `'initialized'`. On each emission, read `windowRef.location.hash` THEN, not at connect, so a hash set or changed between `createEngine()` and `init()` counts:
- a known route name → `void engine.navigate(name, {history: 'none'})`;
- a route-shaped unknown name → `console.warn` once per name with did-you-mean and the known names, `replaceState` the hash of `engine.routes[0]` (the home route), and navigate to it with history `'none'`;
- empty → `replaceState` the hash of `engine.currentRoute` when defined (this tags the first entry, so reload and Back land on a route);
- foreign → nothing.

When a navigation started by the adapter rejects: `console.warn`, then `replaceState` back to the current route's hash when it is defined (never `pushState`).

- **Files:** `src/adapters/url-owner-registry.ts`, `src/adapters/route-history-adapter.ts`, `src/test/unit/adapters/route-history-adapter.spec.ts`
- **Tests first:**
  - route-history-adapter.spec.ts: given location.hash '#/chapter-2' set after connect and before 'initialized', when the engine emits 'initialized', then navigate('chapter-2', {history: 'none'}) is called once and not before 'initialized'
  - route-history-adapter.spec.ts: given '#/chapter-9', when 'initialized' fires, then console.warn names 'chapter-9' with a did-you-mean, replaceState writes '#/intro' and navigate('intro', {history: 'none'}) is called, without pushState
  - route-history-adapter.spec.ts: given '#/a%20b' (not a valid name), when 'initialized' fires, then it is treated as unknown and nothing throws
  - route-history-adapter.spec.ts: given an empty hash and currentRoute intro, when 'initialized' fires, then replaceState writes '#/intro'
  - route-history-adapter.spec.ts: given an empty hash and currentRoute undefined, when 'initialized' fires, then nothing is written
  - route-history-adapter.spec.ts: given '#section', when 'initialized' fires, then nothing is navigated or written
  - route-history-adapter.spec.ts: given the deep-link navigate rejecting and currentRoute intro, when it settles, then one warn is logged and replaceState writes '#/intro'
  - route-history-adapter.spec.ts: given two adapters on one window, when both connect, then the second warns once and never writes; when the second disconnects, then the first still owns the window; when the first disconnects, then a third can claim it
  - route-history-adapter.spec.ts: given two adapters on two fake windows, when both connect, then both own their window
- **Exit criteria:** Ownership and deep-link rules green; no listener remains on the fake window after disconnect.

#### 1.9 RouteHistoryAdapter: Back, Forward and edited hashes
Add one handler for `windowRef` `'popstate'` and `'hashchange'`:
- Before the engine has emitted `'initialized'`, it does nothing (the URL is read then).
- It first cancels a pending trailing replace, which belongs to the entry that was left.
- Dedupe within one traversal: popstate stores the hash it handled; a following hashchange whose `location.hash` equals it is ignored and clears it. This also works when a browser fires only one of the two.

Then:
- a known name → `void engine.navigate(name, {history: 'none'})`, also when it names the current route (Back to an equal-name entry rewinds to the route start instead of doing nothing);
- empty → navigate to the home route (`engine.routes[0]`) with history `'none'`;
- route-shaped unknown → one warn per name, and `replaceState` back to the current route's hash;
- foreign → ignore (host page anchors).

Rejections are handled as in 1.8. After disconnect nothing navigates or writes.

- **Files:** `src/adapters/route-history-adapter.ts`, `src/test/unit/adapters/route-history-adapter.spec.ts`
- **Tests first:**
  - route-history-adapter.spec.ts: given currentRoute chapter-2 and the hash set to '#/intro', when popstate then hashchange are dispatched, then navigate('intro', {history: 'none'}) is called exactly once and nothing is written
  - route-history-adapter.spec.ts: given only a hashchange to '#/appendix', when dispatched, then navigate('appendix', {history: 'none'}) is called once
  - route-history-adapter.spec.ts: given currentRoute intro and a popstate to '#/intro', when dispatched, then navigate('intro', {history: 'none'}) is called (rewind)
  - route-history-adapter.spec.ts: given a popstate to an empty hash, when dispatched, then navigate(routes[0].name, {history: 'none'}) is called
  - route-history-adapter.spec.ts: given the hash set to '#/nope', when hashchange is dispatched, then one warn is logged and replaceState restores '#/<currentRoute>'
  - route-history-adapter.spec.ts: given a popstate to '#section', when dispatched, then nothing is navigated or written
  - route-history-adapter.spec.ts: given a pending trailing replace, when popstate is dispatched, then the trailing replace never runs
  - route-history-adapter.spec.ts: given a popstate before 'initialized', when dispatched, then navigate is not called
  - route-history-adapter.spec.ts: given a popstate to '#/appendix' and navigate rejecting, when it settles, then one warn is logged and the hash is restored to currentRoute
  - route-history-adapter.spec.ts: given two popstates while the first navigate is pending, when routeChanges with history 'none' arrive, then pushState is never called
  - route-history-adapter.spec.ts: given a disconnected adapter, when popstate is dispatched, then navigate is not called and the URL is unchanged
- **Exit criteria:** All adapter rules green; lint green (void for un-awaited navigate).

#### 1.10 EngineFactory option routeHistory and RAF integration
Add `routeHistory?: boolean | IRouteHistoryOptions` to `IEngineFactoryOptions` in `src/types.ts` (TypeDoc with `@example`; default off).

In `EngineFactory.createEngine`, when the option is set:
- create `new RouteHistoryAdapter(engineInstance, this._windowRef, options === true ? undefined : options)`;
- add it to `adapters` (`engine-factory.ts:313-317`), so the catch path (`:329`) and `releaseEngine` (`:218`) disconnect it;
- also disconnect it synchronously next to `engineInputAdapter.disconnect()` in the `'destroyed'` listener (`:324`) and in `destroyEngine` (`:343`).

Write the integration spec with a real `EngineFactory` and `EligiusResourceImporter` on the jsdom window, using the RAF recipe of `src/test/integration/frame-parameters.spec.ts` (fake timers, mocked `performance.now`, a `requestAnimationFrame` stub that runs the tick at once, `createManualFrameScheduler()` as `engineOptions.frameScheduler`). Reset the hash in `beforeEach` with `history.replaceState(null, '', '#')` and assert `history.length` as deltas. Update the CLAUDE.md Adapters and engine lifecycle sections.

- **Files:** `src/types.ts`, `src/engine-factory.ts`, `src/test/unit/engine-factory.spec.ts`, `src/test/integration/route-history.spec.ts`, `CLAUDE.md`
- **Tests first:**
  - engine-factory.spec.ts: given routeHistory true and a configuration with routes, when an engine is created, then a popstate listener is on the factory's window and the adapter is not inert before init()
  - engine-factory.spec.ts: given no routeHistory option, when an engine is created, then no popstate or hashchange listener is added
  - engine-factory.spec.ts: given routeHistory true, when engine.destroy() is called without the returned destroy(), then the popstate listener is removed when 'destroyed' fires
  - engine-factory.spec.ts: given routeHistory true and a later adapter whose connect() throws, when createEngine throws, then no listener and no window claim remain
  - engine-factory.spec.ts: given two factories with routeHistory on one window, when each creates an engine, then one console.warn is logged
  - route-history.spec.ts: given '#/chapter-2' before createEngine, when await init() resolves, then engine.position is 20, ChapterTwo is active, playState is 'stopped', the hash is '#/chapter-2' and history.length is unchanged
  - route-history.spec.ts: given '#/appendix' and the sequence engine.init().then(() => engine.start()), when it settles, then extra plays from the appendix route
  - route-history.spec.ts: given a started engine in intro, when playback crosses 20, then the hash becomes '#/chapter-2' and history.length is unchanged
  - route-history.spec.ts: given the engine in chapter-2, when navigate('appendix') resolves, then the hash is '#/appendix' and history.length grew by 1
  - route-history.spec.ts: given the hash replaced with '#/chapter-2' and a popstate dispatched, when it settles, then currentTimelineUri is 'main', the position is 20 and the play state is kept
  - route-history.spec.ts: given navigate, then a scrub back into intro, when Back to the intro entry is simulated, then the engine rewinds to 0
  - route-history.spec.ts: given a destroyed engine, when popstate is dispatched, then nothing navigates and the hash is unchanged, and a new engine can claim the window
- **Exit criteria:** Factory wiring and integration green; engine-factory-lifecycle and engine-input integration specs green unchanged; build, check:types and test:published green.

#### 1.11 Route services
Add `getRoutes(): readonly IResolvedRoute[]` and `navigateToRoute(name: string, options?: INavigateOptions): void` to `IEngineServices` and `EngineServices`. Extend `TServicesEngine` (`engine-services.ts:123`) with `'routes' | 'navigate'`.

`navigateToRoute`:
- throws synchronously for an unknown name (did-you-mean);
- otherwise starts `void engine.navigate(name, options).catch(...)`, which logs with `console.error` and broadcasts `engine-command-error ['navigate', error]` on the services' eventbus;
- never returns the promise (an init action awaiting it would deadlock the transport queue).

Update the doc comment of `src/eventbus/events/engine-command-error.ts` to list `'navigate'`, and run `npm run events-metadata`.

- `createUnavailableServices` gets both members (throwing).
- `createMockServices` gets a `routes` option, `getRoutes`, and `navigateToRoute` as `vi.fn`.
- `engine-services.ts` gains no value imports (it is in the lint graph).

Update CLAUDE.md Engine services and the TESTING-GUIDE fixture notes.

- **Files:** `src/engine-services.ts`, `src/eventbus/events/engine-command-error.ts`, `src/test/fixtures/engine-services-factory.ts`, `src/test/unit/engine-services.spec.ts`, `specs/TESTING-GUIDE.md`, `CLAUDE.md`
- **Tests first:**
  - engine-services.spec.ts: given an engine with routes, when getRoutes is called, then the engine's routes are returned
  - engine-services.spec.ts: given services with an engine, when navigateToRoute('b', {history: 'replace'}) is called, then engine.navigate('b', {history: 'replace'}) was started and the call returned undefined synchronously
  - engine-services.spec.ts: given an unknown route name, when navigateToRoute is called, then it throws synchronously with Did you mean
  - engine-services.spec.ts: given navigate rejecting, when navigateToRoute was called, then engine-command-error ['navigate', error] is broadcast and nothing throws
  - engine-services.spec.ts: given createUnavailableServices, when getRoutes or navigateToRoute is called, then it throws naming the context
  - engine-services.spec.ts: given disposed services, when navigateToRoute is called, then it throws like the other lookups
- **Exit criteria:** Gates green; lint node-environment spec green; events metadata regenerated.

#### 1.12 navigateToRoute operation
Write `src/operation/navigate-to-route.ts`:
- `INavigateToRouteOperationData {routeName: string}` with `@type=ParameterType:string`, `@required` and `@erased` (no new parameter type, so Eligian's validator needs no change); `@category Action`.
- It deletes `routeName`, calls `this.services.navigateToRoute(routeName, {history})`, and returns the data without awaiting.
- `history` is `'replace'` when the running action (`this.action`) is a `TimelineAction` (instanceof), so automatic navigation from playback never pushes (D3), and `'push'` otherwise (event actions, actions run by DOMEventListenerController).
- The unknown-name error from services is rethrown with the operation name in the message.

Export the operation and its data interface from `src/operation/index.ts`. Run `npm run metadata` and `npm run generate-schema`, then regenerate `src/operation/README.md` (`npx typedoc --options typedoc-metadata.json`, then `npm run generate-readmes`). Mention the operation in CLAUDE.md.

- **Files:** `src/operation/navigate-to-route.ts`, `src/operation/index.ts`, `src/operation/README.md`, `src/test/unit/operation/navigate-to-route.spec.ts`, `CLAUDE.md`
- **Tests first:**
  - navigate-to-route.spec.ts: given routeName 'appendix' in a plain action scope, when the operation runs, then services.navigateToRoute('appendix', {history: 'push'}) was called and routeName is erased
  - navigate-to-route.spec.ts: given a scope whose action is a TimelineAction, when the operation runs, then navigateToRoute is called with history 'replace'
  - navigate-to-route.spec.ts: given an unknown routeName, when the operation runs, then it throws naming navigateToRoute and the route
  - navigate-to-route.spec.ts: given an init action running navigateToRoute on a real factory engine, when init is awaited, then init does not deadlock and the engine ends at the route
  - operations-readme.spec.ts (existing): given the regenerated README, then navigateToRoute is listed
- **Exit criteria:** Gates green; operation metadata and schema include navigateToRoute; lint conformance green (no chain helper imported).

#### 1.13 Position-source matrix (H4)
Integration checks that navigate and deep links work for the other built-in sources. Fix code only if a test exposes a defect.

- **Video** (`src/test/fixtures/video-element-factory.ts`): navigate while inactive sets `currentTime` and waits for `'seeked'`; a route past the media duration rejects; `play()` rejects `NotAllowedError` after a cross-timeline navigate while playing.
- **Scroll:** navigate calls `element.scrollTo` with the mapped top; with zero layout the engine position is pinned and nothing scrolls.
- **Keyboard:** navigate stores the position, and after `start()` the first key press goes through the engine's reconcile branch (skip semantics); a key step across a route gives `'playback'`.

Record each limitation for the README in 1.14.

- **Files:** `src/test/integration/route-navigation-sources.spec.ts`
- **Tests first:**
  - route-navigation-sources.spec.ts: given a video timeline after canplay, when navigate to a route at 12 is called while inactive, then video.currentTime is 12 after 'seeked' and the route's actions are active
  - route-navigation-sources.spec.ts: given a 30 s video and a route at 40, when navigate is called, then it rejects and nothing changed
  - route-navigation-sources.spec.ts: given a playing animation timeline and a video timeline whose play() rejects NotAllowedError, when navigate to the video route settles, then it rejects and currentRoute is the video route
  - route-navigation-sources.spec.ts: given a scroll timeline with scrollHeight 2000 and clientHeight 1000 over 100 s, when navigate to a route at 50 resolves, then scrollTo was called with top 500
  - route-navigation-sources.spec.ts: given a scroll element without layout, when navigate to a route at 50 resolves, then engine.position is 50 and the scroll offset is unchanged
  - route-navigation-sources.spec.ts: given a keyboard timeline with step 1 navigated to a route at 5 and started, when the right arrow is pressed, then the position is 6 and the actions covering 6 are active
  - route-navigation-sources.spec.ts: given a keyboard timeline in route a at 4 with route b at 5, when the right arrow is pressed, then routeChange(b, a, 'playback', 'replace') fires
- **Exit criteria:** Matrix green; every source limitation written down for the README.

#### 1.14 Documentation, Eligian hand-off, browser checklist, release 4.5.0
**README section "Routes and deep links":**
- the routes schema and rules (URL-safe unique names, action or position, the ambiguity, zero-length and same-position errors, the mediaplayer duration caveat, no placeholders for the list or names);
- the engine API with the cause and history tables;
- `routeHistory` and `prefix`, and the semantics table;
- the H1 authoring rule (a jump rebuilds covering and open-ended actions only; state set by actions that ended earlier, globals and earlier broadcasts are not replayed);
- "await init() before start()";
- the source caveats from 1.13;
- iframes share the top-level session history; a foreign hash is overwritten at the first route change; anchors to the current hash fire nothing;
- `navigateToRoute` in a timeline action runs again on every seek into its range;
- do not combine `routeHistory` with NavigationController navigation json or RoutingController until phase 3.

**CHANGELOG 4.5.0:** Added and Breaking (migration table). Bump `package.json` to 4.5.0.

**Spec documents:**
- `specs/009-routing/browser-checklist.md`: items to run by hand in Chrome, Firefox and Safari, with result columns.
- `specs/009-routing/browser-check/index.html`: a two-timeline page with layout anchors and a navigateToRoute button, loading `../../../dist/index.mjs` with an import map for jquery from `node_modules`.
- `specs/009-routing/eligian-handoff.md`: the Eligian steps of this roadmap with file:line references.

The hand-off is the only Eligian deliverable (owner decision 13, 2026-12-20): do not change any file outside this repository. specs/009-routing/eligian-handoff.md must be self-contained, so the owner can paste it into a session in the Eligian repository (F:\projects\eligius\eligian): what changed in eligius 4.5.0 and why, the routes configuration shape and rules, the engine, factory and operation API, the history semantics, and the suggested Eligian changes from the roadmap section 'Eligian hand-off' with file:line references into the Eligian repository. Bump package.json to 4.5.0 but do not publish or tag.

Final CLAUDE.md pass. Run build, `check:types`, `test:published` and the coverage report.

- **Files:** `README.md`, `CHANGELOG.md`, `CLAUDE.md`, `package.json`, `specs/009-routing/browser-checklist.md`, `specs/009-routing/browser-check/index.html`, `specs/009-routing/eligian-handoff.md`
- **Tests first:**
  - doc-tools specs (existing): given the regenerated READMEs, then they stay green
  - check:types: given the built declarations, when type-checked under NodeNext, Bundler and Node10, then the route types are self-contained in the DOM-free entries
  - manual: each browser-checklist item recorded pass or fail with the browser version (run by the owner before publishing)
- **Exit criteria:** All gates, build, check:types and test:published green; README, CHANGELOG and CLAUDE.md describe routes, navigate, routeHistory and navigateToRoute; the browser checklist is passed by the owner before npm publish.

### Phase 2: Configuration reach: route event, lint rules
**Goal:** Configurations, controllers and tools see routes: a `timeline-route-change` eventbus event, lint E330 (unknown route name) and W331 (navigateToRoute in an automatically started list).
**Estimate:** 1 day for one developer with an AI assistant.

#### 2.1 timeline-route-change eventbus event
Create `src/eventbus/events/timeline-route-change.ts` with args `[routeName: string | undefined, previousRouteName: string | undefined, cause: 'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop']`, written inline because the events generator copies type text verbatim; `@category Engine`. Export it from `src/eventbus/events/index.ts`. Forward the engine's `routeChange` as names only (no route objects and no history mode on the bus) in `EngineEventbusAdapter._subscribeToEngineEvents`. Run `npm run events-metadata`. Add the event to CLAUDE.md.

- **Files:** `src/eventbus/events/timeline-route-change.ts`, `src/eventbus/events/index.ts`, `src/adapters/engine-eventbus-adapter.ts`, `src/test/unit/adapters/engine-eventbus-adapter.spec.ts`, `CLAUDE.md`
- **Tests first:**
  - engine-eventbus-adapter.spec.ts: given a connected adapter, when the engine emits routeChange(b, a, 'playback', 'replace'), then timeline-route-change is broadcast with ['b', 'a', 'playback']
  - engine-eventbus-adapter.spec.ts: given a route change to undefined, when forwarded, then the first argument is undefined
  - engine-eventbus-adapter.spec.ts: given a disconnected adapter, when routeChange fires, then nothing is broadcast
- **Exit criteria:** Gates green; events metadata lists timeline-route-change.

#### 2.2 Lint E330 and W331
In `src/lint/lint-configuration.ts`, add `collectRouteNames` (tolerant of non-arrays and non-string names) and `routeNames: ReadonlySet<string>` to the `ILintContext` literal. In `src/lint/rules.ts`, next to the requestAction branch (`rules.ts:303`), add `lintNavigateToRoute`:
- **E330:** a literal `routeName` that no route has, reported at `childPath(dataPath, 'routeName')` with did-you-mean, or the fallback "Route names come from routes[].name."; non-literal chain values are skipped (W150 reports them).
- **W331:** `navigateToRoute` in a list whose `startsEmpty` is true (timeline and init actions); the message says it runs again on every seek or deep link into the action's range, and that from an init action it competes with deep links.

Update the code lists in `lint-configuration.ts`, `src/lint.ts` and CLAUDE.md. Add seeded-corpus cases.

- **Files:** `src/lint/lint-configuration.ts`, `src/lint/rules.ts`, `src/lint/types.ts`, `src/lint.ts`, `src/test/unit/lint/lint-configuration.spec.ts`, `src/test/unit/lint/seeded-corpus.spec.ts`, `CLAUDE.md`
- **Tests first:**
  - lint-configuration.spec.ts: given navigateToRoute with routeName 'apendix' in an action and a route 'appendix', when linted, then E330 at the routeName path suggests 'appendix'
  - lint-configuration.spec.ts: given a routeName '$operationdata.target', when linted, then no E330 is reported and W150 is
  - lint-configuration.spec.ts: given no routes and a navigateToRoute, when linted, then E330 says route names come from routes[].name
  - lint-configuration.spec.ts: given navigateToRoute in a timeline action, when linted, then W331 is reported at that operation
  - seeded-corpus.spec.ts: given the seeded E330 and W331 configurations, when linted, then exactly those codes are reported
- **Exit criteria:** Gates green; conformance.spec.ts green.

#### 2.3 Fluent API routes (dropped)
Dropped by the owner on 2026-12-20. Nothing else depends on it; configurations declare routes in JSON or through Eligian.

### Phase 3: Menu from routes and legacy navigation removal
**Goal:** One navigation model. NavigationController renders its menu from routes and follows `timeline-route-change`. RoutingController, the navigation json, `navigation-data.ts`, `RequestVideoUriInterceptor`, `before-request-timeline-uri` and the nine legacy navigation and video-url events are removed. `autoNext` is dropped without replacement.
**Estimate:** 3 days for one developer with an AI assistant, plus Eligian fixture updates.

#### 3.1 Route menu fields
Add optional `label?: string`, `translationKey?: string` and `menu?: boolean` to `IRouteConfigurationBase`, and `label?`, `translationKey?` and `menu: boolean` (default true) to `IResolvedRoute`. Validate them in `resolveRoutes` (strings or boolean when present) with paths. Regenerate the schema.

- **Files:** `src/configuration/types.ts`, `src/configuration/route-resolution.ts`, `src/test/unit/configuration/route-resolution.spec.ts`
- **Tests first:**
  - route-resolution.spec.ts: given a route without menu, when resolved, then menu is true
  - route-resolution.spec.ts: given menu 'yes', when resolved, then it throws at routes[0].menu
  - route-resolution.spec.ts: given a label and a translationKey, when resolved, then both are kept
- **Exit criteria:** Gates green; schema shows the three optional fields.

#### 3.2 NavigationController from routes: rendering and navigation
Rewrite NavigationController: data `{selectedElement}` (`@dependency`) and `configurationKeys = [] as const`. `init` copies the data. `attach`:
- returns without a container;
- calls `beginAttach`;
- reads `services.getRoutes()` filtered by `menu !== false`;
- builds `ul > li > a[href=prefix-independent '#/' + name]`, with the label or name as text for now;
- on click: `preventDefault` and `services.navigateToRoute(name)`, with errors reported through `eventbus.reportError`;
- on keydown Space: the same.

`detach` is idempotent and safe after a partial attach. Remove the json input and `autoNext`. Rewrite `NavigationController.spec.ts`. Run `ctrls-metadata` and regenerate `src/controllers/README.md`.

- **Files:** `src/controllers/navigation-controller.ts`, `src/test/unit/controllers/NavigationController.spec.ts`, `src/controllers/README.md`
- **Tests first:**
  - NavigationController.spec.ts: given three routes with one menu:false, when attached, then two anchors with href #/name are rendered in route order
  - NavigationController.spec.ts: given a click on an anchor, when handled, then the default is prevented and navigateToRoute(name) is called
  - NavigationController.spec.ts: given Space on a focused anchor, when handled, then navigateToRoute(name) is called
  - NavigationController.spec.ts: given detach called twice and after a failed attach, when run, then nothing throws and no listener remains
- **Exit criteria:** Gates green; configuration-keys and lint conformance specs green.

#### 3.3 NavigationController highlight and translated labels
Add `services.getCurrentRoute()` (`TServicesEngine` gains `'currentRoute'`; `createUnavailableServices` and `createMockServices` updated). NavigationController:
- highlights from `getCurrentRoute()` at attach and from `timeline-route-change` through `addListener`, with `aria-current='page'` and `current-menu-item` on exactly one anchor, and none when the route is undefined or not in the menu;
- renders `translationKey` labels through an internal LabelController (`services.createInstance`, tracked before attach, detached in detach).

Rewrite `NavigationController.engine.spec.ts` against a real engine with `routeHistory`.

- **Files:** `src/engine-services.ts`, `src/test/fixtures/engine-services-factory.ts`, `src/controllers/navigation-controller.ts`, `src/test/unit/controllers/NavigationController.spec.ts`, `src/test/unit/controllers/NavigationController.engine.spec.ts`, `src/test/unit/performance/memory-leak-detection.spec.ts`
- **Tests first:**
  - NavigationController.spec.ts: given the current route chapter-2, when attached, then only the chapter-2 anchor has aria-current=page
  - NavigationController.spec.ts: given timeline-route-change ['appendix', 'chapter-2', 'navigate'], when broadcast, then the highlight moves to appendix
  - NavigationController.spec.ts: given a route change to a route not in the menu, when it fires, then no anchor is highlighted
  - NavigationController.spec.ts: given a route with a translationKey, when attached, then a LabelController renders its text and is detached on detach
  - NavigationController.engine.spec.ts: given a real engine with routeHistory, when a menu anchor is clicked, then the engine navigates, the hash is pushed and aria-current moves
- **Exit criteria:** Gates green; memory-leak spec green for attach/detach cycles.

#### 3.4 Remove RoutingController, the interceptor and navigation-data
Delete:
- `src/controllers/routing-controller.ts`, its exports and its spec;
- `src/controllers/helper/navigation-data.ts`;
- `RequestVideoUriInterceptor`, its export from `src/eventbus/index.ts`, its spec, and its registration in `engine-factory.ts:265-270`;
- the `before-request-timeline-uri` event and its index entry.

Update:
- `engine-factory-lifecycle.spec.ts` (drop the `before-request-timeline-uri` counts) and `memory-leak-detection.spec.ts` (drop the RoutingController cases);
- the `add-controller-to-element` json-sharing test, rewritten with two test-local controller classes that declare `configurationKeys = ['json']`;
- the `add-controller-to-element` JSDoc example and the importer comment (`eligius-resource-importer.ts:198`).

Run `npm run metadata` and regenerate both READMEs. The CHANGELOG records the dropped built-in controller name as Breaking.

- **Files:** `src/controllers/routing-controller.ts`, `src/controllers/index.ts`, `src/controllers/helper/navigation-data.ts`, `src/eventbus/request-video-uri-interceptor.ts`, `src/eventbus/index.ts`, `src/eventbus/events/before-request-timeline-uri.ts`, `src/eventbus/events/index.ts`, `src/engine-factory.ts`, `src/operation/add-controller-to-element.ts`, `src/importer/eligius-resource-importer.ts`, `src/controllers/README.md`, `src/operation/README.md`, `src/test/unit/controllers/RoutingController.spec.ts`, `src/test/unit/eventbus/request-video-uri-interceptor.spec.ts`, `src/test/integration/engine-factory-lifecycle.spec.ts`, `src/test/unit/performance/memory-leak-detection.spec.ts`, `src/test/unit/operation/add-controller-to-element.spec.ts`, `CHANGELOG.md`
- **Tests first:**
  - add-controller-to-element.spec.ts: given loadJson followed by two test-local controllers with configurationKeys ['json'], when both attach, then the loaded json reaches both and a configured json is erased after its controller
  - engine-factory.spec.ts: given a created engine, when request-timeline-uri is broadcast, then the engine switches timeline and no before-request-timeline-uri is broadcast
  - configuration-keys.spec.ts (existing): given the built-in controllers, then RoutingController is absent and every list matches the metadata
- **Exit criteria:** Gates green; no RoutingController reference in src.

#### 3.5 Remove the legacy events; navigate play-state docs
Delete `request-video-url`, `before-request-video-url`, `navigate-to-video-url`, `video-complete`, `request-video-cleanup`, `request-current-video-position`, `push-history-state`, `request-current-navigation` and `highlight-navigation` from `src/eventbus/events` and its index. Run `npm run events-metadata`. Re-point the `event-arg-metadata` generator spec to another event as its example. Add to `specs/009-routing/eligian-handoff.md` the Eligian specs that use `before-request-video-url` as a fixture. CHANGELOG Breaking.

Also (owner, 2026-12-20), docs only, no behaviour change: correct the navigate() play-state wording. The TypeDoc of `EligiusEngine.navigate` (`src/eligius-engine.ts`, 'a stopped or paused engine stays so'), `IEligiusEngine.navigate` (`src/types.ts`, 'starts a stopped or paused engine') and README 'Routes and deep links' (the play-state bullet) must say: a stopped engine stays stopped; a paused engine stays paused on the same timeline, but a navigate to a route on another timeline leaves it 'stopped' (the new timeline's source is not activated; accepted roadmap decision 7); a playing engine plays on from the route. Check CLAUDE.md and eligian-handoff.md for the same wording.

- **Files:** `src/eventbus/events/index.ts`, `src/eventbus/events/request-video-url.ts`, `src/eventbus/events/before-request-video-url.ts`, `src/eventbus/events/navigate-to-video-url.ts`, `src/eventbus/events/video-complete.ts`, `src/eventbus/events/request-video-cleanup.ts`, `src/eventbus/events/request-current-video-position.ts`, `src/eventbus/events/push-history-state.ts`, `src/eventbus/events/request-current-navigation.ts`, `src/eventbus/events/highlight-navigation.ts`, `src/test/unit/tools/code-generator/event-arg-metadata.spec.ts`, `specs/009-routing/eligian-handoff.md`, `CHANGELOG.md`, `CLAUDE.md`, `src/eligius-engine.ts`, `src/types.ts`, `README.md`
- **Tests first:**
  - event-arg-metadata.spec.ts: given the timeline-route-change event file, when metadata is generated, then its labelled args are extracted
  - events-metadata: given the events index, when npm run events-metadata runs, then it succeeds with no missing file
- **Exit criteria:** Gates green including build, check:types and test:published; grep finds no removed event name in src. The navigate() docs no longer say a paused engine stays paused after a navigate to another timeline.

#### 3.6 Automatic runs replace history (playback-event navigation)
Owner request 2026-12-20: a real fix for the gap left by phase 2. Today navigateToRoute pushes a history entry when it runs in an event action on an event the engine broadcasts during playback (timeline-complete, timeline-route-change, ...), so chaining chapters with 'on timeline-complete, navigateToRoute next' grows history by one entry per chapter and Back steps through every chapter (against D3). Fix: (1) Replace the unreleased optional `rootAction` parameter of IAction.start / IEndableAction.end (added in phase 2) with an optional run context `IActionRunContext {rootAction: IAction; automatic: boolean}` (exported type, TypeDoc). Thread it through Action, EndableAction and TimelineAction (_runOperations, _createScopeStack, _pushScope) exactly as rootAction is threaded now. Add read-only `IOperationScope.automatic: boolean` next to `rootAction`: true when the engine itself started the outermost run. (2) Defaults: a TimelineAction run with no context is automatic (the engine dispatches it); the engine passes {automatic: true} when it starts and ends init actions (eligius-engine.ts init loop and the init end path); any other run without context is not automatic (controllers such as DOMEventListenerController, KeyboardController, NavigationController and host code). (3) Move PLAYBACK_EVENT_NAMES out of src/lint/automatic-lists.ts into a DOM-free shared module (suggested src/eventbus/playback-events.ts, no jquery or lottie-web reachable) imported by both the linter and ActionRegistryEventbusListener. handleEvent passes {rootAction: action, automatic: PLAYBACK_EVENT_NAMES.has(baseEventName)} to action.start, using the event name BEFORE the ':topic' suffix is appended. (4) startAction and endAction pass the caller's context on ({rootAction: this.rootAction ?? this.action, automatic: this.automatic}). (5) navigateToRoute: history 'replace' when this.automatic, else 'push' (drop the instanceof TimelineAction check; keep `rootAction` on the scope since other code may use it). (6) Lint W331 narrows to lists that re-run on every seek or deep link: timeline action start/end operations, init action operations, and lookup actions those lists request (keep the transitive requestAction propagation, but no longer seed it from playback-event actions). Event actions on playback events no longer get W331; 'on timeline-complete, navigateToRoute next chapter' becomes the documented way to chain chapters (autoNext was removed in phase 3). (7) Docs: navigateToRoute TypeDoc, README 'Routes and deep links' (history rules table: automatic runs replace; the event-name limit: host code that broadcasts a playback event name itself also counts as playback; warn that two timeline-route-change actions navigating to each other's routes loop forever), CHANGELOG 4.5.0 (rewrite the phase 2 rootAction entries as IActionRunContext; Added IOperationScope.automatic; W331 narrowed), CLAUDE.md (IOperationScope list, Routes paragraph, Linting W331), eligian-handoff.md if it describes W331 or the push/replace rule. Regenerate operation metadata and READMEs (npx typedoc --options typedoc-metadata.json, npm run generate-readmes) when operation doc comments change.

- **Files:** `src/action/types.ts`, `src/action/action.ts`, `src/action/endable-action.ts`, `src/action/timeline-action.ts`, `src/operation/types.ts`, `src/operation/start-action.ts`, `src/operation/end-action.ts`, `src/operation/navigate-to-route.ts`, `src/eventbus/actionregistry-eventbus-listener.ts`, `src/eventbus/playback-events.ts`, `src/eligius-engine.ts`, `src/lint/automatic-lists.ts`, `src/lint/rules.ts`, `src/test/unit/operation/navigate-to-route.spec.ts`, `src/test/unit/eventbus/actionregistry-eventbus-listener.spec.ts`, `src/test/unit/lint/lint-configuration.spec.ts`, `src/test/integration/route-history.spec.ts`, `README.md`, `CHANGELOG.md`, `CLAUDE.md`, `specs/009-routing/eligian-handoff.md`
- **Tests first:**
  - actionregistry-eventbus-listener.spec.ts: given an action registered for timeline-complete, when the event is broadcast, then the action runs with automatic true
  - actionregistry-eventbus-listener.spec.ts: given an action registered for timeline-complete with a topic, when broadcast with that topic, then automatic is still true
  - actionregistry-eventbus-listener.spec.ts: given an action registered for a non-playback event, when broadcast, then automatic is false
  - navigate-to-route.spec.ts: given a scope with automatic true in an event action, when navigateToRoute runs, then it navigates with history 'replace'
  - navigate-to-route.spec.ts: given an action started by a DOMEventListenerController-style call (no context), when navigateToRoute runs, then history is 'push'
  - navigate-to-route.spec.ts: given an automatic event action that startAction's a lookup action containing navigateToRoute, when it runs, then history is 'replace'
  - eligius-engine (init): given an init action with navigateToRoute, when init runs, then the navigation uses history 'replace'
  - lint-configuration.spec.ts: given navigateToRoute in an event action on timeline-complete, when linted, then no W331 is reported
  - lint-configuration.spec.ts: given navigateToRoute in a timeline action and in a lookup action requested from one, when linted, then W331 is still reported
  - route-history.spec.ts (integration, RAF engine, routeHistory on): given an event action on timeline-complete that navigates to the next chapter on another timeline, when chapter 1 ends, then the URL is replaced (no pushState) and history length is unchanged
- **Exit criteria:** Gates green including build, check:types and test:published; no remaining use of the old rootAction start/end parameter; PLAYBACK_EVENT_NAMES defined once; src/test/unit/lint/node-environment.spec.ts and conformance.spec.ts green.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| H1: a deep link skips state set by actions that ended before the target | README authoring rule (covering or open-ended actions); W331 warns about automatic `navigateToRoute`; replay mode is a later feature if Eligian presentations need it. |
| Changes to `_seekSourceAndReconcile` and `_switchTimeline` (the most delicate engine code) | Defaults reproduce today's behaviour; every existing transport, engine and frame spec must stay green unchanged; new behaviour lives behind `mode: 'navigate'`. |
| Real-browser popstate/hashchange differences | The dedupe works with both, either or one event; the manual checklist (1.14) in Chrome, Firefox and Safari is a release gate. |
| History API throttling (`SecurityError`) during scroll, keyboard or loop crossings | 250 ms coalescing of replace writes, try/catch with one warning; checklist item for fast scrubbing. |
| Video lands slightly off the requested position, autoplay blocked, media without Range support | Run-time duration check; navigate keeps the play state, so deep links never autoplay; the route is announced before activation and navigate rejects with the error; documented. |
| Scroll deep link before layout, or browser scroll restoration | Documented; the host can set `history.scrollRestoration = 'manual'`. |
| Host calls `start()` without awaiting `init()` | `start` is then queued before the deep link, so the actions at 0 show briefly; documented. The Eligian sequence `init().then(start)` is tested. |
| `routeChange('init')` precedes a deep-link navigate (menu flash) | Documented; NavigationController (phase 3) highlights only after the change settles. |
| A foreign hash is overwritten at the first route change; a page with its own `#/` router | Documented; the `prefix` option (`'#!/'`). |
| Eligian's current `navigate "<Timeline>"` creates no Back entry (switch replaces) | Eligian adds `navigate to route` emitting `navigateToRoute` (hand-off); open decision. |
| NavigationController or RoutingController combined with `routeHistory` in phases 1-2 | README warning; phase 3 replaces them. |
| Breaking type additions (`IEligiusEngine`, `IEngineServices`) | Only Eligian consumes them and it implements neither; CHANGELOG Breaking. |
| Eligian pin is exact (4.4.0) | Hand-off lists every Eligian file; the bump happens in the same window. |

## Owner decisions (resolved 2026-12-20)

Decisions 1 to 12 are accepted as recommended. Decision 13 is changed: Eligian work is out of scope for this repository; increment 1.14 writes a self-contained `specs/009-routing/eligian-handoff.md` that the owner passes to a session in the Eligian repository. Phase 2 and phase 3 stay in the roadmap. Later on 2026-12-20 the owner asked for both: phase 2 without increment 2.3 (fluent API), and all of phase 3.

The decisions as proposed:

1. **D3 for seeks and switches.** Only `navigate` pushes. Progress-bar scrubs, `timeline-seek-request`, `switchTimeline`, `request-timeline-uri`, keyboard steps and scroll crossings replace. Consequence: Eligian's existing `navigate "<Timeline>"` buttons create no Back entry until Eligian emits `navigateToRoute`. Recommended: accept.
2. **`navigateToRoute` history mode is inferred from the running action:** replace inside a timeline action, push elsewhere, with no configuration field. Recommended: accept.
3. **Factory option:** `routeHistory?: boolean | IRouteHistoryOptions` with `prefix` (default `'#/'`). Recommended.
4. **Route names restricted to** `/^[A-Za-z0-9][A-Za-z0-9._~-]*$/` (no percent-encoding; `/` stays free for the D1 offset; placeholders rejected). Recommended.
5. **Resolver strictness:** reject two routes at one position on a timeline, ambiguous action names, and action routes onto zero-length actions. The alternative is warnings, with the first declaration winning. Recommended: reject.
6. **After `stop()`:** `currentRoute` is the route at 0 (recommended), or keep the last route as a natural end does.
7. **Cross-timeline navigate from a non-playing engine** leaves the new timeline inactive, so `playState` reads `'stopped'`. Recommended: accept.
8. **Home route and empty entries:** `routes[0]` is the home route. An empty initial hash is tagged with the current route. Back to an empty entry goes home. Back to an entry naming the current route rewinds to its start. Recommended.
9. **Navigating to the current route** rewinds to its start with no `routeChange` and no history entry. Recommended.
10. **Replace writes are coalesced** to at most one per 250 ms. Recommended.
11. **No replay mode:** deep links use seek (skip) semantics plus a documented authoring rule. Recommended.
12. **RoutingController and NavigationController stay untouched in phases 1 and 2,** with a README warning. Removal and the menu rebuild are phase 3, run only on request. Confirm, and decide whether phase 2 and phase 3 are wanted at all. (Both wanted; phase 2 without 2.3.)
13. **(Changed: hand-off document only.) Eligian scope in the same release window:** pin bump, `timelineFlow` removal, `route` element (position routes), `navigate to route` verb, and the bundler opt-in.
