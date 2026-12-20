# 009 candidate plans

Two planners with opposite angles, 2026-12-20. The roadmap ([roadmap.md](roadmap.md)) is a hybrid built on Plan A.

## Plan A: Routes for linear presentations, minimal plan (A): deep links and Back/Forward through one engine verb and one opt-in adapter

**Angle:** MINIMAL. Phase 1 alone delivers the owner's two goals: deep links and Back/Forward. It adds typed `routes` with DOM-free resolver validation, `engine.navigate(name)`, `engine.currentRoute` and a `routeChange` engine event with a cause, and one opt-in `RouteHistoryAdapter` wired through `IEngineFactoryOptions.routeHistory`. RoutingController goes because it writes the same URL and history and would fight the adapter. NavigationController, the navigation json, the legacy video-url events, the `navigateToRoute` operation, an eventbus route event, lint rule E330 and the fluent API all wait. Plain `<a href="#/name">` anchors in the layout template already give a configuration-only menu with Back support once the adapter listens to hashchange. Phases 2 and 3 are listed so the owner can decide on them, but nothing in phase 1 depends on them.

A presentation author adds a `routes` array to the configuration: each route has a name, a timeline, and either a timeline action (the route is that action's start) or a fixed position. The resolver checks the array and reports each error with its JSON path. It also resolves every route to a plain `{name, timelineUri, position}`, so the engine never looks anything up by action name at run time. The engine gets one verb, `navigate(name)`, which runs as one task in the transport queue: a seek on the same timeline, or a switch that keeps the play state for another timeline. It also tracks `currentRoute` from the position it last reconciled or dispatched, with a single comparison per tick in the common case. It emits `routeChange(route, previous, cause)`. A host that passes `routeHistory: true` to its `EngineFactory` gets a `RouteHistoryAdapter` on the factory's window. On `initialized` the adapter reads `#/name` and navigates there before the host's `start()`. It pushes a history entry only for cause `navigate`, replaces it for playback, seeks, switches and stops (D3), and turns popstate and hashchange into navigations that do not write. When destroyed it removes every listener and leaves the URL alone. Removing the RoutingController and `timelineFlow` is the only breaking cleanup. About 4.5 developer-days.

### Goals

- Deep links: opening `page.html#/chapter-2` lands on route `chapter-2` after the init actions and before any `start()` the host calls after `await engine.init()`; reload lands at the start of the route (D1).
- Back and Forward between places: only `navigate` (user-started: host code, a hashchange from an anchor, a typed hash) adds a history entry; playback, seeks, switches, stops and loop wraps only replace the current entry (D3), so a three-hour presentation adds zero entries by itself.
- Typed `routes` in `IEngineConfiguration` with action-start or fixed-position targets (D4), in the generated JSON schema, validated by `ConfigurationResolver` with a JSON path in every error, DOM-free (reachable from `src/lint.ts`).
- `engine.navigate(name)`, `engine.currentRoute`, `engine.routes` and the `routeChange` engine event with a cause (`init`, `navigate`, `playback`, `seek`, `switch`, `stop`).
- `currentRoute` agrees with the actions on screen: it is computed from the same position the engine reconciled or dispatched (`_lastPosition`), never from a source position that differs from it.
- Per-tick cost: one comparison in the common case (the position is still inside the current route's segment), a binary search over a prebuilt per-timeline array otherwise, no allocation unless the route changes (H3).
- Hash URLs only (D2), using the factory's window (iframes, several windows), one URL owner per window, nothing left behind after destroy.
- Remove RoutingController (it writes `#/<id>/<seconds>` with pushState on the global window and would fight the adapter) and the `timelineFlow` placeholder.

### Non-goals

- Branching presentations, variables or user choices that survive a deep link (a later extension would need a serialisable state snapshot in history.state and a replay of state-setting actions; not designed here).
- An exact-resume offset in the URL (D1 leaves it for later; it would be `#/name/+12.5` relative to the route start).
- Path URLs or server rewrites (D2).
- The `navigateToRoute` operation, an eventbus `route-change` event and a `timeline-navigate-request` command (phase 2, deferred). Phase 1 user navigation comes from host code (`engine.navigate`) and plain `<a href="#/name">` anchors that the adapter picks up through hashchange.
- Lint rule E330 for unknown route names in operation data (only meaningful once `navigateToRoute` exists). Resolver route errors reach the linter as E001 with their path in phase 1, because `routes` replaces `timelineFlow` in `TOP_LEVEL_KEYS`.
- Fluent `ConfigurationFactory.addRoute` (Eligian, the only consumer, emits JSON from its own IR, not through the fluent API).
- Rebuilding NavigationController from routes, menu fields (`label`, `translationKey`, `menu`) on routes, autoNext under D3 (phase 3, deferred).
- Removing the dead legacy video-url events, `push-history-state`, `request-current-navigation`, `highlight-navigation`, `navigation-data.ts` and `RequestVideoUriInterceptor` (phase 3; they do not conflict with routes).
- Replaying actions that lie wholly before a deep-link target (H1 gap); phase 1 documents the authoring rule instead.
- Document title updates, scroll restoration control, or a hash prefix option.

### API design

## Configuration types (`src/configuration/types.ts`, DOM-free)

Re-exported by `src/index.ts` and `src/runtime.ts` (`export *`), and type-only by `src/lint.ts` and `src/configuration-api.ts` (`export type *`). No edits to the entry files.

```ts
interface IRouteConfigurationBase {
  /** Unique route name, shown in the URL as #/<encodeURIComponent(name)> */
  name: string;
  /** uri of the timeline the route lies on */
  timelineUri: string;
}

/** A route at the start of a named timeline action (recommended, D4) */
export interface IActionRouteConfiguration extends IRouteConfigurationBase {
  /** Name of exactly one timeline action on that timeline */
  action: string;
  position?: never;
}

/** A route at a fixed position in seconds (D4 fallback) */
export interface IPositionRouteConfiguration extends IRouteConfigurationBase {
  /** @minimum 0 */
  position: number;
  action?: never;
}

export type TRouteConfiguration =
  | IActionRouteConfiguration
  | IPositionRouteConfiguration;

/** A route after resolution: the action target is replaced by its start */
export interface IResolvedRoute {
  readonly name: string;
  readonly timelineUri: string;
  readonly position: number;
}

export interface IEngineConfiguration {
  // ...
  routes?: TRouteConfiguration[];   // replaces timelineFlow?: ITimelineFlow
}
export interface IResolvedEngineConfiguration {
  // ...
  /** Declaration order; optional so hand-built resolved configs need no edit */
  routes?: IResolvedRoute[];        // replaces timelineFlow?: ITimelineFlow
}
// REMOVED: export type ITimelineFlow
```

The generated schema gets `routes` automatically (`additionalProperties: false`, union expressed as `anyOf` with `never` optionals). The resolver still enforces "action XOR position", because schema errors carry no engine path.

## Resolution (`src/configuration/route-resolution.ts`, new, DOM-free, internal)

```ts
export function resolveRoutes(
  routes: unknown,
  timelines: IResolvedTimelineConfiguration[]
): IResolvedRoute[] | undefined;
```

It imports only `@util/find-closest-names.ts`, `@util/guards/*` and types. `ConfigurationResolver.process` calls it after `resolveTimelines` and before the event-action registration loop, sets `resolvedConfig.routes`, and also rejects a defined `timelineFlow` with `Invalid configuration at timelineFlow: timelineFlow was removed in 4.5.0; use routes`. A value of `undefined` is accepted, because Eligian writes that literal today. Every error uses the existing format: `Invalid configuration at routes[i].<field>: ...` / `Duplicate route name 'x' at routes[0].name and routes[3].name`.

## Engine (`src/types.ts`, `src/eligius-engine.ts`)

```ts
export type TRouteChangeCause =
  | 'init'      // evaluated once after the init actions, before 'initialized'
  | 'navigate'  // engine.navigate()
  | 'playback'  // a position update from the source (ticks, video, scroll, keys, pause flush, loop wrap)
  | 'seek'      // engine.seek() / timeline-seek-request
  | 'switch'    // engine.switchTimeline() / request-timeline-uri / KeyboardStepSource timeline-switch
  | 'stop';     // engine.stop(): evaluated at position 0

export type EngineEvents = {
  // ...existing
  /** currentRoute changed; fires before the start operations of the reached actions run */
  routeChange: [
    route: IResolvedRoute | undefined,
    previous: IResolvedRoute | undefined,
    cause: TRouteChangeCause,
  ];
};

export interface IEligiusEngine {
  // ...existing
  /** All routes in declaration order (empty when the configuration has none) */
  readonly routes: readonly IResolvedRoute[];
  /**
   * Route of the current timeline with the greatest position <= the position the
   * engine last reconciled or dispatched; undefined before the first route of the
   * timeline or when it has none. Kept at the last route after a natural end.
   */
  readonly currentRoute: IResolvedRoute | undefined;
  /**
   * Moves to the route through the transport queue: a seek on the current timeline,
   * otherwise a timeline switch that keeps the play state (activates the new source
   * only when the old one was playing and no pause/stop/start/destroy came after this
   * call). Supersedes earlier queued seeks and navigations (last wins).
   * Emits routeChange with cause 'navigate' when the route changes.
   * Never await it from an operation or init action (queue deadlock).
   *
   * @throws (rejects) before init(); for an unknown name (did-you-mean); when the
   *   route's position exceeds the source duration at run time; when the target
   *   source is not seekable and the position is > 0; when the source seek or the
   *   activation of a playing switch rejects (routeChange has fired by then).
   * Resolves without effect after destroy() or when superseded.
   */
  navigate(name: string): Promise<void>;
}
```

Internal engine changes (not exported):
- `_createTimelineLookup()` also builds `_routesByName: Map<string, IResolvedRoute>`, `_routeTables: Map<uri, {positions: number[]; routes: IResolvedRoute[]}>` (sorted by position) and resets `_currentRoute` and `_routeIndex`.
- `_updateRoute(position, cause)` uses an O(1) segment check against `_routeIndex`, else `upperBound` (already in the file), and emits only on change. It is called wherever `_lastPosition` gets a real position: both branches of `_onTimeHandler` (`playback`), `_seekSourceAndReconcile` (`seek` or `navigate`, via a new `cause` parameter), `_switchTimeline` after `_lastPosition = target` (`switch` or `navigate`), `stop()` (at 0, `stop`), and the end of `_initializeTimelineProvider` before `emit('initialized')` (`init`).
- `_switchTimeline(config, position, playToken, mode)` gains `mode: {cause: 'switch' | 'navigate'}`. For `navigate`: after `_prepareProvider` it checks the duration and seekability before deactivating the old source; it seeks also at position 0 when seekable; and it activates only if the previous source was `'active'` at run time. With `'switch'` it behaves exactly as today.
- `navigate()` bumps `_positionToken`, captures `_playToken`, cancels pending starts, increments `_pendingSeeks`, and schedules one task. At run time that task reads `_currentTimelineUri` and branches (seek steps or switch). The seek post-processing (`seekComplete`, the `'seek'` frame, `time`) is extracted from `seek()` into `_finishSeek(step, token)` and shared.

## Adapter (`src/adapters/route-history-adapter.ts`, exported from `src/adapters/index.ts`, so from `eligius` and `eligius/runtime` only)

```ts
export class RouteHistoryAdapter implements IAdapter {
  constructor(engine: IEligiusEngine, windowRef: Window);
  connect(): void;     // idempotent; claims windowRef, inert + one console.warn if another adapter owns it; inert and silent if engine.routes is empty
  disconnect(): void;  // idempotent; removes popstate/hashchange and engine listeners, releases the claim only if it owns it; never touches the URL
}
```

It uses only `windowRef.location.hash`, `windowRef.history.pushState/replaceState/state` and `windowRef.add/removeEventListener`. A module-level `WeakMap<Window, RouteHistoryAdapter>` is the ownership registry, shared by index and runtime because they come from one tsdown build. The URL codec is internal: `'#/' + encodeURIComponent(name)`, and decoding accepts only `#/`, with `decodeURIComponent` in a try/catch (a malformed escape counts as an unknown name). On replace it passes the existing `history.state` through, and on push it uses `null`.

## Factory option (`src/types.ts`, `src/engine-factory.ts`)

```ts
export interface IEngineFactoryOptions {
  // ...existing
  /**
   * Sync the URL hash (#/<route>) with the routes of every engine this factory
   * creates: deep links on init, pushState for navigate(), replaceState otherwise,
   * Back/Forward and hand-edited hashes navigate. One engine per window owns the URL.
   * Default false.
   */
  routeHistory?: boolean;
}
```

`createEngine` adds `new RouteHistoryAdapter(engineInstance, this._windowRef)` to `adapters` when the option is set, so the catch path and `releaseEngine` disconnect it. It also disconnects the adapter synchronously next to `engineInputAdapter.disconnect()` in the `'destroyed'` listener and in `destroyEngine`.

## Removed
- `RoutingController`, `IRoutingControllerOperationData` (from `src/controllers/index.ts`, so from both engine entries and from the built-in controller name set).
- `ITimelineFlow`, `IEngineConfiguration.timelineFlow`, `IResolvedEngineConfiguration.timelineFlow`.

Nothing changes in `src/metadata.ts`, `src/lint.ts` or `src/configuration-api.ts` beyond the type re-exports, which happen automatically.

### Semantics

Routes in the example: `intro`@0 and `chapter-2`@20 on timeline `main` (RAF, 60 s), `appendix`@0 on timeline `extra`. "Hash equal" means that `location.hash` already decodes to the route name, so the adapter writes nothing. Event order inside a same-timeline jump: `seekStart`, `routeChange`, `seekComplete`, `time`. Inside a switch: `timelineChange`, `routeChange`, then activation if any.

| Situation | What the engine does | currentRoute after | History call | Events |
|---|---|---|---|---|
| Init, before any deep link | Runs the init actions and evaluates the route at the source position (0) | `intro` (undefined if no route at 0) | none (the adapter ignores cause `init`) | `routeChange(intro, undefined, 'init')`, then `initialized` |
| Deep link, valid (`#/chapter-2`) | The adapter read the hash at `connect()`. On `initialized` it calls `navigate('chapter-2')`, which is queued behind the init task and so before a `start()` issued after `await init()`. Same timeline: seek and reconcile at 20, play state kept (stopped) | `chapter-2` | none (hash equal) | `seekStart`, `routeChange(chapter-2, intro, 'navigate')`, `seekComplete`, `time` |
| Deep link to another timeline (`#/appendix`) | Switch without activation: deactivate `main`, end its actions, seek `extra` to 0, `timelineChange`, reconcile | `appendix` | none | `timelineChange`, `routeChange(appendix, intro, 'navigate')` |
| Deep link, unknown (`#/chapter-9`, or a malformed escape) | One `console.warn` (did-you-mean plus the known names), then the adapter navigates to `routes[0]` as its own navigation | `routes[0]` | `replaceState(#/<routes[0]>)` once the navigation settles | `routeChange` only if the route differs |
| No hash, or `#` / `#/` | No navigation | `intro` | `replaceState(#/intro)` on `initialized` (tags the first entry so a reload lands there and Back leaves the page); no write if currentRoute is undefined | none extra |
| Foreign hash (`#section`, not `#/`) | Nothing | `intro` | none at init; the next route change replaces it | none |
| User `engine.navigate('chapter-2')` while playing at 5 | Seek to 20, keeps playing; routes and actions settle together | `chapter-2` | `pushState(null, '', '#/chapter-2')` | `seekStart`, `routeChange(..., 'navigate')`, `seekComplete`, `time` |
| `navigate` to the route already current (at 25 inside `chapter-2`) | Seeks to 20; ends actions that no longer cover 20; an active covering action is NOT restarted | `chapter-2` | none (no change) | seek events only |
| `navigate` twice quickly, or `navigate` then `seek` | Position token: last wins; the superseded one resolves with no effect | target of the last command | one push for a winning navigate, none for a winning seek | one `routeChange` |
| Unknown name or before init | Rejects (did-you-mean / "call init() first"), engine untouched | unchanged | none | none |
| Playback crosses 20 | `_onTimeHandler` dispatches the actions, `_updateRoute(20.0, 'playback')` | `chapter-2` | `replaceState(#/chapter-2)` | `time`, `routeChange(chapter-2, intro, 'playback')` |
| Loop wrap (60 to 0) | The source reports 0, a backward dispatch like a seek | `intro` | `replaceState(#/intro)` once per loop (no entries) | `routeChange(intro, chapter-2, 'playback')` |
| Natural end (no loop) | The source deactivates and resets to 0 with no time event; `_lastPosition` stays at the duration | last route (kept) | none | `timelineComplete` |
| `start()` after a natural end | Reconciles at 0 | `intro` | `replaceState` | `routeChange(..., 'playback')` |
| `seek(25)` / `timeline-seek-request` / progress-bar scrub | Seek reconcile, cause `seek` | `chapter-2` | `replaceState` (D3: a scrub is not navigation; open decision) | `seekStart`, `routeChange(..., 'seek')`, `seekComplete`, `time` |
| `switchTimeline('extra')` / `request-timeline-uri` / Eligian `navigate "extra"` / keyboard timeline-switch | Unchanged: switch, then always activate | `appendix` (undefined if `extra` has no route at its landing position) | `replaceState` (no write if undefined) | `timelineChange`, `routeChange(..., 'switch')` |
| `pause()` | Flushes the exact paused position through `_onTimeHandler` | the route at that position | `replaceState` only if crossed | `time`, maybe `routeChange(..., 'playback')`, `pause` |
| `stop()` | Deactivates, ends the actions, evaluates at 0 | `intro` (undefined if no route at 0) | `replaceState(#/intro)`; no write if undefined | `stop`, `routeChange(..., 'stop')` |
| Back | The browser restores the previous entry's URL and fires popstate (plus hashchange if the fragment differs). The adapter decodes it; a known name different from currentRoute becomes its own `navigate`, with the play state kept. Duplicate events for the same entry are ignored (name equals the pending own target or currentRoute) | the route in the URL | none (hash equal) | `routeChange(..., 'navigate')` |
| Forward | Same as Back | the route in the URL | none | same |
| Hand-edited hash, or a click on `<a href="#/appendix">` | The browser creates the entry and fires hashchange (popstate too in Chromium and Firefox). The adapter navigates as for Back | `appendix` | none (the browser already pushed) | `routeChange(..., 'navigate')` |
| Hand-edited unknown hash | One warn per name; no navigation | unchanged | `replaceState(#/<currentRoute>)` restores the URL | none |
| A popstate navigation that rejects (route past the video duration) | Engine untouched | unchanged | `replaceState(#/<currentRoute>)`, plus one warn | none |
| Second engine with `routeHistory` on the same window | Its adapter warns once and stays inert; the engine works normally | tracked as usual | none from it | engine events as usual |
| `destroy()` / `engine.destroy()` | The adapter is disconnected synchronously (popstate, hashchange and engine listeners removed, ownership released if owned). `navigate` after this resolves without effect | n/a | none; the URL is left as it is | `destroyed` (no `routeChange`) |
| RafPositionSource | Tick every 100 ms: the route flips on the tick that crosses it (up to 100 ms late in playback, exact for navigate). Seek works in any state | per tick | as above | as above |
| VideoPositionSource | A deep link seeks while inactive and resolves on `seeked`. The route position is checked against the media duration at run time (reject, not a silent no-op). Reconcile and route use the requested position, even if the media lands slightly elsewhere. A cross-timeline navigate while playing activates and can reject with NotAllowedError after `routeChange` (URL and route are right, playback paused). `timeupdate` is about 4 Hz, so playback flips are up to about 250 ms late | as above | as above | as above |
| ScrollPositionSource | navigate scrolls the configured element instantly, also while inactive; with no layout yet (scrollHeight == clientHeight) the engine position is pinned but nothing scrolls. Every user scroll across a route is `playback`, so it replaces and never pushes | as above | replace on scroll crossings | `routeChange(..., 'playback')` |
| KeyboardStepSource | navigate stores the position (keys bind on activate). Key steps, Home, End and markers are position updates, so `playback` replaces. Timeline-switch mode is `switch` and replaces | as above | replace | as above |

### Configuration example

Phase 1 configuration. The menu is plain anchors in `layoutTemplate`; with `routeHistory` on, a click changes the hash (the browser pushes the entry) and the adapter navigates.

```json
{
  "id": "deck",
  "engine": {"systemName": "EligiusEngine"},
  "containerSelector": "#presentation",
  "language": "en-US",
  "availableLanguages": [{"languageCode": "en-US", "label": "English"}],
  "layoutTemplate": "<nav class=\"chapters\"><a href=\"#/intro\">Intro</a> <a href=\"#/chapter-2\">Chapter 2</a> <a href=\"#/appendix\">Appendix</a></nav><div id=\"stage\"></div><div id=\"extra-stage\"></div>",
  "timelineProviderSettings": {
    "animation": {"positionSource": {"systemName": "RafPositionSource", "tickInterval": 100}}
  },
  "initActions": [],
  "actions": [],
  "eventActions": [],
  "timelines": [
    {
      "uri": "main", "type": "animation", "duration": 60, "loop": false, "selector": "#stage",
      "timelineActions": [
        {"id": "a1", "name": "Intro", "duration": {"start": 0, "end": 20},
         "startOperations": [{"id": "o1", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
                             {"id": "o2", "systemName": "addClass", "operationData": {"className": "intro"}}],
         "endOperations":   [{"id": "o3", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
                             {"id": "o4", "systemName": "removeClass", "operationData": {"className": "intro"}}]},
        {"id": "a2", "name": "ChapterTwo", "duration": {"start": 20, "end": 60},
         "startOperations": [{"id": "o5", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
                             {"id": "o6", "systemName": "addClass", "operationData": {"className": "chapter-2"}}],
         "endOperations":   [{"id": "o7", "systemName": "selectElement", "operationData": {"selector": "#stage"}},
                             {"id": "o8", "systemName": "removeClass", "operationData": {"className": "chapter-2"}}]}
      ]
    },
    {
      "uri": "extra", "type": "animation", "duration": 30, "loop": false, "selector": "#extra-stage",
      "timelineActions": []
    }
  ],
  "routes": [
    {"name": "intro", "timelineUri": "main", "position": 0},
    {"name": "chapter-2", "timelineUri": "main", "action": "ChapterTwo"},
    {"name": "appendix", "timelineUri": "extra", "position": 0}
  ]
}
```

Host code (phase 1):

```ts
import {EligiusResourceImporter, EngineFactory} from 'eligius';

const factory = new EngineFactory(new EligiusResourceImporter(), window, {
  routeHistory: true,
});
const {engine, destroy} = factory.createEngine(config);

// highlight the menu entry (phase 1 has no menu controller)
engine.on('routeChange', route => {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.chapters a')) {
    const current = a.getAttribute('href') === `#/${route?.name}`;
    a.toggleAttribute('aria-current', current);
  }
});

await engine.init();   // the deep link (#/chapter-2) is applied here, after the init actions
await engine.start();  // await init() first, or the first actions at 0 flash before the jump

document.querySelector('#next')?.addEventListener('click', () => {
  void engine.navigate('appendix'); // pushes #/appendix; Back returns to the previous route
});
```

Phase 2 addition (deferred, shown for completeness): a configured button through the `navigateToRoute` operation.

```json
{
  "actions": [
    {"id": "n1", "name": "GoToAppendix",
     "startOperations": [{"id": "n2", "systemName": "navigateToRoute", "operationData": {"routeName": "appendix"}}],
     "endOperations": []}
  ],
  "initActions": [
    {"id": "i1", "name": "WireNextButton",
     "startOperations": [
       {"id": "i2", "systemName": "selectElement", "operationData": {"selector": "#next"}},
       {"id": "i3", "systemName": "getControllerInstance", "operationData": {"systemName": "DOMEventListenerController"}},
       {"id": "i4", "systemName": "addControllerToElement", "operationData": {"eventName": "click", "actions": ["GoToAppendix"]}}
     ],
     "endOperations": []}
  ]
}
```

Here `navigateToRoute` is fire-and-forget (`services.navigateToRoute(name)`, never awaited, so it cannot deadlock the transport queue from an init action).

### Migration

## Breaking (4.5.0, a minor version bump, because Eligian is the only consumer; recorded under "Breaking" in CHANGELOG.md)

| Change | Who is affected | Migration |
|---|---|---|
| `timelineFlow` / `ITimelineFlow` removed from `IEngineConfiguration` and `IResolvedEngineConfiguration` | Eligian (`ast-transformer.ts:319` writes `timelineFlow: undefined`; three compiler specs repeat it); `engine-smoke.spec.ts:96`, `configuration-resolver.spec.ts:64,1217-1233` | Delete the property. The resolver throws `Invalid configuration at timelineFlow: timelineFlow was removed in 4.5.0; use routes` for a defined value and accepts `undefined`, so JSON produced from Eligian's current output still loads. The resolver spec that used `timelineFlow: 'json:data'` as a placeholder vehicle moves to an untyped extra key. |
| `RoutingController` removed (built-in controller name freed; a host controller may now use the name) | No shipped configuration uses it (it said "work in progress, do not use"); Eligian never emits it, only lists it in knowledge docs and generated metadata | Use `routeHistory: true` and `routes`. Eligian: regenerate `controllers.generated.ts` etc., delete `knowledge/curriculum/controllers/RoutingController.md`, and update LANGUAGE_SPEC.md (controller table). |
| `IEligiusEngine` gains `routes`, `currentRoute`, `navigate()`; `EngineEvents` gains `routeChange` | Custom engine classes; test doubles cast with `as unknown as IEligiusEngine` keep compiling | Implement the members (EligiusEngine does). |
| `IResolvedEngineConfiguration.routes?` (optional) | None (optional) | none |

## Unchanged in phase 1 (deliberately)
- **NavigationController and its navigation json.** It works as before: `request-timeline-uri` and `push-history-state` (which now has no listener and is harmless). Phase 3 rebuilds it on routes.
- **Legacy `request-video-url` family, `navigate-to-video-url`, `video-complete`, `request-video-cleanup`, `request-current-video-position`.** These are dead already and do not conflict. Removed in phase 3.
- **`RequestVideoUriInterceptor` / `before-request-timeline-uri`.** It no longer has a consumer after RoutingController is gone, but `engine-factory-lifecycle.spec.ts` counts its calls. Removed in phase 3, together with `navigation-data.ts`.
- **`request-timeline-uri`.** It keeps calling `switchTimeline` (cause `switch`, replace). Eligian's `navigate "<Timeline>" at <t>` keeps working, but does not create Back entries until phase 2 gives it a route verb.

## Eligian (same change window, about half a day)
1. Bump the exact eligius pin (package.json:37, packages/cli/package.json:63) to 4.5.0 and regenerate the metadata.
2. Drop `timelineFlow: undefined` (ast-transformer.ts:319 and emitter, optimizer and type-checker specs).
3. Optional: add a `route "chapter-2" at <Timeline>.<label> | <time>` program element. It must emit POSITION routes. Eligian names timed events `timeline-action-<start>-<end>` (timeline-transformer.ts:938), so its `as` labels are compile-time times, not Eligius action names. Action routes are for hand-written JSON unless Eligian starts emitting labels as action names. The validators follow the existing navigate validator: duplicate names, unknown timeline.
4. The preview host passes `routeHistory: true` to its `EngineFactory`.

### Testing strategy

General rules: specs are written first, Given-When-Then names, jsdom with vmThreads, `vi.stubGlobal` only for globals; `clearMocks` and `restoreMocks` are on.

**Route resolution (DOM-free).** `src/test/unit/configuration/route-resolution.spec.ts` calls `resolveRoutes` directly with resolved timelines built from `TimelineAction`s. A short case in `configuration-resolver.spec.ts` checks the wiring: order relative to the event-action registration, timelineFlow rejection, the placeholder vehicle moved. `src/test/unit/lint/node-environment.spec.ts` gets one case that resolves a configuration with routes while jquery and lottie-web are mocked to throw. `src/test/unit/lint/lint-configuration.spec.ts` checks that a bad route yields E001 with path `routes[1].timelineUri` (this proves the `TOP_LEVEL_KEYS` swap). `src/test/unit/lint/resolver-parity.spec.ts` gets two route cases. `src/test/unit/tools/schema-tools/generate-schemas.spec.ts` checks that `routes` is in the generated root properties.

**Engine tracking and navigate.** The `createManualPositionSource` helper moves out of `src/test/unit/eligius-engine-transport.spec.ts` into a new fixture `src/test/fixtures/position-source-factory.ts`. It is a pure move; the transport spec imports it. The new `src/test/unit/eligius-engine-routes.spec.ts` (tracking) and `src/test/unit/eligius-engine-navigate.spec.ts` (navigate) build `EligiusEngine` directly, like the transport spec: a resolved configuration with `routes`, manual sources (one per timeline, via `timelineProvidersByUri`), `createMockServices`, and an `engine.on('routeChange')` recorder that also records `seekStart`, `seekComplete`, `time` and `timelineChange` in one ordered log. Interleavings are made explicit with deferred promises in source `seek`/`activate`, as the transport spec does. A non-seekable source variant drops `seek`. An activation-rejecting variant makes `activate` reject with a `DOMException('NotAllowedError')`. The existing transport and engine specs must stay green unchanged; that is the regression proof that public `seek` and `switchTimeline` keep their semantics.

**Adapter, unit level.** `src/test/unit/adapters/route-history-adapter.spec.ts` uses:
- a fake engine: a `TypedEventEmitter<EngineEvents>` with `routes`, a mutable `currentRoute`, and `navigate: vi.fn()` resolving or rejecting, cast `as unknown as IEligiusEngine`;
- a fake window: `Object.assign(new EventTarget(), {location: {hash: ''}, history: {state: null, pushState: vi.fn(), replaceState: vi.fn()}})`. Its pushState and replaceState update `location.hash` the way the browser does, without firing events.

Using a fake window proves the adapter never touches the global `window`. A `vi.spyOn(window.history, 'pushState')` assertion confirms it was never called. Popstate and hashchange are simulated by setting `location.hash` and calling `fakeWindow.dispatchEvent(new PopStateEvent('popstate'))` / `new HashChangeEvent('hashchange')`, because jsdom fires neither for `pushState`. One describe block uses the real jsdom `window` (pushState and replaceState are implemented there): it checks that `history.length` stays unchanged across 50 playback crossings and grows by exactly one per navigate. Microtasks are flushed with `await Promise.resolve()` / `vi.waitFor`; no fake timers are needed.

**Factory wiring and integration.** `src/test/unit/engine-factory.spec.ts`:
- the option creates and connects the adapter, and its absence creates none;
- `engine.destroy()` without the returned `destroy()` removes the popstate listener synchronously (spy `addEventListener` and `removeEventListener` on the window passed to the factory);
- a failing `createEngine` releases the claim;
- two factories on one window give one warning.

`src/test/integration/route-history.spec.ts` uses a real `EngineFactory` + `EligiusResourceImporter`, with the RAF recipe from `frame-parameters.spec.ts` (fake timers, mocked `performance.now`, a `requestAnimationFrame` stub that runs the tick at once, `createManualFrameScheduler()` as `engineOptions.frameScheduler`). It sets `window.history.replaceState(null, '', '#/chapter-2')` before `createEngine`, then asserts position, active actions, hash and `history.length` through init, start, a playback crossing, navigate, a simulated Back and destroy.

`src/test/integration/route-navigation-sources.spec.ts` covers H4:
- VideoPositionSource with `src/test/fixtures/video-element-factory.ts`: fire `loadedmetadata` and `canplay`, then `seeked` after the seek; `play` rejecting NotAllowedError;
- ScrollPositionSource: `Object.defineProperty` on `scrollHeight`/`clientHeight` and a stubbed `scrollTo` record that navigate scrolls, and that zero layout pins the position without scrolling;
- KeyboardStepSource: dispatch keydown after `start()` and assert the first key press reconciles at the navigated position and a step across a route gives cause `playback`.

**Removal.** The RoutingController specs are deleted. `NavigationController.engine.spec.ts:133` is deleted. `NavigationController.spec.ts:520` and `add-controller-to-element.spec.ts:603` switch to two NavigationControllers sharing one loaded json, which keeps proving that `configurationKeys` erase only configured keys. The `memory-leak-detection.spec.ts` RoutingController test is deleted. `configuration-keys.spec.ts` and lint `conformance.spec.ts` stay green after `npm run metadata`.

**Manual browser checklist** (in the README section, because jsdom cannot show it). Chromium, Firefox and Safari:
- popstate and hashchange on Back, Forward, a typed hash and an anchor click;
- an iframe embed (parent Back steps through iframe entries);
- video autoplay blocked on a deep link;
- scroll deep link after images load, and scroll restoration on reload.

**Gates per increment:** `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test -- --run`. Additionally, `npm run metadata && npm run generate-schema` when types, controllers or operations change, and `npm run test:published` plus `npm run check:types` in the last increment.

### Phases

#### Phase 1: Deep links and Back/Forward

Goal: Typed routes, engine.navigate/currentRoute/routeChange, the opt-in RouteHistoryAdapter wired through EngineFactory, RoutingController and timelineFlow removed, documented and released as 4.5.0. Ships on its own.

Estimate: 4.5 days for one developer with an AI assistant (9 increments of about half a day), plus 0.5 day in Eligian

- **1.1 Route types, DOM-free resolution, timelineFlow removal**: Add IActionRouteConfiguration, IPositionRouteConfiguration, TRouteConfiguration and IResolvedRoute to src/configuration/types.ts. Replace timelineFlow with routes? in both configuration interfaces and delete ITimelineFlow. Create src/configuration/route-resolution.ts exporting resolveRoutes(routes, resolvedTimelines), importing only types, @util/find-closest-names.ts and @util/guards. Checks, in order, each throwing with its path: not an array (routes); element not a plain object (routes[i]); name not a non-empty string (routes[i].name); duplicate name (Duplicate route name 'x' at routes[a].name and routes[b].name, detected with a Map so __proto__ is safe); unknown timelineUri with did-you-mean (routes[i].timelineUri); both or neither of action/position (routes[i]); action not a string, no action of that name on that timeline (did-you-mean over that timeline's action names), or more than one (ambiguous) (routes[i].action); position not finite or < 0 (routes[i].position); position > timeline.duration for type 'animation' (routes[i].position; skipped for 'mediaplayer', where navigate checks at run time); two routes resolving to the same position on one timeline (routes[a] and routes[b] both resolve to <p> on timeline '<uri>'). Output: frozen {name, timelineUri, position} in declaration order. In ConfigurationResolver.process, call it after resolveTimelines and before the event-action registration loop; throw for a defined timelineFlow with a migration message and accept undefined. In src/lint/lint-configuration.ts, swap 'timelineFlow' for 'routes' in TOP_LEVEL_KEYS. Fix engine-smoke.spec.ts:96 and configuration-resolver.spec.ts:64, and move the json:data placeholder test at :1217-1233 to an untyped extra key. Run npm run generate-schema.
  - Files: src/configuration/types.ts, src/configuration/route-resolution.ts, src/configuration/configuration-resolver.ts, src/lint/lint-configuration.ts, src/test/unit/configuration/route-resolution.spec.ts, src/test/unit/configuration/configuration-resolver.spec.ts, src/test/integration/engine-smoke.spec.ts, src/test/unit/lint/lint-configuration.spec.ts, src/test/unit/lint/resolver-parity.spec.ts, src/test/unit/lint/node-environment.spec.ts, src/test/unit/tools/schema-tools/generate-schemas.spec.ts
  - Tests: route-resolution.spec.ts: given a position route on a known timeline, when routes are resolved, then the result is {name, timelineUri, position} in declaration order; route-resolution.spec.ts: given an action route, when resolved, then its position is that timeline action's duration.start; route-resolution.spec.ts: given routes that is not an array, when resolved, then it throws 'Invalid configuration at routes'; route-resolution.spec.ts: given a route without a name, when resolved, then it throws at routes[0].name; route-resolution.spec.ts: given two routes named 'a', when resolved, then it throws "Duplicate route name 'a' at routes[0].name and routes[2].name"; route-resolution.spec.ts: given a route on timeline 'mian', when resolved, then it throws at routes[0].timelineUri with "Did you mean 'main'"; route-resolution.spec.ts: given a route with both action and position (or neither), when resolved, then it throws at routes[0]; route-resolution.spec.ts: given an action route naming no action on its timeline, when resolved, then it throws at routes[0].action with a did-you-mean over that timeline's actions only; route-resolution.spec.ts: given an action route whose name matches two actions on its timeline, when resolved, then it throws at routes[0].action naming the ambiguity; route-resolution.spec.ts: given position -1 or NaN, when resolved, then it throws at routes[0].position; route-resolution.spec.ts: given position 61 on a 60 s animation timeline, when resolved, then it throws at routes[0].position; given the same on a mediaplayer timeline, then it resolves; route-resolution.spec.ts: given a position route at 20 and an action route whose action starts at 20 on the same timeline, when resolved, then it throws naming both paths; route-resolution.spec.ts: given a route named '__proto__', when resolved, then it resolves and no prototype is touched; configuration-resolver.spec.ts: given a defined timelineFlow, when processed, then it throws at timelineFlow with 'use routes'; given timelineFlow undefined, then it processes; configuration-resolver.spec.ts: given an invalid route and event actions, when processed, then it throws and no event action was registered; lint-configuration.spec.ts: given a route on an unknown timeline, when linted, then E001 is reported at path routes[1].timelineUri; node-environment.spec.ts: given jquery and lottie-web mocked to throw, when a configuration with routes is resolved, then it succeeds; generate-schemas.spec.ts: given the generated configuration schema, then it has a routes property and no timelineFlow property
  - Exit: Typecheck, lint and all tests green; npm run generate-schema regenerates a schema with routes; lint E001 paths for routes are correct; no jquery or lottie-web reachable from the resolver (node-environment spec).
- **1.2 Engine route table, currentRoute and routeChange without navigate**: Move createManualPositionSource from eligius-engine-transport.spec.ts into src/test/fixtures/position-source-factory.ts (pure move, transport spec imports it). Add TRouteChangeCause and EngineEvents.routeChange to src/types.ts, and IEligiusEngine.routes and currentRoute. In EligiusEngine: _createTimelineLookup builds _routesByName (Map) and _routeTables per uri (positions number[] sorted, routes[] parallel), resetting _currentRoute and _routeIndex. Add _updateRoute(position, cause): the table of _currentTimelineUri; fast path when positions[_routeIndex] <= position < positions[_routeIndex+1]; else upperBound-style binary search; emit routeChange(route, previous, cause) only when the route object changes; no allocation otherwise. Call it: in _onTimeHandler after _lastPosition is assigned in both branches ('playback'); in _seekSourceAndReconcile after _lastPosition = position ('seek' for now); in _switchTimeline after _lastPosition = target ('switch'); in stop() with position 0 ('stop'); at the end of _initializeTimelineProvider before emit('initialized') with the source position ('init'). The natural end changes nothing. Add a short TypeDoc for both members.
  - Files: src/types.ts, src/eligius-engine.ts, src/test/fixtures/position-source-factory.ts, src/test/unit/eligius-engine-transport.spec.ts, src/test/unit/eligius-engine-routes.spec.ts
  - Tests: eligius-engine-routes.spec.ts: given routes intro@0 and chapter-2@20 on the first timeline, when init completes, then currentRoute is intro and routeChange(intro, undefined, 'init') fired before 'initialized'; eligius-engine-routes.spec.ts: given a started engine at 19.9, when the source reports 20, then routeChange(chapter-2, intro, 'playback') fires once; eligius-engine-routes.spec.ts: given currentRoute chapter-2, when 1000 positions inside [20, 60) are reported, then no further routeChange fires; eligius-engine-routes.spec.ts: given a timeline whose first route is at 3, when the source reports 1, then currentRoute is undefined; eligius-engine-routes.spec.ts: given currentRoute intro, when seek(25) completes, then routeChange(chapter-2, intro, 'seek') fired after seekStart and before seekComplete; eligius-engine-routes.spec.ts: given a looping timeline at 59.9 in chapter-2, when the source wraps to 0, then routeChange(intro, chapter-2, 'playback') fires; eligius-engine-routes.spec.ts: given currentRoute chapter-2, when stop() is called, then routeChange(intro, chapter-2, 'stop') fires; eligius-engine-routes.spec.ts: given chapter-2 and a natural end, when the timeline completes, then currentRoute stays chapter-2 and no routeChange fires; eligius-engine-routes.spec.ts: given timeline extra with route appendix@0, when switchTimeline('extra') completes, then routeChange(appendix, chapter-2, 'switch') fires; given a timeline without routes, then routeChange(undefined, chapter-2, 'switch'); eligius-engine-routes.spec.ts: given a routeChange listener that throws, when playback crosses a route, then later time events still fire; eligius-engine-routes.spec.ts: given a configuration without routes, when playing, then routes is empty, currentRoute is undefined and no routeChange fires; eligius-engine-routes.spec.ts: given init() called twice, when the second init completes, then the route table is rebuilt and routeChange 'init' fires again
  - Exit: All existing engine, transport and frame specs green unchanged except the fixture import; route tracking spec green; no allocation on the tick path when no route changes (verified by code review: no array/object literal in _updateRoute's fast path).
- **1.3 engine.navigate on the current timeline**: Add navigate(name): Promise<void> to IEligiusEngine and EligiusEngine. At call time: if destroyed, resolve; if !_initCalled, reject ('EligiusEngine.navigate(name): the engine is not initialised, call init() first'); unknown name, reject with did-you-mean over _routesByName (as _unknownTimelineError does). Then bump _positionToken, capture _playToken, _cancelPendingStarts, _pendingSeeks++, _endedAt = undefined, and schedule one task. At run time, if the route's timeline is the current one: if the position > source.getDuration(), throw (route beyond duration); if !isSeekable(source) and position > 0, throw; else run _seekSourceAndReconcile(position, token, 'navigate'). Give that function a cause parameter, so _updateRoute fires with 'navigate' at reconcile time (before any later source tick can report 'playback'). Extract the post-step of seek() into _finishSeek(step, token) (waitUnlessSuperseded, seekComplete, 'seek' frame, time) and use it from both. finally: _pendingSeeks--, _releaseFrameHold. The cross-timeline branch throws 'not yet supported' in this increment (replaced in 1.4).
  - Files: src/types.ts, src/eligius-engine.ts, src/test/unit/eligius-engine-navigate.spec.ts
  - Tests: eligius-engine-navigate.spec.ts: given an initialised, not started engine, when navigate('chapter-2') resolves, then the source is at 20, the actions covering 20 were started, playState is still 'stopped' and routeChange(chapter-2, intro, 'navigate') fired; eligius-engine-navigate.spec.ts: given navigate on the current timeline, when it completes, then the event order is seekStart, routeChange, seekComplete, time; eligius-engine-navigate.spec.ts: given a playing engine whose source reports a position while the navigate seek settles, when navigate completes, then the only routeChange is the 'navigate' one; eligius-engine-navigate.spec.ts: given an engine before init, when navigate is called, then it rejects with 'call init() first'; eligius-engine-navigate.spec.ts: given route 'chapter-2', when navigate('chapter-3') is called, then it rejects with "Did you mean 'chapter-2'" and nothing is scheduled; eligius-engine-navigate.spec.ts: given the engine at 25 inside chapter-2, when navigate('chapter-2') completes, then the position is 20, the active ChapterTwo action was not restarted and no routeChange fired; eligius-engine-navigate.spec.ts: given two actions starting at 20, when navigate to an action route at 20 completes, then both were started in configuration order (H2); eligius-engine-navigate.spec.ts: given navigate('chapter-2') then navigate('intro') in the same tick, when both settle, then the position is 0 and exactly one routeChange 'navigate' fired; eligius-engine-navigate.spec.ts: given navigate('chapter-2') then seek(5) in the same tick, when both settle, then the position is 5 and no 'navigate' routeChange fired; eligius-engine-navigate.spec.ts: given a navigate called from an 'initialized' listener and a start() called after awaiting init(), when both settle, then the init actions finished before the seek and the seek happened before activation; eligius-engine-navigate.spec.ts: given a destroyed engine, when navigate is called, then it resolves and nothing is emitted; eligius-engine-navigate.spec.ts: given a non-seekable source and a route at 5, when navigate is called, then it rejects and the engine is unchanged
  - Exit: Same-timeline navigate green; seek() behaviour unchanged (all transport and engine specs green); typecheck and lint green.
- **1.4 engine.navigate across timelines, keeping the play state**: Give _switchTimeline a mode parameter {cause: 'switch' | 'navigate'}; public switchTimeline passes 'switch' and keeps its behaviour. For 'navigate': after _prepareProvider and before deactivating the previous source, check route.position <= source.getDuration() (throw otherwise; this covers video, whose duration is known only now) and seekability for position > 0 (throw), so the current timeline is untouched on failure. Record wasPlaying = previousSource.state === 'active'. Seek the new source also at position 0 when seekable. Call _updateRoute(target, 'navigate') after _lastPosition = target. Activate only when wasPlaying and playToken is unchanged. The navigate task's cross-timeline branch now calls this. Document in TypeDoc that a navigate from paused leaves playState 'stopped' on the new timeline.
  - Files: src/eligius-engine.ts, src/test/unit/eligius-engine-navigate.spec.ts
  - Tests: eligius-engine-navigate.spec.ts: given a stopped engine on main, when navigate('appendix') on extra resolves, then timelineChange fired, extra's source was seeked to 0, was not activated and routeChange(appendix, intro, 'navigate') fired after timelineChange; eligius-engine-navigate.spec.ts: given a playing engine on main, when navigate('appendix') resolves, then extra's source is active; eligius-engine-navigate.spec.ts: given a playing engine and pause() called right after navigate('appendix'), when it settles, then extra's source is not active; eligius-engine-navigate.spec.ts: given extra's source reporting position 3 before the switch, when navigate to a route at 0 on extra resolves, then its source was seeked to 0; eligius-engine-navigate.spec.ts: given extra's source duration 10 and a route at 12 on extra, when navigate is called, then it rejects and main is still current with its actions active; eligius-engine-navigate.spec.ts: given a playing engine and extra's source activate rejecting NotAllowedError, when navigate('appendix') settles, then it rejects, currentRoute is appendix and routeChange 'navigate' had fired; eligius-engine-navigate.spec.ts: given switchTimeline('extra') on a paused engine, when it resolves, then extra is activated as before (public switch unchanged)
  - Exit: Cross-timeline navigate green; every existing switchTimeline spec (transport, engine, keyboard timeline-switch, factory lifecycle) green unchanged.
- **1.5 RouteHistoryAdapter: URL codec and outgoing writes**: Create src/adapters/route-history-adapter.ts with class RouteHistoryAdapter implements IAdapter (constructor(engine, windowRef)). Export it from src/adapters/index.ts. Internal helpers: formatRouteHash(name) = '#/' + encodeURIComponent(name); parseRouteHash(hash): string | undefined | null (null = not route-shaped, i.e. no '#/' prefix or empty; undefined = route-shaped but malformed escape; string = decoded name). connect(): if engine.routes is empty, stay inert. Subscribe engine.on('routeChange') with these rules: cause 'init' writes nothing; route undefined writes nothing; if location.hash already equals formatRouteHash(route.name), write nothing; cause 'navigate' calls history.pushState(null, '', hash) unless the route is the adapter's own pending target (1.6, then replaceState); all other causes call history.replaceState(history.state, '', hash). Only windowRef is used, never the global window. disconnect() runs the removers and is idempotent. Window ownership and incoming events come in 1.6.
  - Files: src/adapters/route-history-adapter.ts, src/adapters/index.ts, src/test/unit/adapters/route-history-adapter.spec.ts
  - Tests: route-history-adapter.spec.ts: given a connected adapter, when the engine emits routeChange(chapter-2, intro, 'navigate'), then windowRef.history.pushState is called with '#/chapter-2'; route-history-adapter.spec.ts: given causes playback, seek, switch and stop, when routeChange fires, then replaceState is called with the existing history.state and no pushState; route-history-adapter.spec.ts: given cause 'init' or route undefined, when routeChange fires, then nothing is written; route-history-adapter.spec.ts: given location.hash '#/chapter-2', when routeChange(chapter-2, ..., 'navigate') fires, then nothing is written; route-history-adapter.spec.ts: given a route named 'kapitel 2/ü', when it is written, then the hash is '#/kapitel%202%2F%C3%BC'; route-history-adapter.spec.ts: given a fake window, when routes change, then the global window.history.pushState and replaceState are never called; route-history-adapter.spec.ts: given the real jsdom window, when 50 playback routeChanges fire, then history.length is unchanged, and when 1 navigate routeChange fires, then it grows by 1; route-history-adapter.spec.ts: given an engine without routes, when connected, then no engine listener is added; route-history-adapter.spec.ts: given a disconnected adapter, when routeChange fires, then nothing is written; when disconnect is called twice, then it does not throw
  - Exit: Adapter outgoing behaviour green against a fake window and the real jsdom window; exported from eligius and eligius/runtime (typecheck); lint green.
- **1.6 RouteHistoryAdapter: deep link, popstate/hashchange, unknown hashes, window ownership**: connect(): claim windowRef in a module-level WeakMap<Window, RouteHistoryAdapter>; when another adapter owns it, console.warn once ('[RouteHistoryAdapter] another engine already owns the URL of this window; this engine will not sync it') and stay inert. Read and keep the initial hash. Subscribe engine 'initialized', applying only the first time: a route-shaped known name calls _navigateOwn(name); unknown or malformed gives one warn (did-you-mean plus known names), then _navigateOwn(engine.routes[0].name); an empty hash or '#/' calls replaceState(formatRouteHash(currentRoute)) if currentRoute is defined; a foreign hash does nothing. _navigateOwn(name) sets _ownTarget = name, calls void engine.navigate(name).then/catch, and after settling, if this is still the latest own navigation, clears _ownTarget and replaceStates the hash of currentRoute when it differs (also after a rejection, with one warn). A routeChange with cause 'navigate' whose route name equals _ownTarget is written with replace, not push. Add windowRef listeners for 'popstate' and 'hashchange' with one handler: parse the hash; null means ignore; a name equal to _ownTarget or to currentRoute?.name means ignore (dedupe of the double event); a known name calls _navigateOwn; unknown or malformed gives one warn per name and replaceState back to currentRoute. disconnect(): remove the listeners and engine subscriptions, and delete the WeakMap entry only if it maps to this adapter.
  - Files: src/adapters/route-history-adapter.ts, src/test/unit/adapters/route-history-adapter.spec.ts
  - Tests: route-history-adapter.spec.ts: given location.hash '#/chapter-2' at connect, when the engine emits 'initialized', then navigate('chapter-2') is called once and not before 'initialized'; route-history-adapter.spec.ts: given the deep-link navigate emitting routeChange(chapter-2, intro, 'navigate'), when it settles, then neither pushState nor replaceState wrote a different hash; route-history-adapter.spec.ts: given '#/chapter-9', when 'initialized' fires, then console.warn names 'chapter-9' with a did-you-mean, navigate(routes[0].name) is called, and the hash is replaced with '#/intro' without a pushState; route-history-adapter.spec.ts: given '#/%E0%A4%A', when 'initialized' fires, then it is treated as unknown and nothing throws; route-history-adapter.spec.ts: given an empty hash and currentRoute intro, when 'initialized' fires, then replaceState writes '#/intro'; route-history-adapter.spec.ts: given '#section', when 'initialized' fires, then nothing is navigated or written; route-history-adapter.spec.ts: given currentRoute chapter-2 and the hash set to '#/intro', when popstate then hashchange are dispatched, then navigate('intro') is called exactly once and nothing is pushed; route-history-adapter.spec.ts: given the hash set to '#/nope', when hashchange is dispatched, then one warn is logged and replaceState restores '#/<currentRoute>'; route-history-adapter.spec.ts: given a popstate to '#/appendix' and navigate rejecting, when it settles, then one warn is logged and the hash is restored to currentRoute; route-history-adapter.spec.ts: given an own navigation pending to 'intro' and a host navigate('chapter-2') winning, when routeChange(chapter-2, ..., 'navigate') fires, then pushState is called; route-history-adapter.spec.ts: given two adapters on one window, when both connect, then the second warns once and ignores popstate; when the second disconnects, then the first still owns the window; when the first disconnects, then a third can claim it; route-history-adapter.spec.ts: given a disconnected adapter, when popstate is dispatched, then navigate is not called and the URL is unchanged
  - Exit: All adapter rules green; no listener remains on the fake window after disconnect (listener tracker); lint green (void for un-awaited navigate).
- **1.7 EngineFactory wiring and RAF integration**: Add IEngineFactoryOptions.routeHistory?: boolean with TypeDoc and an @example. In EngineFactory.createEngine, when it is true, create new RouteHistoryAdapter(engineInstance, this._windowRef) and include it in adapters (so the catch path and releaseEngine disconnect it). Disconnect it synchronously next to engineInputAdapter.disconnect() in the 'destroyed' listener and in destroyEngine. Write the RAF integration spec with the frame-parameters recipe: URL set before createEngine, real EligiusResourceImporter, two timelines, three routes.
  - Files: src/types.ts, src/engine-factory.ts, src/test/unit/engine-factory.spec.ts, src/test/integration/route-history.spec.ts
  - Tests: engine-factory.spec.ts: given routeHistory true, when an engine is created, then a popstate listener is added to the factory's window (not the global one when they differ); engine-factory.spec.ts: given no routeHistory option, when an engine is created, then no popstate or hashchange listener is added; engine-factory.spec.ts: given routeHistory true, when engine.destroy() is called without the returned destroy(), then the popstate listener is removed before 'destroyed' listeners registered later run; engine-factory.spec.ts: given routeHistory true and a configuration the resolver rejects, when createEngine throws, then no listener and no window claim remain; engine-factory.spec.ts: given two factories with routeHistory on one window, when each creates an engine, then one console.warn is logged; route-history.spec.ts: given '#/chapter-2' before createEngine, when await init() resolves, then engine.position is 20, ChapterTwo is active, the hash is '#/chapter-2' and history.length is unchanged; route-history.spec.ts: given a started engine in intro, when playback crosses 20, then the hash becomes '#/chapter-2' by replaceState and history.length is unchanged; route-history.spec.ts: given the engine in chapter-2, when navigate('appendix') resolves, then the hash is '#/appendix' and history.length grew by 1; route-history.spec.ts: given the hash replaced with '#/chapter-2' and a popstate dispatched, when it settles, then engine.currentTimelineUri is 'main', position 20, playState kept; route-history.spec.ts: given a destroyed engine, when popstate is dispatched, then nothing navigates and the hash is unchanged
  - Exit: Factory wiring and integration spec green; engine-factory-lifecycle and engine-input-bindings integration specs green unchanged.
- **1.8 Position-source matrix (H4)**: Integration checks that navigate and deep links behave for the other built-in sources, and code fixes only if a test exposes a defect. Video: navigate while inactive sets currentTime and waits for 'seeked'; a route past the media duration rejects; play rejecting NotAllowedError after a cross-timeline navigate while playing. Scroll: navigate calls element.scrollTo with the mapped top; with zero layout the engine position is pinned and nothing scrolls. Keyboard: navigate stores the position, and after start() the first key press reconciles at it; a key step across a route gives 'playback'. Add an authoring note to the README draft for each finding.
  - Files: src/test/integration/route-navigation-sources.spec.ts
  - Tests: route-navigation-sources.spec.ts: given a video timeline after canplay, when navigate to a route at 12 is called while inactive, then video.currentTime is 12 after 'seeked' and the route's actions are active; route-navigation-sources.spec.ts: given a video of 30 s and a route at 40, when navigate is called, then it rejects and nothing changed; route-navigation-sources.spec.ts: given a playing animation timeline and a video timeline whose play() rejects NotAllowedError, when navigate to the video route settles, then it rejects and currentRoute is the video route; route-navigation-sources.spec.ts: given a scroll timeline with scrollHeight 2000 and clientHeight 1000 over 100 s, when navigate to a route at 50 resolves, then scrollTo was called with top 500; route-navigation-sources.spec.ts: given a scroll element without layout, when navigate to a route at 50 resolves, then engine.position is 50 and scrollTo moved nothing; route-navigation-sources.spec.ts: given a keyboard timeline with step 1 navigated to a route at 5 and started, when the right arrow is pressed, then the position is 6 and actions are dispatched from 5; route-navigation-sources.spec.ts: given a keyboard timeline in route a at 4 with route b at 5, when the right arrow is pressed, then routeChange(b, a, 'playback') fires
  - Exit: Matrix green; any source-specific limitation is written down for the README section of 1.9.
- **1.9 Remove RoutingController; docs, changelog, release**: Delete src/controllers/routing-controller.ts and its exports in src/controllers/index.ts. Update the comment in src/controllers/helper/navigation-data.ts and the JSDoc example in src/operation/add-controller-to-element.ts that names it. Delete src/test/unit/controllers/RoutingController.spec.ts and the RoutingController test at NavigationController.engine.spec.ts:133 (with its import and the routing variable). Switch NavigationController.spec.ts:520 and add-controller-to-element.spec.ts:603 to two NavigationControllers sharing one loaded json. Remove the RoutingController case and import from memory-leak-detection.spec.ts. Run npm run metadata, then npx typedoc --options typedoc-metadata.json and npm run generate-readmes, so src/controllers/README.md and src/operation/README.md are regenerated. Docs: a README section 'Routes and deep links' with the semantics table, the authoring rule (state must live in actions that cover the route position or are open-ended, because a jump never replays actions that ended before it), 'await init() before start()', source caveats, and the manual browser checklist. CHANGELOG 4.5.0 with Added and Breaking. CLAUDE.md: the controller list, routes in the Configuration section, the adapter in Adapters, engine API. Bump the version to 4.5.0. Run npm run test:published and npm run check:types.
  - Files: src/controllers/routing-controller.ts, src/controllers/index.ts, src/controllers/helper/navigation-data.ts, src/operation/add-controller-to-element.ts, src/controllers/README.md, src/operation/README.md, src/test/unit/controllers/RoutingController.spec.ts, src/test/unit/controllers/NavigationController.engine.spec.ts, src/test/unit/controllers/NavigationController.spec.ts, src/test/unit/operation/add-controller-to-element.spec.ts, src/test/unit/performance/memory-leak-detection.spec.ts, README.md, CHANGELOG.md, CLAUDE.md, package.json
  - Tests: add-controller-to-element.spec.ts: given loadJson -> NavigationController -> NavigationController, when the action runs, then both controllers receive the loaded json (replaces the RoutingController pair); NavigationController.spec.ts: given a NavigationController initialised with a json whose root a has children [b], when a second NavigationController is initialised with the same json object and attached, then attach does not throw and renders an anchor for b; configuration-keys.spec.ts (existing): given the regenerated controller metadata, then every built-in controller list matches (RoutingController absent); conformance.spec.ts (existing): given the lint built-in names, then they equal the runtime importer's names; operations-readme.spec.ts (existing): given the regenerated src/operation/README.md, then every exported operation is listed
  - Exit: No reference to RoutingController or timelineFlow in src (except CHANGELOG history); all gates green including test:published and check:types; README documents routes, routeHistory and the browser checklist; CHANGELOG 4.5.0 lists the breaking items.

#### Phase 2: Configuration-driven navigation (deferred, on request)

Goal: Let a configuration navigate without host code or anchors: per-engine services.navigateToRoute, a fire-and-forget navigateToRoute operation, a route-change eventbus event, lint E330 and fluent addRoute. Also gives Eligian a route verb that pushes history.

Estimate: 2 days for one developer with an AI assistant

- **2.1 services.navigateToRoute and getRoutes**: Add navigateToRoute(name): void (fire-and-forget: void engine.navigate(name); a rejection is logged and reported through the engine error path as engine-command-error) and getRoutes(): readonly IResolvedRoute[] to IEngineServices, EngineServices, TServicesEngine (Pick adds navigate and routes), createUnavailableServices and createMockServices (recording fakes). This is a Breaking line in the CHANGELOG for hand-written services objects. No value imports are added to engine-services.ts, which is in the lint graph.
  - Files: src/engine-services.ts, src/test/fixtures/engine-services-factory.ts, src/test/unit/engine-services.spec.ts
  - Tests: engine-services.spec.ts: given services with an engine, when navigateToRoute('b') is called, then engine.navigate('b') was started and the call returned synchronously; engine-services.spec.ts: given navigate rejecting, when navigateToRoute is called, then the rejection is logged and not thrown; engine-services.spec.ts: given disposed services, when navigateToRoute is called, then it throws like the other lookups
  - Exit: Gates green; lint node-environment spec green.
- **2.2 navigateToRoute operation**: src/operation/navigate-to-route.ts with INavigateToRouteOperationData {routeName (@type=ParameterType:string @required @erased)}, @category Control. It validates the name against this.services.getRoutes() and throws a message that names the operation and gives a did-you-mean. Then it calls this.services.navigateToRoute(routeName) and returns the data without awaiting. Export from src/operation/index.ts, then run npm run metadata, generate-schema and the README regeneration.
  - Files: src/operation/navigate-to-route.ts, src/operation/index.ts, src/operation/README.md, src/test/unit/operation/navigate-to-route.spec.ts
  - Tests: navigate-to-route.spec.ts: given routes [a, b], when navigateToRoute runs with routeName 'b', then services.navigateToRoute was called with 'b' and routeName is erased; navigate-to-route.spec.ts: given routeName 'c', when it runs, then it throws naming navigateToRoute and suggesting a route; navigate-to-route.spec.ts: given a navigation that never settles, when the operation runs inside an init action, then the operation returns without waiting
  - Exit: Gates green; operations README conformance green.
- **2.3 route-change eventbus event**: Add src/eventbus/events/route-change.ts (args [routeName: string | undefined, previousRouteName: string | undefined, cause: string]), export it from events/index.ts, forward the engine's routeChange in EngineEventbusAdapter, and run npm run events-metadata.
  - Files: src/eventbus/events/route-change.ts, src/eventbus/events/index.ts, src/adapters/engine-eventbus-adapter.ts, src/test/unit/adapters/engine-eventbus-adapter.spec.ts
  - Tests: engine-eventbus-adapter.spec.ts: given a connected adapter, when the engine emits routeChange(b, a, 'playback'), then 'route-change' is broadcast with ['b', 'a', 'playback']
  - Exit: Gates green; events metadata regenerated.
- **2.4 Lint E330 and fluent addRoute**: Add routeNames to ILintContext through collectRouteNames, and add the lintNavigateToRoute rule (E330, modelled on E310), with a seeded-corpus case. Add ConfigurationFactory.addActionRoute(name, timelineUri, action), addPositionRoute(name, timelineUri, position) and removeRoute(name), with lazy _initializeCollection and a unique-name check.
  - Files: src/lint/lint-configuration.ts, src/lint/rules.ts, src/test/unit/lint/lint-configuration.spec.ts, src/test/unit/lint/seeded-corpus.spec.ts, src/configuration/api/configuration-factory.ts, src/test/unit/configuration/api/configuration-factory.spec.ts
  - Tests: lint-configuration.spec.ts: given navigateToRoute with routeName 'chapter-3' and routes [chapter-2], when linted, then E330 is reported at the routeName path with "Did you mean 'chapter-2'"; configuration-factory.spec.ts: given addPositionRoute('a', 'main', 5) twice, when the second call runs, then it throws 'Route name a already exists'
  - Exit: Gates green; seeded corpus covers E330.

#### Phase 3: Menu from routes and legacy removal (deferred, on request)

Goal: Rebuild NavigationController on routes (labels, a menu flag, and highlighting from routeChange), and remove the navigation json, the legacy video-url events, the three NavigationController coordination events and RequestVideoUriInterceptor.

Estimate: 2.5 days for one developer with an AI assistant

- **3.1 Menu fields on routes**: Additive optional fields label?, translationKey? and menu? (default true) on the route configuration and on IResolvedRoute; validated by the resolver (strings, boolean) with paths. Regenerate the schema.
  - Files: src/configuration/types.ts, src/configuration/route-resolution.ts, src/test/unit/configuration/route-resolution.spec.ts
  - Tests: route-resolution.spec.ts: given a route with menu 'yes', when resolved, then it throws at routes[0].menu
  - Exit: Gates green.
- **3.2 NavigationController from routes**: NavigationController drops its json input. It renders a flat ul of the routes with menu !== false (anchors with href #/name, Space activation, preventDefault and services.navigateToRoute, aria-current from the route-change event), and keeps its tracked LabelControllers for translationKey. autoNext is dropped (open decision). The specs are rewritten, and the controller metadata and README regenerated.
  - Files: src/controllers/navigation-controller.ts, src/test/unit/controllers/NavigationController.spec.ts, src/test/unit/controllers/NavigationController.engine.spec.ts, src/controllers/README.md
  - Tests: NavigationController.spec.ts: given routes [a, b (menu false), c], when attached, then anchors for a and c are rendered; NavigationController.spec.ts: given an attached menu, when route-change ['c', 'a', 'playback'] is broadcast, then only c's anchor has aria-current='page'; NavigationController.spec.ts: given the anchor of c, when clicked, then services.navigateToRoute('c') is called and the default is prevented
  - Exit: Gates green; memory-leak spec covers the new controller.
- **3.3 Legacy removal**: Delete the request-video-url, before-request-video-url, navigate-to-video-url, video-complete, request-video-cleanup, request-current-video-position, push-history-state, request-current-navigation and highlight-navigation event files, together with navigation-data.ts, RequestVideoUriInterceptor and its factory registration. Update the affected specs (engine-factory-lifecycle counts, event-arg-metadata example, interceptor spec) and regenerate the events metadata. CHANGELOG Breaking.
  - Files: src/eventbus/events/index.ts, src/eventbus/request-video-uri-interceptor.ts, src/eventbus/index.ts, src/engine-factory.ts, src/controllers/helper/navigation-data.ts, src/test/integration/engine-factory-lifecycle.spec.ts, src/test/unit/tools/code-generator/event-arg-metadata.spec.ts, src/test/unit/eventbus/request-video-uri-interceptor.spec.ts, CHANGELOG.md
  - Tests: engine-factory-lifecycle.spec.ts: given a created engine, when request-timeline-uri is broadcast, then switchTimeline is called and no before-request-timeline-uri is broadcast
  - Exit: Gates green; no deprecated video-url event left in src.

### Risks

- H1 holds only partly: a deep link or navigate is a seek, so actions that lie wholly before the target are never started. A presentation whose look depends on finished actions (an addClass without end operations, setGlobal, broadcasts to event actions, animateParameter end values) renders differently after a deep link than after playing there. Phase 1 documents the authoring rule (state lives in covering or open-ended actions) instead of adding replay. If Eligian presentations commonly break it, a replay mode is the next feature, and it is out of scope here.
- Browser behaviour for fragment navigation differs. Back, Forward, typed hashes and anchor clicks fire popstate, hashchange or both, depending on the browser. The adapter listens to both and dedupes by name, but jsdom cannot prove this, so the manual checklist in 1.9 is the only guard.
- Changes to _switchTimeline and _seekSourceAndReconcile (a mode and a cause parameter, plus the extraction of _finishSeek) touch the most delicate engine code. The mitigation is that the public paths pass the old behaviour and every existing transport and engine spec must stay green unchanged.
- Eligian's `navigate "<Timeline>"` buttons go through request-timeline-uri, which is cause 'switch' and only replaces. Until phase 2 gives Eligian a route verb, Back does not return from those buttons. Anchors and host code work.
- Video: the engine reconciles at the requested position, while the media may land slightly elsewhere (keyframe snap, no Range support), and the first activation then reconciles again and can end the navigated action. Deep links into video need seekable media. A cross-timeline navigate while playing can hit NotAllowedError.
- Scroll: a deep link applied before layout (images, fonts) pins the engine position without scrolling, and browser scroll restoration on reload can override it at activation.
- Hosts that call start() without awaiting init() get the start queued before the deep-link navigate, so the actions at 0 show briefly before the jump. This is documented, not prevented.
- Rejecting two routes at the same position (needed for an unambiguous currentRoute and URL) or an ambiguous action name may surprise authors. Both are clear path-cited errors, so the risk is low.
- The adapter overwrites a foreign hash (#section) at the first route change, and in an iframe, pushState entries join the top-level session history (the parent's Back steps through the iframe's navigations). Both follow from D2 and D3 but should be stated in the README.
- Removing RoutingController frees a built-in controller name and removes an export; it breaks nothing shipped (Eligian never emits it), but Eligian's generated metadata and knowledge docs must be regenerated in the same release window or its completion lists a non-existent controller.

### Open decisions

- Option name and shape: `routeHistory?: boolean` on IEngineFactoryOptions (recommended for phase 1; an object form `{title?, prefix?}` can replace the boolean later), or `syncUrl`, or `routing: {history: true}`.
- D3 classification of seeks and switches: recommended rule is 'push only for cause navigate', so progress-bar scrubs, timeline-seek-request, request-timeline-uri, keyboard timeline-switch and scroll crossings only replace. Confirm, because Eligian's current navigate buttons therefore create no Back entry until phase 2.
- Ties: reject two routes resolving to the same position on one timeline (recommended), or let the first declared win currentRoute with a resolver warning.
- Action routes whose name matches several timeline actions on that timeline: reject (recommended) or take the first by start.
- Route name charset: any non-empty string, percent-encoded in the URL (recommended), or restrict names to URL-unreserved characters so URLs stay readable and no decoding is needed.
- A leftover `timelineFlow` with a value: reject with a migration message (recommended, accepts `undefined`), or ignore silently.
- After stop(): currentRoute is the route at position 0 (recommended, consistent with what start() will show), or keep the last route as the natural end does.
- A navigate across timelines from a paused engine leaves the new timeline inactive, so playState reads 'stopped' rather than 'paused'. Accept (recommended), or add a suspended-activation path to sources.
- Initial empty hash: replaceState the first route's hash so reload lands there and Back leaves the page (recommended), or leave the URL untouched until the first route change.
- Whether phases 2 and 3 are wanted at all, and in which order. Phase 2 matters if Eligian wants a `navigate route "x"` verb that pushes history; phase 3 only cleans up and improves the menu.
- Whether to drop RequestVideoUriInterceptor and before-request-timeline-uri already in phase 1 (no consumer left once RoutingController is gone), or keep them until phase 3 as planned.

## Plan B: Routes for Eligius: named places, deep links and Back/Forward as one system (Plan B, complete)

**Angle:** B: COMPLETE. S1 to S4 as one coherent system: typed routes with schema, path-cited resolver validation, linter rule and fluent API; engine.navigate, currentRoute and routeChange forwarded to the eventbus; a navigateToRoute operation; an opt-in hash URL adapter; NavigationController rebuilt on routes; RoutingController, the navigation json, the legacy video-url events, RequestVideoUriInterceptor and timelineFlow removed; docs and an Eligian hand-off. Phase 1 alone ships deep links and Back/Forward.

A presentation declares a top-level `routes` list: each route names a place as the start of a named timeline action or as a fixed position on a timeline. The resolver turns every route into a plain `{name, timelineUri, position}` and rejects bad routes with a JSON path. The engine builds a sorted route table per timeline at init. `currentRoute` follows playback with an O(1) same-segment check, or a binary search when that check fails, and no allocation per tick. The engine fires `routeChange` (route, previous, cause) only when the route changes. `engine.navigate(name)` is ONE task in the transport queue. It decides at run time between a seek on the current timeline and a timeline switch that keeps the play state, so a deep link never autoplays. With `urlSync: true` on the EngineFactory, a small adapter over the factory's own window does the URL work. It reads `#/<name>` after the init actions, pushes only for cause `navigate`, replaces for every playback-like cause, and navigates with cause `history` on popstate/hashchange, so it never writes the URL in that case. Only one engine per window may own the URL. Phases 2 and 3 build the rest on that core: configuration buttons (`navigateToRoute`), the linter, the fluent API and a menu read from `routes`. The same work removes the half-finished RoutingController, the dead video-url event family and the `timelineFlow` placeholder, so there is one navigation model instead of three. Everything ships in 4.5.0 with a Breaking section.

### Goals

- Deep links: opening `#/<route>` lands on that route after the init actions and before any host start(), on any timeline, without autoplay (phase 1).
- Browser Back/Forward move between routes the user navigated to; playback, seeks, switches and stop only replace the current entry (D3), so a long presentation adds no history entries (phase 1).
- A typed, schema-validated top-level `routes` array (action or position target, D4) resolved to absolute positions with path-cited errors in the DOM-free resolver; `timelineFlow` removed (phase 1).
- Engine API: `navigate(name, options?)`, `currentRoute`, `routes`, and the `routeChange` event with an explicit cause. All of it is in the transport queue and correct under supersession (latest call wins) (phase 1).
- Per-tick route tracking costs one comparison in the common case and never allocates (H3), verified by a benchmark and a no-emission test (phase 1).
- Configuration reach: a `timeline-route-change` eventbus event, per-engine route services, a fire-and-forget `navigateToRoute` operation with a `routeName` parameter type, a lint rule E330 for unknown route names, and fluent `addRoute`/`removeRoute` (phase 2).
- NavigationController renders its menu from `routes` (label or translationKey, `menu` flag), highlights from `currentRoute`, and navigates through services; RoutingController, navigation json, the legacy video-url and navigation coordination events, RequestVideoUriInterceptor and before-request-timeline-uri are removed (phase 3).
- README, CLAUDE.md, CHANGELOG (4.5.0, Breaking), regenerated READMEs, a manual real-browser checklist, and an Eligian hand-off covering grammar, emitter and metadata changes (phase 4).

### Non-goals

- Branching presentations: user choices, variables or globals that must survive a deep link. A later extension would need a serialisable state snapshot in the URL or in history.state, and a replay or restore step. It is not designed for here.
- An exact-resume offset in the URL (D1 defers it). The parser reads only the first segment after `#/`, so `#/chapter-2/12.5` can be added later without breaking URLs.
- Path URLs (D2 picks hash URLs).
- A replay-from-0 navigation mode that rebuilds state set by actions that finished before the target (H1 gap). The rule is documented instead: on-screen state comes from covering or open-ended actions.
- document.title updates, scroll restoration management, and nested or hierarchical menus (the menu is flat in route order).
- Deriving KeyboardStepSource chapter markers from routes (noted as a possible follow-up).
- URL ownership by more than one engine per window, or sync across iframes. The second engine warns and stays inert.
- Changing `switchTimeline` or `request-timeline-uri` semantics (switching still always activates; same-timeline switch stays a no-op).

### API design

## Configuration types (`src/configuration/types.ts`, DOM-free; reach `eligius`, `eligius/runtime`, and type-only `eligius/lint`, `eligius/configuration-api`)

```ts
/** Shared fields of a route. */
export interface IRouteConfigurationBase {
  /**
   * The route name, the part after `#/` in the URL. URL-safe:
   * a letter or digit, then letters, digits, `.`, `_`, `~` or `-`.
   * Unique across all routes.
   */
  name: string;
  /** The `uri` of the timeline the route is on. */
  timelineUri: string;
  /** Menu text (phase 3). Ignored when translationKey is set. */
  label?: string;
  /** Menu text through the locale manager, dot notation (phase 3). */
  translationKey?: string;
  /** Whether NavigationController lists the route. Default true (phase 3). */
  menu?: boolean;
}
/** A route at the start of a named timeline action (recommended, D4). */
export interface IActionRouteConfiguration extends IRouteConfigurationBase {
  /** Name of exactly one timeline action on that timeline. */
  action: string;
  position?: never;
}
/** A route at a fixed position in seconds (fallback, D4). */
export interface IPositionRouteConfiguration extends IRouteConfigurationBase {
  /** @minimum 0 */
  position: number;
  action?: never;
}
export type TRouteConfiguration =
  | IActionRouteConfiguration
  | IPositionRouteConfiguration;

/** A route after resolution: every route is an absolute position. */
export interface IResolvedRoute {
  readonly name: string;
  readonly timelineUri: string;
  /** Seconds; for action routes the action's duration.start. */
  readonly position: number;
  readonly label?: string;
  readonly translationKey?: string;
  readonly menu: boolean;
}

IEngineConfiguration.routes?: TRouteConfiguration[];        // replaces timelineFlow
IResolvedEngineConfiguration.routes: IResolvedRoute[];      // required, [] when absent
// REMOVED: IEngineConfiguration.timelineFlow, IResolvedEngineConfiguration.timelineFlow, ITimelineFlow
```

New module `src/configuration/route-resolution.ts` (internal, DOM-free, imports only types, `@util/find-closest-names.ts` and guards):
```ts
export function resolveRoutes(
  routes: unknown,
  timelines: readonly IResolvedTimelineConfiguration[]
): IResolvedRoute[]; // throws `Invalid configuration at routes[i].<field>: ...`
```
Called from `ConfigurationResolver.process` after `resolveTimelines` and before event-action registration.

## Engine (`src/types.ts`, `src/eligius-engine.ts`; exported from `eligius` and `eligius/runtime` via `./types.ts`)

```ts
/** Why currentRoute changed. */
export type TRouteChangeCause =
  | 'init'      // set after the init actions, before 'initialized'
  | 'navigate'  // navigate() by a user or a host (URL adapter pushes)
  | 'history'   // navigate() that follows the URL (deep link, Back, Forward)
  | 'playback'  // a position update: playback, loop wrap, scroll, key step, pause flush,
                // or navigate(..., {cause: 'playback'}) for automatic continuation
  | 'seek'      // seek(): progress bar, timeline-seek-request, host
  | 'switch'    // switchTimeline(): host, request-timeline-uri, keyboard timeline-switch
  | 'stop';     // stop(): position back to 0

export interface INavigateOptions {
  /** Default 'navigate'. */
  cause?: 'navigate' | 'history' | 'playback';
}

EngineEvents.routeChange: [
  route: IResolvedRoute | undefined,
  previous: IResolvedRoute | undefined,
  cause: TRouteChangeCause,
];

interface IEligiusEngine {
  /** All resolved routes in configuration order. */
  readonly routes: readonly IResolvedRoute[];
  /** The last route at or before the reconciled position on the current
   *  timeline; undefined before its first route or without routes. */
  readonly currentRoute: IResolvedRoute | undefined;
  /**
   * Goes to a route. One task in the transport queue. At run time it seeks
   * when the route is on the current timeline and otherwise switches
   * timelines, keeping the play state (it activates the new source only if
   * the old one was active). Supersedes earlier seeks and navigations.
   * @throws (rejects) when not initialised, for an unknown name (did-you-mean),
   * a position beyond the source duration, a non-seekable source with a
   * position > 0, or when activation fails (blocked autoplay; the route has
   * already been reached and announced)
   */
  navigate(name: string, options?: INavigateOptions): Promise<void>;
}
```
Internal: `_routeTables: Map<uri, IResolvedRoute[]>` (sorted by position, unique positions per timeline) and `_routesByName: Map<string, IResolvedRoute>`, both built in `_createTimelineLookup`. `_currentRouteIndex`, `_currentRoute` and `_updateRoute(position, cause)` (fast path, then binary search; emits only on change). `_switchTimeline` gains an internal options parameter `{resume: 'always' | 'ifActive', exact: boolean}`. Public `switchTimeline` passes `{resume: 'always', exact: false}`, so its behaviour is unchanged.

## Factory and adapter (`src/types.ts`, `src/engine-factory.ts`, `src/adapters/`)

```ts
IEngineFactoryOptions.urlSync?: boolean; // default false

// src/adapters/route-url-adapter.ts, exported via src/adapters/index.ts (eligius, eligius/runtime)
export class RouteUrlAdapter implements IAdapter {
  constructor(engine: IEligiusEngine, windowRef: Window);
  connect(): void;    // idempotent; claims the window or warns and stays inert
  disconnect(): void; // idempotent; removes listeners, releases the claim if owner
}
```
`src/adapters/url-owner-registry.ts` (internal, not exported): module-level `WeakMap<Window, RouteUrlAdapter>` with `claimWindow(win, owner): boolean` and `releaseWindow(win, owner): void`.

## Eventbus (phase 2; `src/eventbus/events/timeline-route-change.ts`, exported from `src/eventbus/events/index.ts`)

```ts
export interface TimelineRouteChangeEvent {
  name: 'timeline-route-change';
  args: [routeName: string | undefined, previousRouteName: string | undefined, cause: TRouteChangeCause];
}
```
EngineEventbusAdapter forwards `routeChange` to it. `engine-command-error` now also carries `command` `'navigate'`.

## Services (phase 2; `src/engine-services.ts`)

```ts
interface IEngineServices {
  getRoutes(): readonly IResolvedRoute[];
  getCurrentRoute(): IResolvedRoute | undefined;
  /** Fire-and-forget. Throws synchronously for an unknown name (did-you-mean);
   *  a rejected navigation is logged and broadcast as engine-command-error ['navigate', error]. */
  navigateToRoute(name: string, options?: INavigateOptions): void;
  /** Tracked like onFrame; the remaining subscriptions are removed on dispose. */
  onRouteChange(handler: (...args: EngineEvents['routeChange']) => void): () => void;
}
```
`TServicesEngine` adds `'routes' | 'currentRoute' | 'navigate' | 'on'`. `createUnavailableServices` and the `createMockServices` fixture get the four members; the mock gains `emitRouteChange(route, previous, cause)`.

`BaseController.addRouteListener(services, handler): void` subscribes through `services.onRouteChange`, binds the handler to the controller, and removes it in `detach`.

## Operation (phase 2; `src/operation/navigate-to-route.ts`, exported from `src/operation/index.ts`)

```ts
export interface INavigateToRouteOperationData {
  /**
   * @type=ParameterType:routeName
   * @required
   * @erased
   */
  routeName: string;
  /**
   * 'navigate' (default) adds a history entry under URL sync; 'playback'
   * replaces it (automatic continuation).
   * @erased
   */
  cause?: 'navigate' | 'playback';
}
/** @category Control */
export const navigateToRoute: TOperation<
  INavigateToRouteOperationData,
  Omit<INavigateToRouteOperationData, 'routeName' | 'cause'>
>; // calls this.services.navigateToRoute(routeName, {cause}); never awaits
```
`'ParameterType:routeName'` is added to `PARAMETER_TYPES` (`src/operation/metadata/parameter-types.ts`, committed, exported from index, runtime and metadata) and to `parameterTypeMap` (`src/tools/schema-tools/parameter-type-schema.ts`, `routeName: 'string'`).

## Linter (phase 2; `src/lint/`)
- `TOP_LEVEL_KEYS`: `'timelineFlow'` is replaced by `'routes'` (phase 1, so route errors arrive as E001 with their path).
- `ILintContext.routeNames: ReadonlySet<string>` (from `collectRouteNames`).
- **E330**: a literal `navigateToRoute` `routeName` that no route has. The message offers a did-you-mean, or "Route names come from routes[].name."

## Fluent API (phase 2; `src/configuration/api/configuration-factory.ts`, reaches `eligius/configuration-api` through its existing `export *`)

```ts
addRoute(route: TRouteConfiguration): ConfigurationFactory; // throws on duplicate name, unknown timelineUri, both/neither target
removeRoute(name: string): ConfigurationFactory;            // throws on unknown name
getRoute(name: string): TRouteConfiguration | undefined;
```
`removeTimeline` leaves dangling routes alone, and the resolver reports them.

## NavigationController (phase 3; `src/controllers/navigation-controller.ts`)

```ts
export interface INavigationControllerOperationData {
  /** @dependency */
  selectedElement: JQuery;
}
static readonly configurationKeys = [] as const satisfies readonly (keyof INavigationControllerOperationData)[];
```
The menu is a `ul > li > a[href="#/<name>"]` built from `services.getRoutes()` with `menu !== false`. Clicks call preventDefault and then `services.navigateToRoute(name)`. Space activates, and Enter works natively. The current route gets `aria-current="page"` and `current-menu-item`. Highlighting follows `addRouteListener`.

## Removed (phase 3)
`RoutingController` and `IRoutingControllerOperationData` (from `src/controllers/index.ts`), `src/controllers/helper/navigation-data.ts`, `RequestVideoUriInterceptor` (from `src/eventbus/index.ts`) with its factory registration, and these event interfaces: `before-request-timeline-uri`, `request-video-url`, `before-request-video-url`, `navigate-to-video-url`, `video-complete`, `request-video-cleanup`, `request-current-video-position`, `push-history-state`, `request-current-navigation`, `highlight-navigation`. NavigationController loses its `json` data and `autoNext`.

### Semantics

The URL behaviour applies only with `urlSync: true` and only for the engine that owns the window. Engine behaviour is the same with or without the adapter. "Replace" means `history.replaceState(history.state, '', '#/' + encodeURIComponent(name))`, which keeps the current state object, and only when the hash differs. "Push" means `history.pushState(null, '', '#/' + name)`, also only when the hash differs. When the route becomes undefined, nothing is written.

| Situation | What the engine does | currentRoute afterwards | History call | Events (engine, then eventbus from phase 2) |
|---|---|---|---|---|
| init (no URL involvement) | Runs init actions, then sets the route at the initial position of timeline 0 | Route at position 0, or undefined | none | `routeChange(r, undefined, 'init')` if r exists, then `initialized` |
| Deep link, valid `#/overview` | Adapter, on `initialized`: `navigate('overview', {cause: 'history'})`. Queued after the init task and before a start() the host calls after `await init()`. Same timeline: seek. Other timeline: switch with the play state kept (stays stopped, no autoplay) | overview | none (the URL already shows it) | seek path: `seekStart`, `seekComplete`, `time`, `routeChange(overview, prev, 'history')`; switch path: `timelineChange`, `routeChange(..., 'history')`; `timeline-route-change` |
| Deep link, unknown `#/nope` (route-shaped) | One `console.warn` with did-you-mean. Adapter replaces the URL with `#/<routes[0].name>`, then calls `navigate(routes[0].name, {cause: 'history'})` | routes[0] | replace (once) | as above with cause `history` |
| Deep link, empty hash | No navigation; the presentation starts at 0 | init route or undefined | replace with the init route if defined (so a reload and Back land on a route); otherwise none | none beyond init |
| Deep link, foreign hash (`#section`, does not start with `#/`) or a malformed `%` escape | Ignored silently. A malformed escape is treated as an unknown name: warn, then fall back to the first route | as for an empty hash | none at init; later route changes replace it | none |
| User `navigate(name)` (menu, navigateToRoute, host) | Bumps the position token at call time (supersedes queued or running seeks and navigates), then one queued task. At run time: same timeline → seek to route.position with a run-time duration check that rejects instead of passing silently; other timeline → switch, exact seek also at 0, activate only if the old source was active | the route | push (nothing if the hash already shows it) | seek or switch events, then `routeChange(route, prev, 'navigate')` once; nothing if superseded |
| navigate to the route already current | Seeks to the route start. Covering actions stay active and are not restarted; later actions end | unchanged | none | `seekStart`, `seekComplete`, `time`; no `routeChange` |
| `navigateToRoute {cause: 'playback'}` (automatic continuation) | Same as navigate | the route | replace | `routeChange(..., 'playback')` |
| Playback crosses into the next route | `_onTimeHandler` dispatches actions, emits `time`, then `_updateRoute` (fast path: one comparison) | next route | replace | `routeChange(next, prev, 'playback')`; `timeline-route-change` |
| Ticks inside one route | Fast path only, no allocation | unchanged | none | `time` only |
| Timeline loop wrap | The source reports ~0. The backward update reconciles, then the route at that position is set | route at ~0, or undefined if the first route is later | replace (none if undefined) | `routeChange(..., 'playback')` per wrap; no entries accumulate |
| Natural end (no loop) | The source deactivates and resets to 0 without an update. The route is kept on purpose (taken from the hook state, not from `position`) | unchanged | none | `timelineComplete` only |
| `seek(p)` (progress bar, `timeline-seek-request`, host) | Unchanged. After `seekComplete` and `time`, route at the requested p (not the landed position, the same as the actions) | route at p | replace | `routeChange(..., 'seek')` if changed |
| `switchTimeline(uri, p)` (host, `request-timeline-uri`, keyboard timeline-switch) | Unchanged (still activates). After `timelineChange` and reconcile: route at the target | route at target, or undefined if the timeline has none | replace (none if undefined) | `routeChange(..., 'switch')` if changed |
| `stop()` | Unchanged. The route at 0 of the current timeline is set synchronously after `stop` | route at 0, or undefined | replace | `stop`, then `routeChange(..., 'stop')` if changed |
| Back / Forward | popstate (and hashchange; deduped against the last name handled). A known name → `navigate(name, {cause: 'history'})`. An unknown route-shaped name → warn, then replace the URL back to currentRoute (no jump). Foreign or empty hash → ignored | the target route | none | navigate events with cause `history` |
| Rapid Back, Back | The second navigate supersedes the first, which emits nothing | last target | none | one `routeChange(..., 'history')` |
| Hand-edited hash | The browser creates the entry and fires popstate/hashchange; handled like Back | the edited route | none (unknown: replace back) | as for Back |
| destroy (returned `destroy()` or `engine.destroy()`) | Adapter disconnects synchronously first (in the `destroyed` listener and before `engine.destroy()` in `destroyEngine`): listeners removed, window claim released if owner. URL left as it is | last value, frozen | none | no `routeChange` |
| Second engine with urlSync on the same window | `connect()` finds the claim and warns once: "another engine already owns the URL of this window" | engine routes still work | none from this engine, ever | engine events only |
| RafPositionSource | Ticks every 100 ms. A route flips on the tick that crosses it, which is the same tick that starts its action. navigate/seek is exact. Seeking works in every state | as above | as above | as above |
| VideoPositionSource | `timeupdate` (~4 Hz) flips routes up to ~250 ms late. Init waits for `canplay`, so the deep link seek has metadata. A cross-timeline navigate into video prepares the source (waits for canplay) and seeks while inactive. With the old source active, activation can reject with `NotAllowedError`: the route is already set and announced, navigate rejects with that error, and the adapter logs a warning. A route beyond the media duration rejects at run time (the resolver cannot know the duration). Media without seekable ranges: documented limitation | as above | as above | as above |
| ScrollPositionSource | navigate/seek scrolls the configured element at once, also while inactive. That needs layout; the deep link runs after init, so the README recommends `history.scrollRestoration = 'manual'` and stable layout. User scrolling crosses routes with cause `playback`, so it replaces and never pushes | as above | as above | as above |
| KeyboardStepSource | navigate stores the position (no visual). Key steps, Home, End and markers are position updates with cause `playback` (replace). Up/Down in timeline-switch mode are `switch` (replace). Keys are bound only while active | as above | as above | as above |

### Configuration example

### Configuration fragment

Two timelines, four routes (three action routes and one position route that is left out of the menu), a menu from routes, and a button that navigates:

```json
{
  "id": "product-tour",
  "engine": {"systemName": "EligiusEngine"},
  "containerSelector": "#presentation",
  "language": "en-US",
  "availableLanguages": [{"id": "l1", "languageCode": "en-US", "label": "English"}],
  "layoutTemplate": "<nav id=\"menu\"></nav><button id=\"skip\">Skip to the summary</button><div id=\"stage\"></div>",
  "cssFiles": [],
  "timelineProviderSettings": {
    "animation": {"positionSource": {"systemName": "RafPositionSource"}}
  },
  "locales": {"en-US": {"menu": {"welcome": "Welcome", "overview": "Overview"}}},
  "initActions": [
    {
      "id": "init-menu",
      "name": "CreateMenu",
      "startOperations": [
        {"id": "m1", "systemName": "selectElement", "operationData": {"selector": "#menu"}},
        {"id": "m2", "systemName": "getControllerInstance", "operationData": {"systemName": "NavigationController"}},
        {"id": "m3", "systemName": "addControllerToElement", "operationData": {}}
      ]
    },
    {
      "id": "init-skip",
      "name": "CreateSkipButton",
      "startOperations": [
        {"id": "s1", "systemName": "selectElement", "operationData": {"selector": "#skip"}},
        {"id": "s2", "systemName": "getControllerInstance", "operationData": {"systemName": "DOMEventListenerController"}},
        {"id": "s3", "systemName": "addControllerToElement", "operationData": {"eventName": "click", "actions": ["GoToSummary"]}}
      ]
    }
  ],
  "actions": [
    {
      "id": "go-summary",
      "name": "GoToSummary",
      "startOperations": [
        {"id": "n1", "systemName": "navigateToRoute", "operationData": {"routeName": "summary"}}
      ]
    }
  ],
  "eventActions": [],
  "timelines": [
    {
      "id": "t-intro", "uri": "intro", "type": "animation", "duration": 60, "loop": false, "selector": "#stage",
      "timelineActions": [
        {"id": "a1", "name": "Welcome",  "duration": {"start": 0,  "end": 20}, "startOperations": [], "endOperations": []},
        {"id": "a2", "name": "Overview", "duration": {"start": 20, "end": 60}, "startOperations": [], "endOperations": []},
        {
          "id": "a3", "name": "ContinueToFinale", "duration": {"start": 59.9, "end": 60},
          "startOperations": [
            {"id": "c1", "systemName": "navigateToRoute", "operationData": {"routeName": "summary", "cause": "playback"}}
          ],
          "endOperations": []
        }
      ]
    },
    {
      "id": "t-finale", "uri": "finale", "type": "animation", "duration": 45, "loop": false, "selector": "#stage",
      "timelineActions": [
        {"id": "b1", "name": "Summary", "duration": {"start": 0,  "end": 30}, "startOperations": [], "endOperations": []},
        {"id": "b2", "name": "Credits", "duration": {"start": 30},            "startOperations": [], "endOperations": []}
      ]
    }
  ],
  "routes": [
    {"name": "welcome",  "timelineUri": "intro",  "action": "Welcome",  "translationKey": "menu.welcome"},
    {"name": "overview", "timelineUri": "intro",  "action": "Overview", "translationKey": "menu.overview"},
    {"name": "summary",  "timelineUri": "finale", "action": "Summary",  "label": "Summary"},
    {"name": "credits",  "timelineUri": "finale", "position": 30, "menu": false}
  ]
}
```

`ContinueToFinale` replaces NavigationController's old `autoNext`. With cause `playback` the continuation replaces the history entry and does not push one (D3).

### Host code

```ts
import {EligiusResourceImporter, EngineFactory} from 'eligius';
import configuration from './product-tour.json';

const factory = new EngineFactory(new EligiusResourceImporter(), window, {
  urlSync: true, // this factory's engines read and write #/<route> on THIS window
});
const {engine, destroy} = factory.createEngine(configuration);

engine.on('routeChange', (route, previous, cause) => {
  console.log(`route ${previous?.name} -> ${route?.name} (${cause})`);
});

await engine.init();   // https://example.org/tour#/summary lands on "Summary" here, paused
startButton.onclick = () => engine.start(); // user gesture: also fine for video autoplay rules

// a host-side link, the same as a menu click (pushes #/overview)
await engine.navigate('overview');
```

The fluent equivalent of the routes (phase 2):

```ts
factory
  .addRoute({name: 'welcome', timelineUri: 'intro', action: 'Welcome', translationKey: 'menu.welcome'})
  .addRoute({name: 'credits', timelineUri: 'finale', position: 30, menu: false});
```

### Migration

## What is removed or changed (4.5.0, minor version, Breaking section in CHANGELOG.md)

| Removed or changed | Replacement | Why it is safe |
|---|---|---|
| `IEngineConfiguration.timelineFlow`, `IResolvedEngineConfiguration.timelineFlow`, `ITimelineFlow` | `routes` / `IResolvedRoute[]` | It was a placeholder that nothing read (`configuration-resolver.ts:171` copied it; `lint-configuration.ts:145` allowed the key). The resolver now rejects a *defined* `timelineFlow` with `Invalid configuration at timelineFlow: removed in 4.5.0; declare routes instead`. |
| `IResolvedEngineConfiguration.routes` required | hand-built resolved configs add `routes: []` | Only test fixtures build these by hand (`engine-smoke.spec.ts:96`, `engine-factory-create-timeline-providers.spec.ts`, `performance/timeline-benchmarks.spec.ts`). |
| `IEligiusEngine` gains `routes`, `currentRoute`, `navigate`; `EngineEvents` gains `routeChange` | custom engine classes implement them | The same kind of change as 4.4.0's `onFrame`. |
| `IEngineServices` gains `getRoutes`, `getCurrentRoute`, `navigateToRoute`, `onRouteChange` | hand-written services objects add them | `createUnavailableServices` and `createMockServices` are updated. |
| `RoutingController` and `IRoutingControllerOperationData` removed (built-in name dropped) | `urlSync: true` factory option | Marked "work in progress, do not use" (`routing-controller.ts:35`). Eligian's knowledge base marks it do-not-use and it is never emitted. A host controller named `RoutingController` becomes legal. |
| NavigationController `json` data (navigationData/roots/videoUrlIndex/nextId/children/visible/autoNext) removed | menu from `routes` (`label` or `translationKey`, `menu`); continuation through a timeline action with `navigateToRoute {cause: 'playback'}` | One navigation model. Nesting was only used for the legacy video-url menus. |
| `src/controllers/helper/navigation-data.ts` removed | none | Only used by the two controllers. |
| Events removed: `request-video-url`, `before-request-video-url`, `navigate-to-video-url`, `video-complete`, `request-video-cleanup`, `request-current-video-position` | none (the engine never handled them; CHANGELOG.md:303 already calls them legacy) | Dead path. |
| Events removed: `push-history-state`, `request-current-navigation`, `highlight-navigation` | `routeChange` / `timeline-route-change`, `services.getCurrentRoute()` | Only the two controllers used them. |
| `RequestVideoUriInterceptor` (exported from `src/eventbus/index.ts`) and `before-request-timeline-uri` removed; the factory no longer registers the interceptor | none | Only RoutingController listened (`routing-controller.ts:79`). `request-timeline-uri` itself STAYS and behaves as before. |
| New event `timeline-route-change`, operation `navigateToRoute`, parameter type `routeName`, lint code E330, adapter `RouteUrlAdapter`, factory option `urlSync` | none | Additive. |

## Eligian migration (hand-off document `specs/009-routing/eligian-handoff.md`, phase 4)

Verified in `F:\projects\eligius\eligian`. Eligian pins eligius 4.4.0 exactly (`package.json:37`, `packages/cli/package.json:63`). Steps:

1. **Compile break.** Delete `timelineFlow: undefined` in `packages/language/src/compiler/ast-transformer.ts:319` and in the three spec literals (`compiler/__tests__/emitter.spec.ts:39`, `optimizer.spec.ts:37`, `type-checker.spec.ts:41`). Bump the pin to 4.5.0.
2. **Route grammar.** Add a new `ProgramElement`, for example `route "chapter-2" in <Timeline> at <TimeExpression>` with optional `label "..."`/`translation "..."` and `hidden`. Eligian names timeline actions `timeline-action-<start>-<end>` (`transformers/timeline-transformer.ts:938`), not by their `as` label. So it should emit **position routes** with the time resolved at compile time; `at intro.start` resolves through the existing label table (`timeline-transformer.ts:86-147`). Edits are made in the DSL source and recompiled, so position routes are as durable as action routes for Eligian. `timelineUri` must be the timeline's *uri*: for mediaplayer timelines that is the source path (`timelineUri(timeline)`, l.190-192), not the name. Validators: duplicate route name, URL-safe name, unknown timeline, time past the timeline duration (reusing the `navigate` validator as the template).
3. **Navigate verb.** Add `navigate to route "chapter-2"`, compiled like today's `navigate` (DOMEventListenerController plus a synthetic action) but with a `navigateToRoute` operation instead of `broadcastEvent request-timeline-uri`. The existing `navigate "<Timeline>" at <time>` keeps working unchanged. It is still a no-op for the current timeline and records a `switch` (replace) under URL sync, so recommend the route form.
4. **Metadata and docs.** Regenerate `completion/metadata/*.generated.ts` and `compiler/operations/registry.generated.ts`. Delete `curriculum/controllers/RoutingController.md`, rewrite `NavigationController.md` (data has no `json` now), update the LANGUAGE_SPEC event lists (l.1596-1598, 1810-1833), the controller table (l.2543-2545) and the MCP spec fixtures. Add a "routes and deep links" curriculum page with the `urlSync` host snippet.

### Testing strategy

All specs follow `specs/TESTING-GUIDE.md`: vmThreads, jsdom, given-when-then names, and fixtures over hand-rolled mocks. Specs are written first in every increment.

## Route resolution (DOM-free)
- `src/test/unit/configuration/route-resolution.spec.ts` (new): a pure function test over resolved timelines built with the action factory. One test per error, asserting the exact message prefix and JSON path (`routes`, `routes[i]`, `routes[i].name`, `.timelineUri`, `.action`, `.position`), including the did-you-mean text. Valid cases: action route to the action start, position route, an empty or absent list, configuration order kept.
- `configuration-resolver.spec.ts`: an integration through `process()`: routes in the resolved output; a rejected route registers no event action (the registration-order guard); a leftover `timelineFlow` rejected. The `json:data` placeholder test moves from `timelineFlow` to `routes` (a `json:` reference resolved before validation).
- `src/test/unit/lint/node-environment.spec.ts` and `src/test/published/lint-entry.spec.ts`: resolve or lint a configuration with routes while jquery and lottie-web are mocked to throw.
- `lint-configuration.spec.ts`: E001 carries `routes[0].timelineUri` (proves `TOP_LEVEL_KEYS`); E330 cases; `seeded-corpus.spec.ts` gets one seeded invalid configuration per route error and per E330; `resolver-parity.spec.ts` gets the route error cases.
- The schema test (`src/test/unit/tools/` schema specs) checks that an action route and a position route validate, that a route with both or neither target fails, and that `timelineFlow` is rejected by `additionalProperties`.

## Engine
- `src/test/unit/eligius-engine-routes.spec.ts` (new), using the mock position source pattern from `engine-smoke.spec.ts` (a seekable mock with controllable `onPosition`) for exact control over position updates, boundaries and `deactivate`. Covers every row of the semantics table for the engine side: event order (`seekComplete` → `time` → `routeChange`), dedupe, init, loop wrap (drive `onPosition(0)` after a high position), natural end (`onBoundaryReached('end')` plus deactivate), stop, switch, supersession (two navigates, navigate then seek, seek then navigate), run-time branch decision (switchTimeline queued then navigate), play state kept (mock `state`), activation rejection.
- Real sources: one `describe` per source in the same file. RafPositionSource uses fake timers, a mocked `performance.now`, and a `requestAnimationFrame` stub that runs the tick at once, the recipe from `frame-parameters.spec.ts`, with `createManualFrameScheduler()` as `engineOptions.frameScheduler`. VideoPositionSource uses `src/test/fixtures/video-element-factory.ts` (prototype stubs, `canplay`/`seeked` helpers, `play` rejecting `NotAllowedError`). ScrollPositionSource uses `setElementSize` from `canvas-factory.ts` for scrollHeight/clientHeight and asserts `scrollTo` calls. KeyboardStepSource is driven with hotkeys key events as in its existing specs.
- H3: `src/test/bench/route-lookup.bench.ts` (run with `npm run bench`) compares `_onTimeHandler` with 0 and 200 routes. A unit test asserts that 1,000 ticks inside one route emit no `routeChange`, and that a crossing emits exactly one.
- Existing `eligius-engine-transport.spec.ts` and `eligius-engine.spec.ts` stay green unchanged. That proves `switchTimeline` and `seek` semantics did not move.

## URL adapter
- `src/test/unit/adapters/route-url-adapter.spec.ts` (new) uses a **fake window** object (`location.hash` getter/setter, `history.pushState/replaceState` as vi.fn writing the hash, `history.state`, a real `EventTarget` for `addEventListener` and `dispatchEvent`) and a fake engine: a `TypedEventEmitter<EngineEvents>` plus `routes`, `currentRoute` and `navigate` as `vi.fn`. This isolates the push/replace/none decisions and proves that the global `window` is never touched: a spy on the jsdom `window.history.pushState` must not be called. Two fake windows prove the per-window registry; a WeakMap is used so that no cross-test leak happens.
- Popstate and hashchange are dispatched by hand (`fakeWindow.dispatchEvent(new PopStateEvent('popstate', {state: null}))`, `new HashChangeEvent('hashchange')`), because jsdom fires none on its own. Back is simulated by setting the hash, then dispatching.

## Integration (real EngineFactory, jsdom window)
- `src/test/integration/route-deep-link.spec.ts` (new): `new EngineFactory(new EligiusResourceImporter(), window, {urlSync: true, engineOptions: {frameScheduler: createManualFrameScheduler()}})`. Each test resets `history.replaceState(null, '', '#')` in `beforeEach` and measures `history.length` as a delta, because the jsdom history is shared within the file. It covers deep link before start, push on navigate, no growth over playback (RAF ticks under fake timers across three routes), Back through a dispatched popstate, destroy through both paths, a failed createEngine releasing the claim, and the second-engine warning (`vi.spyOn(console, 'warn')`).
- `engine-factory.spec.ts`: option wiring (adapter created only with `urlSync` and routes; one warning with `urlSync` and no routes).
- `engine-factory-lifecycle.spec.ts`: the `before-request-timeline-uri` counts are removed in phase 3.

## Controllers (phase 3)
- The `NavigationController.spec.ts` rewrite uses `createMockServices` with the new `getRoutes`, `navigateToRoute` and `emitRouteChange` members. `NavigationController.engine.spec.ts` drives a real engine: a menu click → navigate → `aria-current` moves → hash pushed (with urlSync). `configuration-keys.spec.ts` and lint `conformance.spec.ts` stay green after the controller list shrinks. `memory-leak-detection.spec.ts` loses its RoutingController cases and keeps NavigationController attach/detach cycles. The `add-controller-to-element.spec.ts` json-sharing test is rewritten with two test-local controller classes that declare `configurationKeys = ['json']`.

## Gates per increment
`npm.cmd run typecheck`, `npm.cmd run lint` (Biome + Oxlint; un-awaited navigations take `void`), `npm.cmd test -- --run`. After metadata, schema or event changes: `npm.cmd run metadata` and `npm.cmd run generate-schema`. At the end of each phase: `npm.cmd run build`, `npm.cmd run check:types`, `npm.cmd run test:published`.

### Phases

#### Phase 1: Routes, navigate, deep links and Back/Forward

Goal: A configuration with routes, an engine that tracks and navigates to them, and an opt-in URL adapter: after this phase, deep links and Back/Forward work on their own, without the menu, operation or linter work.

Estimate: 4 days for one developer with an AI assistant

- **1.1 Route types and resolution of valid routes; timelineFlow removed**: Add IRouteConfigurationBase (name, timelineUri only for now), IActionRouteConfiguration, IPositionRouteConfiguration, TRouteConfiguration and IResolvedRoute (name, timelineUri, position, and menu fixed to true until phase 3) to src/configuration/types.ts. Add `routes?` to IEngineConfiguration and a required `routes: IResolvedRoute[]` to IResolvedEngineConfiguration. Delete timelineFlow and ITimelineFlow. Create src/configuration/route-resolution.ts with resolveRoutes(routes, resolvedTimelines). In this increment it handles absent or empty lists, maps an action route to that TimelineAction's duration.start (after resolveDuration), keeps position routes as they are and keeps configuration order. Call it in ConfigurationResolver.process right after resolveTimelines and before event-action registration, replacing configuration-resolver.ts:171. Reject a defined `timelineFlow` with a path-cited migration message. Swap 'timelineFlow' for 'routes' in TOP_LEVEL_KEYS (lint-configuration.ts:145). Fix the hand-built resolved configs (routes: []). Move the json-placeholder test from timelineFlow to routes. Run npm run generate-schema.
  - Files: src/configuration/types.ts, src/configuration/route-resolution.ts, src/configuration/configuration-resolver.ts, src/lint/lint-configuration.ts, src/test/unit/configuration/route-resolution.spec.ts, src/test/unit/configuration/configuration-resolver.spec.ts, src/test/integration/engine-smoke.spec.ts, src/test/unit/engine-factory-create-timeline-providers.spec.ts, src/test/unit/performance/timeline-benchmarks.spec.ts, src/test/unit/lint/node-environment.spec.ts
  - Tests: route-resolution.spec.ts: given an action route, when routes are resolved, then its position is the action's duration.start; route-resolution.spec.ts: given a position route, when routes are resolved, then its position is kept; route-resolution.spec.ts: given no routes key, when resolved, then routes is an empty array; route-resolution.spec.ts: given routes on two timelines, when resolved, then configuration order is kept; configuration-resolver.spec.ts: given a configuration with routes, when processed, then resolvedConfiguration.routes holds absolute positions; configuration-resolver.spec.ts: given routes: 'json:routes' and an imported list, when processed, then the imported routes are resolved; configuration-resolver.spec.ts: given a configuration with timelineFlow set, when processed, then it throws 'Invalid configuration at timelineFlow' naming routes; node-environment.spec.ts: given jquery and lottie-web that throw on import, when a configuration with routes is resolved, then it succeeds
  - Exit: Typecheck, lint and all tests green; `grep timelineFlow src` finds only the migration error; schema regenerates with a `routes` property and no `timelineFlow`.
- **1.2 Route validation errors with JSON paths**: Extend resolveRoutes with every check, each throwing `Invalid configuration at <path>: ...` (copy the createActionsLookup style, use findClosestNames/formatDidYouMean, use a Map so `__proto__` is harmless): routes not an array (`routes`); element not a plain object (`routes[i]`); name missing, not a string, or not matching /^[A-Za-z0-9][A-Za-z0-9._~-]*$/ (`routes[i].name`); duplicate name (`Duplicate route name 'x' at routes[0].name and routes[3].name`); unknown timelineUri with did-you-mean (`routes[i].timelineUri`); both or neither of action/position (`routes[i]`); action not on that timeline with did-you-mean over that timeline's action names (`routes[i].action`); action name matching several timeline actions on that timeline (`routes[i].action`, ambiguous); position not finite or < 0; position or the action start past timeline.duration for non-'mediaplayer' timelines (`routes[i].position` / `routes[i].action`); two routes resolving to the same position on one timeline (`routes[j]`, naming routes[i]). Add a lint spec proving the E001 path. Add schema spec cases.
  - Files: src/configuration/route-resolution.ts, src/configuration/configuration-resolver.ts, src/test/unit/configuration/route-resolution.spec.ts, src/test/unit/lint/lint-configuration.spec.ts, src/test/unit/lint/resolver-parity.spec.ts, src/test/unit/tools/schema-tools/generate-schemas.spec.ts
  - Tests: route-resolution.spec.ts: given routes that is not an array, when resolved, then it throws at routes; route-resolution.spec.ts: given a route name with a slash, when resolved, then it throws at routes[0].name explaining the allowed characters; route-resolution.spec.ts: given two routes named intro, when resolved, then it throws 'Duplicate route name' citing both paths; route-resolution.spec.ts: given timelineUri 'mian', when resolved, then it throws at routes[0].timelineUri with Did you mean 'main'; route-resolution.spec.ts: given a route with both action and position, when resolved, then it throws at routes[0]; route-resolution.spec.ts: given a route with neither action nor position, when resolved, then it throws at routes[0]; route-resolution.spec.ts: given an action name that is on another timeline only, when resolved, then it throws at routes[0].action; route-resolution.spec.ts: given an action name shared by two actions on the timeline, when resolved, then it throws at routes[0].action as ambiguous; route-resolution.spec.ts: given position 120 on an animation timeline of 60 s, when resolved, then it throws at routes[0].position; route-resolution.spec.ts: given position 120 on a mediaplayer timeline, when resolved, then it is accepted; route-resolution.spec.ts: given an action route and a position route at the same position on one timeline, when resolved, then it throws at routes[1] naming routes[0]; route-resolution.spec.ts: given a route named __proto__, when resolved, then it resolves like any other name and pollutes nothing; lint-configuration.spec.ts: given a route with an unknown timeline, when linted, then E001 has path routes[0].timelineUri; resolver-parity.spec.ts: given each route error case, when linted and resolved, then the messages match
  - Exit: All gates green; every check has a test asserting its exact path; the lint E001 path is non-empty for route errors.
- **1.3 Engine route table, currentRoute and routeChange (no navigate yet)**: In src/types.ts add TRouteChangeCause, the routeChange EngineEvents entry, and `routes` and `currentRoute` on IEligiusEngine. In EligiusEngine build `_routeTables` (per timeline, sorted by position) and `_routesByName` in _createTimelineLookup (so a second init() rebuilds them), and add `_updateRoute(position, cause)`. It reuses `_currentRouteIndex` when position is still in [table[i].position, table[i+1].position); otherwise it binary-searches for the last route with position <= p. It emits routeChange only when the route object changes and allocates nothing otherwise. Hook it in: _onTimeHandler (both branches, after `time`, cause 'playback'); the seek completion branch (requested position, cause 'seek', after `time`); _switchTimeline after `_reconcileActions` and before activation (target, cause 'switch'; a timeline without routes gives undefined); stop() after `stop` (position 0, cause 'stop'); the end of _initializeTimelineProvider before 'initialized' (source position, cause 'init'). Natural end must not change the route. Fix IEligiusEngine test doubles that fail to typecheck.
  - Files: src/types.ts, src/eligius-engine.ts, src/test/unit/eligius-engine-routes.spec.ts, src/test/bench/route-lookup.bench.ts
  - Tests: eligius-engine-routes.spec.ts: given routes at 0 and 10 on the first timeline, when init completes, then currentRoute is the route at 0 and routeChange(route0, undefined, 'init') fired before initialized; eligius-engine-routes.spec.ts: given playback at 9.9, when the source reports 10.0, then routeChange(route10, route0, 'playback') fires once after time; eligius-engine-routes.spec.ts: given 1000 position updates inside one route, when they arrive, then no routeChange fires; eligius-engine-routes.spec.ts: given the first route at 5, when the position is 2, then currentRoute is undefined; eligius-engine-routes.spec.ts: given a seek to 15, when it completes, then routeChange(..., 'seek') fires after seekComplete and time; eligius-engine-routes.spec.ts: given switchTimeline to a timeline without routes, when it completes, then currentRoute is undefined with cause 'switch'; eligius-engine-routes.spec.ts: given playback in the route at 10, when stop() is called, then currentRoute is the route at 0 with cause 'stop'; eligius-engine-routes.spec.ts: given a non-looping timeline in its last route, when the source reaches its end, then currentRoute is unchanged and no routeChange fires; eligius-engine-routes.spec.ts: given a looping timeline in its last route, when the source wraps to 0, then routeChange(route0, last, 'playback') fires; eligius-engine-routes.spec.ts: given init() called a second time, when routes are read, then the tables are rebuilt
  - Exit: All gates green; existing engine specs unchanged and green; the bench runs and shows no measurable difference between 0 and 200 routes per tick.
- **1.4 engine.navigate on the current timeline**: Add INavigateOptions and navigate(name, options?) to IEligiusEngine and EligiusEngine. At call time: resolve immediately when destroyed; reject when !_initCalled (like switchTimeline); reject an unknown name with did-you-mean (findClosestNames over routes); bump the position token; cancel pending starts; _pendingSeeks++ (frame hold). Then _schedule ONE task that at run time returns early if superseded. If route.timelineUri === _currentTimelineUri it runs the seek steps (_seekSourceAndReconcile with an explicit rejection, not a silent no-op, when the position exceeds source.getDuration(); reject for a non-seekable source when position > 0). After the task, like seek(): wait unless superseded, then emit seekComplete, request the 'seek' frame, emit time, and set the route exactly to the target route with options.cause ?? 'navigate' (emitted only if it changed). Release the frame hold in finally. Navigating to the current route rewinds to its start without routeChange. The cross-timeline branch throws 'not yet supported' until 1.5 (tested only as a placeholder, removed in 1.5).
  - Files: src/types.ts, src/eligius-engine.ts, src/test/unit/eligius-engine-routes.spec.ts
  - Tests: eligius-engine-routes.spec.ts: given an initialised paused engine, when navigate('chapter-2') on the same timeline, then it emits seekStart, seekComplete, time and routeChange(chapter2, prev, 'navigate') in that order and stays paused; eligius-engine-routes.spec.ts: given an action route, when navigate is called, then that action is started and actions sharing its start start in configuration order; eligius-engine-routes.spec.ts: given an action ending exactly at the route position, when navigate is called, then it is ended before the route's action starts; eligius-engine-routes.spec.ts: given an unknown route name, when navigate is called, then it rejects with a Did you mean suggestion; eligius-engine-routes.spec.ts: given an engine before init(), when navigate is called, then it rejects; eligius-engine-routes.spec.ts: given navigate('a') and navigate('b') called back to back, when both settle, then only routeChange for b fires; eligius-engine-routes.spec.ts: given navigate followed by seek(3), when both settle, then the seek wins and no 'navigate' routeChange fires; eligius-engine-routes.spec.ts: given the engine inside chapter-2, when navigate('chapter-2'), then it seeks to the route start and fires no routeChange; eligius-engine-routes.spec.ts: given options {cause: 'history'}, when navigate completes, then routeChange carries cause 'history'; eligius-engine-routes.spec.ts: given a route position beyond the source duration, when navigate runs, then it rejects naming the route and the duration; eligius-engine-routes.spec.ts: given navigate called from the initialized listener, when init and then start are awaited, then the seek happens before the source activates
  - Exit: All gates green; navigate on the same timeline matches the semantics table rows for user navigate, current route and supersession.
- **1.5 navigate across timelines, keeping the play state**: Refactor _switchTimeline to take an internal options object {resume: 'always' | 'ifActive', exact: boolean}. The public switchTimeline passes {resume: 'always', exact: false}, so it behaves as before. With 'ifActive' the source is activated only if the previous source was 'active' when the task started (captured before deactivate) and the play token is unchanged. With exact the new source is seeked whenever source.getPosition() !== target, including target 0, provided it is seekable (a non-seekable source with position > 0 rejects). The navigate task's other-timeline branch calls it with {resume: 'ifActive', exact: true}. The route is set (cause from options) after timelineChange and the reconcile and BEFORE activation, so a blocked autoplay still leaves the route announced, and navigate then rejects with the activation error. The run-time branch decision is tested against a switchTimeline queued before navigate.
  - Files: src/eligius-engine.ts, src/test/unit/eligius-engine-routes.spec.ts, src/test/unit/eligius-engine-transport.spec.ts
  - Tests: eligius-engine-routes.spec.ts: given an initialised engine that never started, when navigate to a route on another timeline, then the timeline switches, the route's actions start and the new source stays inactive; eligius-engine-routes.spec.ts: given a playing engine, when navigate to a route on another timeline, then the new source activates; eligius-engine-routes.spec.ts: given a paused engine, when navigate to another timeline, then it stays paused at the route; eligius-engine-routes.spec.ts: given a timeline source left at 12 earlier, when navigate to its route at 0, then the source is seeked to 0; eligius-engine-routes.spec.ts: given switchTimeline('two') queued, when navigate to a route on timeline one is called before it runs, then the engine switches back to one at the route; eligius-engine-routes.spec.ts: given a playing engine and a video timeline whose play() rejects NotAllowedError, when navigate to it, then routeChange fires and navigate rejects with that error; eligius-engine-routes.spec.ts: given a non-seekable source and a route at 5 on its timeline, when navigate is called, then it rejects; eligius-engine-transport.spec.ts: given switchTimeline from a paused engine, when it completes, then the new source still activates (unchanged behaviour)
  - Exit: All gates green; all existing switchTimeline specs green unchanged; the placeholder 'not yet supported' branch is gone.
- **1.6 RouteUrlAdapter and the window ownership registry**: Create src/adapters/url-owner-registry.ts (a module WeakMap<Window, owner>; claimWindow returns false when another live owner holds the window; releaseWindow only releases for the owner) and src/adapters/route-url-adapter.ts implementing IAdapter with (engine, windowRef). connect(): idempotent; if engine.routes is empty, warn once and stay inert; claim the window or warn once and stay inert; subscribe to engine 'initialized', 'routeChange' and 'destroyed' (disconnects), and to windowRef popstate and hashchange. On initialized: parse windowRef.location.hash (only `#/`, first segment, decodeURIComponent inside try/catch). A known name → engine.navigate(name, {cause: 'history'}). An unknown or malformed name → warn and replaceState to routes[0], then navigate it with 'history'. Empty → replaceState to currentRoute if defined. Foreign → nothing. On routeChange: route undefined, cause 'history' or cause 'init' → nothing. Cause 'navigate' → pushState unless the hash already names the route. Otherwise → replaceState if the hash differs. Record the written name for dedupe. On popstate/hashchange: parse; skip if the name equals the last handled name; known → navigate with 'history'; unknown route-shaped → warn and replaceState back to currentRoute; foreign or empty → ignore. A navigate rejection is caught and console.warn'ed. Only windowRef is used, never globals; after disconnect nothing writes. Export RouteUrlAdapter from src/adapters/index.ts.
  - Files: src/adapters/route-url-adapter.ts, src/adapters/url-owner-registry.ts, src/adapters/index.ts, src/test/unit/adapters/route-url-adapter.spec.ts
  - Tests: route-url-adapter.spec.ts: given hash #/overview and a known route, when the engine emits initialized, then navigate('overview', {cause: 'history'}) is called and no history method runs; route-url-adapter.spec.ts: given hash #/nope, when initialized, then one warning names 'nope', replaceState writes #/<first route> and the first route is navigated to with cause history; route-url-adapter.spec.ts: given hash #/%E0%A4%A, when initialized, then no exception escapes and it falls back to the first route; route-url-adapter.spec.ts: given an empty hash and a current route, when initialized, then replaceState writes that route; route-url-adapter.spec.ts: given hash #section, when initialized, then nothing is navigated or written; route-url-adapter.spec.ts: given routeChange with cause navigate, when the hash differs, then pushState('#/name') is called once; route-url-adapter.spec.ts: given routeChange with cause playback, seek, switch or stop, when the hash differs, then replaceState keeps history.state; route-url-adapter.spec.ts: given routeChange with cause history, when emitted, then no history method runs; route-url-adapter.spec.ts: given routeChange to undefined, when emitted, then the URL is left alone; route-url-adapter.spec.ts: given popstate followed by hashchange for #/b, when both are dispatched, then navigate('b', {cause: 'history'}) is called once; route-url-adapter.spec.ts: given popstate to #/unknown, when dispatched, then it warns and replaceState restores the current route without navigating; route-url-adapter.spec.ts: given a second adapter on the same window, when it connects, then it warns once and never writes or navigates; route-url-adapter.spec.ts: given the second adapter disconnects, when the first one later sees a routeChange, then it still writes (claim kept); route-url-adapter.spec.ts: given disconnect, when popstate is dispatched or routeChange fires, then nothing happens and the listeners are removed; route-url-adapter.spec.ts: given an adapter on a fake window, when it writes, then the jsdom global window.history is never called; route-url-adapter.spec.ts: given an engine without routes, when connect is called, then it warns once and adds no window listener
  - Exit: All gates green; the adapter has 100% branch coverage in its spec; no reference to a global window in the adapter or registry.
- **1.7 Factory option urlSync and real-engine integration**: Add `urlSync?: boolean` to IEngineFactoryOptions (TypeDoc with @example). In EngineFactory.createEngine, when urlSync is set, create a RouteUrlAdapter(engineInstance, this._windowRef), push it into `adapters` (so the catch path and releaseEngine disconnect it), and also disconnect it synchronously in the 'destroyed' listener and at the top of destroyEngine, next to engineInputAdapter. Write the integration spec against a real factory engine on the jsdom window with RafPositionSource under fake timers.
  - Files: src/types.ts, src/engine-factory.ts, src/test/unit/engine-factory.spec.ts, src/test/integration/route-deep-link.spec.ts
  - Tests: route-deep-link.spec.ts: given urlSync and #/overview, when init is awaited, then position is the Overview start, its action is active and playState is stopped; route-deep-link.spec.ts: given #/summary on the second timeline, when init is awaited and start is called, then the second timeline plays from the Summary start; route-deep-link.spec.ts: given a playing presentation, when playback crosses three routes, then history.length is unchanged and the hash names the last route; route-deep-link.spec.ts: given engine.navigate('summary'), when it resolves, then history.length grew by one and the hash is #/summary; route-deep-link.spec.ts: given a navigation to summary from overview, when Back is simulated (hash #/overview plus popstate), then the engine returns to Overview without a new entry; route-deep-link.spec.ts: given engine.destroy() without the returned destroy, when popstate is dispatched, then nothing navigates and a new engine can claim the window; route-deep-link.spec.ts: given createEngine throws during resolution, when another engine with urlSync is created, then it owns the URL; engine-factory.spec.ts: given no urlSync option, when createEngine runs, then no popstate listener is added to the window; engine-factory.spec.ts: given two factories on one window with urlSync, when two engines are created, then the second warns that another engine owns the URL
  - Exit: All gates green; npm run build, check:types and test:published green; deep links and Back/Forward demonstrably work end to end in jsdom.
- **1.8 Phase 1 documentation**: Add a README section 'Routes and deep links': the routes schema, resolution rules (unique URL-safe names, action vs position, ambiguity and same-position errors, mediaplayer duration caveat), engine API (navigate, currentRoute, routeChange causes), and urlSync (push vs replace table, one owner per window, iframes use the factory window). Include the H1 rule: what a jump rebuilds (covering and open-ended actions) and what it does not (actions finished before the target, globals, earlier broadcasts), with the idiom of open-ended actions for persistent state. Add video, scroll and keyboard notes. Open a 4.5.0 (unreleased) CHANGELOG section with Breaking: timelineFlow removed, IEligiusEngine members, IResolvedEngineConfiguration.routes. Update the CLAUDE.md engine lifecycle and configuration sections.
  - Files: README.md, CHANGELOG.md, CLAUDE.md
  - Tests: no new specs; src/test/unit/tools/doc-tools specs stay green
  - Exit: Docs reviewed against the semantics table; all gates green.

#### Phase 2: Configuration reach: eventbus, services, operation, linter, fluent API

Goal: Configurations and controllers can see and drive routes: a forwarded eventbus event, per-engine services, a navigateToRoute operation, lint E330 and fluent routes.

Estimate: 2.5 days for one developer with an AI assistant

- **2.1 timeline-route-change event**: Create src/eventbus/events/timeline-route-change.ts (args [routeName, previousRouteName, cause]; category Engine), export it from src/eventbus/events/index.ts, and run npm run events-metadata. In EngineEventbusAdapter._subscribeToEngineEvents forward routeChange as names only (no route objects on the bus). Document 'navigate' as a command value of engine-command-error.
  - Files: src/eventbus/events/timeline-route-change.ts, src/eventbus/events/index.ts, src/eventbus/events/engine-command-error.ts, src/adapters/engine-eventbus-adapter.ts, src/test/unit/adapters/engine-eventbus-adapter.spec.ts
  - Tests: engine-eventbus-adapter.spec.ts: given a connected adapter, when the engine emits routeChange(route, previous, 'playback'), then timeline-route-change is broadcast with ['b', 'a', 'playback']; engine-eventbus-adapter.spec.ts: given a route change to undefined, when forwarded, then the first argument is undefined; engine-eventbus-adapter.spec.ts: given a disconnected adapter, when routeChange fires, then nothing is broadcast
  - Exit: Gates green; events metadata regenerated and lists timeline-route-change.
- **2.2 Route services and BaseController.addRouteListener**: Add getRoutes, getCurrentRoute, navigateToRoute and onRouteChange to IEngineServices and EngineServices (extend TServicesEngine with 'routes' | 'currentRoute' | 'navigate' | 'on'). navigateToRoute throws synchronously for an unknown name (did-you-mean), then calls `void engine.navigate(...).catch(...)`, which console.errors and broadcasts engine-command-error ['navigate', error]. onRouteChange removers are tracked and run on dispose. Update createUnavailableServices and the createMockServices fixture (getRoutes from an option `routes`, currentRoute state, navigateToRoute as vi.fn, emitRouteChange helper). Add BaseController.addRouteListener(services, handler), removed in detach. Update TESTING-GUIDE with the new fixture members.
  - Files: src/engine-services.ts, src/controllers/base-controller.ts, src/test/fixtures/engine-services-factory.ts, src/test/unit/engine-services.spec.ts, src/test/unit/controllers/base-controller.spec.ts, specs/TESTING-GUIDE.md
  - Tests: engine-services.spec.ts: given an engine with routes, when getRoutes is called, then the engine's routes are returned; engine-services.spec.ts: given an unknown route name, when navigateToRoute is called, then it throws synchronously with Did you mean; engine-services.spec.ts: given navigate rejects, when navigateToRoute was called, then engine-command-error ['navigate', error] is broadcast and nothing throws; engine-services.spec.ts: given an onRouteChange subscription, when the services are disposed, then the engine listener is removed; engine-services.spec.ts: given createUnavailableServices, when any route member is called, then it throws naming the context; base-controller.spec.ts: given addRouteListener, when the controller detaches, then the handler no longer runs
  - Exit: Gates green; the lint node-environment spec stays green (engine-services.ts gains no value imports).
- **2.3 navigateToRoute operation and the routeName parameter type**: Add 'ParameterType:routeName' to PARAMETER_TYPES and routeName: 'string' to parameterTypeMap. Write src/operation/navigate-to-route.ts: it removes routeName and cause from the data, calls this.services.navigateToRoute(routeName, {cause}) through lookupNamedEntry-style error wrapping (message names navigateToRoute and the route name), and never awaits. Export the operation and its data interface from src/operation/index.ts. Run npm run metadata and generate-schema, then regenerate src/operation/README.md (npx typedoc --options typedoc-metadata.json, then npm run generate-readmes).
  - Files: src/operation/navigate-to-route.ts, src/operation/index.ts, src/operation/metadata/parameter-types.ts, src/tools/schema-tools/parameter-type-schema.ts, src/operation/README.md, src/test/unit/operation/navigate-to-route.spec.ts
  - Tests: navigate-to-route.spec.ts: given routeName 'summary', when the operation runs, then services.navigateToRoute('summary', {cause: undefined}) is called and routeName is erased; navigate-to-route.spec.ts: given cause 'playback', when the operation runs, then it is passed through and erased; navigate-to-route.spec.ts: given an unknown name, when the operation runs, then it throws naming navigateToRoute and the name; navigate-to-route.spec.ts: given an init action that runs navigateToRoute on a real engine, when init is awaited, then init does not deadlock and the engine ends at the route; operations-readme.spec.ts: given the regenerated README, when checked, then navigateToRoute is listed
  - Exit: Gates green; operation metadata and schema include navigateToRoute with the routeName type and the cause literal union.
- **2.4 Lint rule E330**: Add collectRouteNames (tolerant of non-arrays and non-string names) and `routeNames` to ILintContext. Add lintNavigateToRoute next to the requestAction branch in rules.ts: skip non-literal chain values; report E330 at childPath(dataPath, 'routeName') with did-you-mean or 'Route names come from routes[].name.'. Update the code list docs in lint-configuration.ts, src/lint.ts and CLAUDE.md. Add seeded corpus cases.
  - Files: src/lint/lint-configuration.ts, src/lint/rules.ts, src/lint.ts, src/test/unit/lint/lint-configuration.spec.ts, src/test/unit/lint/seeded-corpus.spec.ts, CLAUDE.md
  - Tests: lint-configuration.spec.ts: given navigateToRoute with routeName 'sumary' and a route 'summary', when linted, then E330 at the operation's routeName path suggests 'summary'; lint-configuration.spec.ts: given a routeName '$operationdata.target', when linted, then no E330 is reported; lint-configuration.spec.ts: given no routes and a navigateToRoute, when linted, then E330 says route names come from routes[].name; seeded-corpus.spec.ts: given the seeded E330 configuration, when linted, then exactly E330 is reported
  - Exit: Gates green; conformance.spec.ts green (no chain helper imported by navigateToRoute).
- **2.5 Fluent API routes**: Add addRoute(route), removeRoute(name) and getRoute(name) to ConfigurationFactory. Initialise the list lazily with _initializeCollection, throw 'ConfigurationFactory.addRoute: ...' on a duplicate name, an unknown timelineUri (via _requireTimeline), or both/neither target. Do not touch init(). Leave removeTimeline unchanged (the resolver reports dangling routes).
  - Files: src/configuration/api/configuration-factory.ts, src/test/unit/configuration/api/configuration-factory.spec.ts, src/test/unit/configuration/api/node-environment.spec.ts
  - Tests: configuration-factory.spec.ts: given a timeline 'main', when addRoute({name: 'intro', timelineUri: 'main', position: 0}) is called, then getConfiguration().routes holds it; configuration-factory.spec.ts: given an existing route 'intro', when addRoute with the same name, then it throws naming addRoute; configuration-factory.spec.ts: given an unknown timelineUri, when addRoute, then it throws; configuration-factory.spec.ts: given a route with both action and position, when addRoute, then it throws; configuration-factory.spec.ts: given a route, when removeRoute is called, then getRoute returns undefined; node-environment.spec.ts: given the Node environment, when addRoute is used, then it works without jquery
  - Exit: Gates green; check:types green for eligius/configuration-api.

#### Phase 3: Menu from routes and removal of the legacy navigation

Goal: One navigation model: NavigationController reads routes and the engine, and RoutingController, the navigation json, the legacy video-url and navigation coordination events, and RequestVideoUriInterceptor are gone.

Estimate: 3 days for one developer with an AI assistant

- **3.1 Route menu fields**: Add label, translationKey and menu to IRouteConfigurationBase and IResolvedRoute. Validate in resolveRoutes: label and translationKey are strings when present, menu is a boolean when present, and menu defaults to true. Regenerate the schema. Extend fluent addRoute typing (automatic) with a test.
  - Files: src/configuration/types.ts, src/configuration/route-resolution.ts, src/test/unit/configuration/route-resolution.spec.ts, src/test/unit/configuration/api/configuration-factory.spec.ts
  - Tests: route-resolution.spec.ts: given a route without menu, when resolved, then menu is true; route-resolution.spec.ts: given menu 'yes', when resolved, then it throws at routes[0].menu; route-resolution.spec.ts: given a translationKey and a label, when resolved, then both are kept
  - Exit: Gates green; schema shows the three optional fields with descriptions.
- **3.2 Remove RoutingController, RequestVideoUriInterceptor and before-request-timeline-uri**: Delete src/controllers/routing-controller.ts, its export, and its spec. Delete RequestVideoUriInterceptor, its export from src/eventbus/index.ts, its spec, and its registration in engine-factory.ts:265-270. Delete the before-request-timeline-uri event and its index entry. Update engine-factory-lifecycle.spec.ts (drop the before-request-timeline-uri counts) and memory-leak-detection.spec.ts (drop the RoutingController cases). Rewrite the add-controller-to-element json-sharing test with two test-local controller classes that declare configurationKeys ['json']. Fix the add-controller-to-element JSDoc example and the importer comment. Run npm run metadata and regenerate src/controllers/README.md and src/operation/README.md.
  - Files: src/controllers/routing-controller.ts, src/controllers/index.ts, src/eventbus/request-video-uri-interceptor.ts, src/eventbus/index.ts, src/eventbus/events/before-request-timeline-uri.ts, src/eventbus/events/index.ts, src/engine-factory.ts, src/operation/add-controller-to-element.ts, src/importer/eligius-resource-importer.ts, src/controllers/README.md, src/operation/README.md, src/test/unit/controllers/RoutingController.spec.ts, src/test/unit/eventbus/request-video-uri-interceptor.spec.ts, src/test/integration/engine-factory-lifecycle.spec.ts, src/test/unit/performance/memory-leak-detection.spec.ts, src/test/unit/operation/add-controller-to-element.spec.ts, src/test/unit/controllers/NavigationController.engine.spec.ts
  - Tests: add-controller-to-element.spec.ts: given loadJson followed by two controllers with configurationKeys ['json'], when both attach, then the loaded json reaches both and a configured json is erased after its controller; engine-factory.spec.ts: given a created engine, when request-timeline-uri is broadcast, then the engine switches timeline without any before-request-timeline-uri broadcast; configuration-keys.spec.ts: given the built-in controllers, when checked, then RoutingController is absent and all lists match metadata
  - Exit: Gates green; `grep -r RoutingController src` finds only CHANGELOG-free references (none in src); lint conformance and configuration-keys specs green.
- **3.3 NavigationController rebuilt on routes**: Rewrite NavigationController: data {selectedElement}, configurationKeys []. init copies the data. attach returns without a container; beginAttach; reads services.getRoutes() filtered by menu; builds ul > li > a[href='#/<encoded name>'] with an internal LabelController (services.createInstance, tracked before attach) for a translationKey, else the label or name as text; click → preventDefault and services.navigateToRoute(name), with errors caught and reported through eventbus.reportError; keydown Space → the same; highlight from services.getCurrentRoute() and addRouteListener (aria-current='page' and current-menu-item on exactly one anchor, none when the route is undefined or not in the menu). detach is idempotent and safe after a partial attach. Delete src/controllers/helper/navigation-data.ts. Rewrite NavigationController.spec.ts and NavigationController.engine.spec.ts. Run ctrls-metadata and regenerate the controllers README.
  - Files: src/controllers/navigation-controller.ts, src/controllers/helper/navigation-data.ts, src/controllers/README.md, src/test/unit/controllers/NavigationController.spec.ts, src/test/unit/controllers/NavigationController.engine.spec.ts, src/test/unit/performance/memory-leak-detection.spec.ts
  - Tests: NavigationController.spec.ts: given three routes with one menu:false, when attached, then two anchors with href #/name are rendered in route order; NavigationController.spec.ts: given a route with a translationKey, when attached, then a LabelController renders its text and is detached on detach; NavigationController.spec.ts: given a click on an anchor, when handled, then default is prevented and navigateToRoute(name) is called; NavigationController.spec.ts: given Space on a focused anchor, when handled, then navigateToRoute(name) is called; NavigationController.spec.ts: given the current route is overview, when attached, then only the overview anchor has aria-current=page; NavigationController.spec.ts: given emitRouteChange to summary, when it fires, then the highlight moves to summary; NavigationController.spec.ts: given a route change to a route not in the menu, when it fires, then no anchor is highlighted; NavigationController.spec.ts: given detach called twice and after a failed attach, when run, then nothing throws and no listener remains; NavigationController.engine.spec.ts: given a real engine with urlSync, when a menu anchor is clicked, then the engine navigates, the hash is pushed and aria-current moves
  - Exit: Gates green; configuration-keys and conformance specs green; memory-leak spec green for attach/detach cycles.
- **3.4 Remove the legacy events**: Delete request-video-url, before-request-video-url, navigate-to-video-url, video-complete, request-video-cleanup, request-current-video-position, push-history-state, request-current-navigation and highlight-navigation from src/eventbus/events and its index. Run npm run events-metadata. Re-point the event-arg-metadata generator spec to another event as its example text. Update the engine-eventbus-adapter and eligius-engine specs where they referenced removed events.
  - Files: src/eventbus/events/index.ts, src/eventbus/events/request-video-url.ts, src/eventbus/events/before-request-video-url.ts, src/eventbus/events/navigate-to-video-url.ts, src/eventbus/events/video-complete.ts, src/eventbus/events/request-video-cleanup.ts, src/eventbus/events/request-current-video-position.ts, src/eventbus/events/push-history-state.ts, src/eventbus/events/request-current-navigation.ts, src/eventbus/events/highlight-navigation.ts, src/test/unit/tools/code-generator/event-arg-metadata.spec.ts
  - Tests: event-arg-metadata.spec.ts: given the timeline-route-change event file, when metadata is generated, then its labelled args are extracted; events-metadata generation: given the events index, when npm run events-metadata runs, then it succeeds with no missing file
  - Exit: Gates green; `grep -rE "video-url|push-history-state|request-current-navigation|highlight-navigation" src` finds nothing outside generated history.
- **3.5 Linear continuation across timelines (autoNext replacement)**: An integration test and README text for the pattern that replaces autoNext: a short timeline action at the end of timeline one runs navigateToRoute {routeName, cause: 'playback'}. Verify with RafPositionSource under fake timers that playback continues on timeline two at the route, that the hash is replaced (no new entry), and that a looping timeline is not affected.
  - Files: src/test/integration/route-deep-link.spec.ts, README.md
  - Tests: route-deep-link.spec.ts: given a continuation action at 59.9 s on intro, when intro plays to its end, then finale plays from the summary route and history.length is unchanged; route-deep-link.spec.ts: given the continuation fires while the user navigates elsewhere, when both settle, then the later call wins
  - Exit: Gates green; README documents the pattern.

#### Phase 4: Documentation, release readiness and Eligian hand-off

Goal: The feature is documented, its real-browser behaviour checked by hand, published types verified, and Eligian has a precise migration list.

Estimate: 1 day for one developer with an AI assistant

- **4.1 Final docs and release checks**: Complete the README routing section (menu, operation, lint E330, fluent API, causes, migration). Finish the CHANGELOG 4.5.0 Breaking and Added lists (all removals in the migration table, the new built-in operation name navigateToRoute, the dropped built-in controller name RoutingController). In CLAUDE.md, update the controller list, the event list, 'RequestVideoUriInterceptor is an example interceptor' (removed), the adapters list (RouteUrlAdapter), the engine API and the lint codes. Regenerate the operation and controller READMEs and run typedoc locally. Run build, check:types, test:published and the coverage report.
  - Files: README.md, CHANGELOG.md, CLAUDE.md, src/operation/README.md, src/controllers/README.md
  - Tests: operations-readme.spec.ts and the controllers README spec stay green; npm run check:types: given the built declarations, when type-checked under NodeNext, Bundler and Node10, then the route types are self-contained in the DOM-free entries
  - Exit: All gates, build, check:types and test:published green; no doc mentions timelineFlow or RoutingController except CHANGELOG history.
- **4.2 Manual real-browser checklist**: Write specs/009-routing/browser-checklist.md and run it once in Chrome and Firefox against a small local page: whether a hand-edited hash and an anchor click fire popstate, hashchange or both (the dedupe must give one navigation); Back/Forward across timelines; deep link into a video timeline (seekable media, Range support) with blocked autoplay; deep link into a scroll timeline with scrollRestoration auto vs manual; an iframe-embedded presentation writing its own window's hash; two engines on one page. Record the results in the file.
  - Files: specs/009-routing/browser-checklist.md
  - Tests: manual: each checklist item recorded pass or fail with the browser version
  - Exit: Every item passes or has an issue filed with a decision.
- **4.3 Eligian hand-off**: Write specs/009-routing/eligian-handoff.md with the migration section of this plan, made concrete with file:line references in F:\projects\eligius\eligian: the timelineFlow literal removal, the pin bump, the route grammar with position routes (labels resolved at compile time, because timeline actions are named timeline-action-<start>-<end>), uri vs name for mediaplayer timelines, the validators, `navigate to route`, metadata regeneration, knowledge docs (delete RoutingController.md, rewrite NavigationController.md), LANGUAGE_SPEC event list and controller table updates.
  - Files: specs/009-routing/eligian-handoff.md
  - Tests: none (document)
  - Exit: The hand-off lists every Eligian file that breaks or must change, verified by a grep in the Eligian repo.

### Risks

- H1 gap: a deep link reconciles like a seek, so actions that lie wholly before the target never run (verified at eligius-engine.ts:2138-2153; only covering actions start). A presentation that builds state with earlier, finished actions (addClass without end operations, setGlobal, broadcasts to event actions, language switches) looks different after a deep link than after playing. Mitigation: the README rule plus the open-ended action idiom, and an optional replay mode deferred (open decision).
- navigate across timelines adds a second activation policy to _switchTimeline ('ifActive'). A mistake there could change switchTimeline's always-activate behaviour that existing specs and KeyboardStepSource timeline-switch rely on. Mitigation: the public path passes the old options, and existing transport specs stay unchanged as the guard.
- The run-time branch decision matters: deciding 'seek or switch' at call time is wrong when a switchTimeline is queued ahead (dossier counter-example). The test in 1.5 must cover it.
- Video: the engine reconciles at the requested position, not the landed one (eligius-engine.ts:999-1003). A landing a few ms early can make the post-activation reconcile end the route's action, and the route would then flip back one on the first timeupdate. Mitigation: documented; a landed-position reconcile or tolerance is an open decision.
- Video autoplay: a cross-timeline navigate from a playing engine into a video can reject with NotAllowedError after the route was announced and the URL pushed. The page is then on the route, paused. That is acceptable, but it must be documented and must not leave the engine half-switched.
- Scroll: a deep link needs layout. Browser scroll restoration on reload can override the programmatic scroll at activation, so the reconcile then follows the restored offset and the deep link is lost. Mitigation: README guidance (scrollRestoration = 'manual'); the adapter does not set it (open decision).
- Real-browser popstate/hashchange ordering for hand-edited hashes and anchor clicks cannot be observed in jsdom. The dedupe by last handled name is designed for 'both fire'. Covered by the manual checklist in 4.2.
- The adapter writes the hash on route changes, so a host page that uses its own non-route hash (#section) gets it replaced once playback enters a route. That is the cost of URL ownership, and it is documented.
- Type-breaking additions to IEligiusEngine and IEngineServices: custom engines and hand-written services fail to compile. Eligian is the only consumer and builds neither, so the impact is low but recorded under Breaking.
- Removing ten event interfaces, a controller and an interceptor touches many specs and generated files (metadata, schema, READMEs). Regeneration order mistakes can leave stale generated files that typecheck locally but fail in CI. Mitigation: each phase 3 increment runs metadata, generate-schema and the README commands, and CI regenerates.
- Deadlock hazard: an operation that awaited engine.navigate() inside an init action would wait on the queue that waits for it. navigateToRoute is fire-and-forget by design, and 2.3 has a real-engine test for init actions.
- Same-position routes are rejected (not warned). A presentation that wants two names for one place (an alias) cannot have it. The alternative, letting the first win, would produce URLs that differ from the clicked name.
- A route name restricted to URL-unreserved characters rejects human-friendly names with spaces or non-ASCII. Menu text comes from label or translationKey, so the impact is small, but Eligian validators must match the same pattern.

### Open decisions

- Does a seek that the user starts (progress bar scrub, timeline-seek-request) count as navigation (push) or as playback (replace)? Recommended: replace (cause 'seek'). D3 speaks of route navigation, and pushing on every scrub would flood history.
- When the hash is empty at init, should the adapter write the initial route with replaceState? Recommended: yes, so a reload and Back land on a route and no hashless entry sits behind the first push.
- An unknown route name in a hash edited at runtime: restore the URL to currentRoute without jumping (recommended), or jump to the first route as at init?
- Route name pattern: restrict names to URL-unreserved characters /^[A-Za-z0-9][A-Za-z0-9._~-]*$/ (recommended; no encoding surprises, keeps '/' free for the D1 offset extension), or allow any string and percent-encode?
- Two routes at the same position on one timeline: error (recommended, keeps currentRoute and the URL unambiguous) or a warning where the first declared wins?
- An action route whose name matches several timeline actions on its timeline: error (recommended) or the first by start?
- navigate to the route that is already current: rewind to its start (recommended, no routeChange, no history entry) or do nothing?
- Should Eligian's existing `navigate "<Timeline>" at <time>` (request-timeline-uri, cause 'switch', replace) stay as is while a new `navigate to route` is added (recommended), or be redefined on routes?
- Is an eventbus command to navigate (for example `timeline-route-request [name]`, handled by EngineEventbusAdapter like timeline-seek-request) wanted in addition to navigateToRoute and services? Recommended: no for 4.5.0 (services are per engine; a bus command reaches every engine on a shared bus).
- Should the menu `menu` flag default to true (recommended: every route is listed unless hidden) or false (opt-in listing)?
- Video landing tolerance: reconcile after navigate at the landed source position, or keep reconciling at the requested position (current seek behaviour) and document it? Recommended: keep it as is for 4.5.0 and revisit after the browser checklist.
- Optional replay navigation (start from 0 and dispatch (0, target] like playback) for presentations that rely on state set by finished actions: deferred (recommended) or added as `navigate(name, {replay: true})` in a later minor?
- Should the adapter set `history.scrollRestoration = 'manual'` when the owning engine has a scroll timeline, or leave it to the host (recommended: leave it and document it)?
