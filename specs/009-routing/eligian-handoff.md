# Hand-off to Eligian: eligius 4.5.0 routes

This document is for a session in the Eligian repository (`F:\projects\eligius\eligian`). It is self-contained: it says what changed in eligius 4.5.0 and why, what breaks in Eligian, and which Eligian changes are suggested. The eligius repository delivers only this document; it changes no Eligian file (owner decision, 2026-12-20).

File and line references into Eligian were taken on 2026-12-20 from the working tree at commit `18c42a1` ("chore(deps): eligius 4.4.1"), which had uncommitted changes. If a line moved, search for the quoted text.

## 1. What eligius 4.5.0 adds, and why

Complex presentations need named, addressable places: a URL such as `presentation.html#/chapter-2` that opens the presentation at chapter 2 (a deep link), and browser Back and Forward between the places the user went to. 4.5.0 adds this for **linear** presentations, where what is on screen follows from the timeline position. Branching presentations (user choices or variables that must survive a deep link) are out of scope.

The fixed design decisions:

- **D1.** The URL holds the route name only (`#/chapter-2`), no seconds. A reload starts at the route.
- **D2.** Hash URLs, not path URLs: no server rewrite rules, and it works in iframes.
- **D3.** Only navigation the user starts pushes a history entry. Playback crossing into the next route, seeks, timeline switches and stop only replace the current entry, so Back does not step through every chapter that played.
- **D4.** A route lies at the start of a named timeline action, or at a fixed position on a timeline.

eligius 4.5.0 is a minor release with breaking changes (Eligian is the only consumer).

## 2. Breaking changes that affect Eligian

| Change in eligius | Where it hits Eligian | What to do |
|---|---|---|
| `timelineFlow` and `ITimelineFlow` are removed from `IEngineConfiguration` (they were an empty placeholder). The JSON schema now rejects the key. | `packages/language/src/compiler/ast-transformer.ts:324` (`timelineFlow: undefined,` in the `IEngineConfiguration` literal); `packages/language/src/compiler/__tests__/emitter.spec.ts:39`, `optimizer.spec.ts:37`, `type-checker.spec.ts:41`; the knowledge text `packages/cli/scripts/generate-knowledge.ts:1121` ("- `timelineFlow` is never emitted.") | Delete the property and the knowledge line. TypeScript reports every remaining use once the pin is bumped. |
| `IEngineServices` has two new required members, `getRoutes()` and `navigateToRoute(name, options?)`. | Hand-written services objects typed `IEngineServices`: `packages/language/src/compiler/__tests__/else-if.spec.ts:188` and `packages/language/src/compiler/__tests__/runtime-concatenation.spec.ts:68` | Add `getRoutes: unused('getRoutes'), navigateToRoute: unused('navigateToRoute'),` next to `getParameterRegistry`. |
| `IEligiusEngine` has three new required members, `routes`, `currentRoute` and `navigate(name, options?)`, and `EngineEvents` a new `routeChange` event. | Only code that implements the interface. Eligian only consumes it (`packages/cli/src/smoke/determinism.ts:21`, `scenario.ts:9`, `packages/extension/media/preview.ts:18`, the structural subset in `packages/extension/media/playhead.ts:10`), so nothing should break. | Nothing, unless a test double implements `IEligiusEngine`. |
| `navigateToRoute` is a new built-in operation name. | A host operation (extensions module) with that name is rejected by `EligiusResourceImporter` without `override`. | Regenerate the operation metadata (section 5, step 1). A program whose host module exports `navigateToRoute` must rename it. |
| The `engine-command-error` eventbus event's `command` can be `'navigate'`. | `packages/language/src/completion/metadata/timeline-events.generated.ts` (its description) | Regenerate the metadata. |
| Nine legacy eventbus events are removed, with their event interfaces and generated metadata: `request-video-url`, `before-request-video-url`, `navigate-to-video-url`, `video-complete`, `request-video-cleanup`, `request-current-video-position`, `push-history-state`, `request-current-navigation` and `highlight-navigation`. The engine never handled them. | `before-request-video-url` is the fixture event of these Eligian specs and sources: `packages/language/src/__tests__/event-validation/argument-count-validation.spec.ts:34`, `argument-type-validation.spec.ts:34`, `event-name-validation.spec.ts:44` (and the did-you-mean expectation at `:87`), `packages/language/src/__tests__/event-action-integration/event-name-completion.spec.ts:187`, `packages/language/src/completion/__tests__/event-action-skeleton.spec.ts:29`, `packages/language/src/completion/event-action-skeleton.ts:21` (doc examples); also `examples/demo.eligian:312`, its compiled fixture `packages/language/src/compiler/__tests__/__fixtures__/configs-before/examples/demo.eligian.json:855`, `LANGUAGE_SPEC.md:1672` and `:1868`/`:1896`, and the knowledge pages `packages/cli/src/mcp/knowledge/curriculum/controllers/NavigationController.md` and `RoutingController.md`. The generated `timeline-events.generated.ts` loses them on regeneration. | Re-point the fixtures to an event that still exists. `request-timeline-uri` `[uri: string, position?: number]` keeps an optional argument; `timeline-route-change` `[routeName, previousRouteName, cause]` has three arguments (the type tests then need `string \| undefined` and a string union instead of `number, number, boolean`). Remove the demo handler and the `LANGUAGE_SPEC.md` entries. |

The exact eligius pin is in `package.json:37` and `packages/cli/package.json:63` (both `"eligius": "4.4.1"`).

## 3. Routes in the configuration

`IEngineConfiguration.routes?: TRouteConfiguration[]` (optional, top level, typed and in the JSON schema):

```ts
interface IRouteConfigurationBase {
  /** URL-safe, unique: /^[A-Za-z0-9][A-Za-z0-9._~-]*$/ */
  name: string;
  /** The uri of the timeline the route lies on. */
  timelineUri: string;
}
/** A route at the start of a named timeline action (recommended in hand-written JSON). */
interface IActionRouteConfiguration extends IRouteConfigurationBase {
  action: string;
  position?: never;
}
/** A route at a fixed position in seconds. */
interface IPositionRouteConfiguration extends IRouteConfigurationBase {
  position: number;
  action?: never;
}
type TRouteConfiguration = IActionRouteConfiguration | IPositionRouteConfiguration;

/** After resolution (engine.routes, services.getRoutes()) */
interface IResolvedRoute {
  readonly name: string;
  readonly timelineUri: string;
  readonly position: number; // an action route resolves to the action's duration.start
}
```

All these types are exported from `eligius`, `eligius/runtime`, `eligius/lint` and `eligius/configuration-api`.

Example:

```json
"routes": [
  {"name": "intro", "timelineUri": "main", "position": 0},
  {"name": "chapter-2", "timelineUri": "main", "action": "ChapterTwo"},
  {"name": "appendix", "timelineUri": "extra", "position": 0}
]
```

`ConfigurationResolver` (and so `createEngine` and `lintConfiguration`, which reports the error as `E001` with the JSON path) rejects:

- `routes` that is not an array, including a `json:` or `config:` placeholder (checked before placeholders are resolved);
- a route that is not an object;
- a name that is not a string or does not match `/^[A-Za-z0-9][A-Za-z0-9._~-]*$/` (no spaces, no `/`, no `:`, no percent-encoding);
- a duplicate name;
- a `timelineUri` that names no timeline (with a "did you mean" hint);
- a route with both or neither of `action` and `position`;
- an `action` that names no timeline action on that timeline, names more than one (ambiguous), or names a zero-length action (`start === end`; a seek never starts it). An open end (`-1`) is allowed;
- a `position` that is not a finite number >= 0;
- a resolved position past the `duration` of a timeline that is not `mediaplayer` (mediaplayer timelines are checked at run time by `navigate`, because the media duration is only known then);
- two routes at the same position on one timeline.

Messages look like `Invalid configuration at routes[1].action: ...`.

The **first route is the home route**: an unknown name or an empty hash in the URL leads there.

## 4. Engine, factory and operation API

### Engine

```ts
engine.routes;       // readonly IResolvedRoute[], declaration order, available before init()
engine.currentRoute; // route of the current timeline with the greatest position <= position, or undefined

engine.on('routeChange', (route, previous, cause, history) => {});
// cause:   'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop'   (TRouteChangeCause)
// history: 'push' | 'replace' | 'none'                                     (TRouteHistoryMode)

await engine.navigate('chapter-2');                    // history 'push' (default)
await engine.navigate('chapter-2', {history: 'none'}); // INavigateOptions
```

| `cause` | When | `history` |
|---|---|---|
| `init` | `init()` completed, before `initialized` | `none` |
| `navigate` | `engine.navigate()`, the `navigateToRoute` operation, the URL integration | the option, default `push` |
| `playback` | position moved while playing, after `time` (also loop wraps and the exact pause position) | `replace` |
| `seek` | `seek()`, `timeline-seek-request` (Eligian's `seek` verb) | `replace` |
| `switch` | `switchTimeline()`, `request-timeline-uri` (Eligian's current `navigate` verb) | `replace` |
| `stop` | `stop()` | `replace` |

`routeChange` fires only when the route changes. `navigate(name)`:

- is one transport command (queued like `seek()`); a later `navigate` or `seek` supersedes one that has not run;
- on the current timeline it is a seek (`seekStart`, `routeChange`, `seekComplete`, `time`);
- on another timeline it is a switch; it **never starts the engine**, and the play state taken when it is called decides (deep links never autoplay): a stopped engine stays stopped, a paused engine is left `'stopped'` on the new timeline (its source is not activated; a paused engine navigating on its own timeline stays paused), a playing one plays on from the route. A blocked video `play()` (`NotAllowedError`) rejects after the route was reached;
- to the current route it rewinds to the route start without a `routeChange`;
- rejects before `init()`, for an unknown name (did-you-mean), for a route past its source's duration, and for a position other than 0 on a source that cannot seek;
- must **never be awaited from an operation or init action** (transport queue deadlock). Configuration uses the `navigateToRoute` operation instead.

`seek()`, `switchTimeline()` and `request-timeline-uri` are unchanged; `switchTimeline` still always starts the new timeline.

### Factory option `routeHistory`

```ts
const factory = new EngineFactory(importer, window, {
  routeHistory: true, // or {prefix: '#!/'}; default off
});
const {engine} = factory.createEngine(config);
await engine.init();  // a #/chapter-2 in the URL is applied here: after the init actions, paused
await engine.start(); // plays from the route
```

With it, each engine gets a `RouteHistoryAdapter` on the factory window (exported, `IRouteHistoryOptions {prefix?}`, prefix default `'#/'`). It:

- writes what each `routeChange` asks: `push` → `history.pushState`, `replace` → `history.replaceState` (coalesced: at most one per 250 ms, latest wins), `none` or no route → nothing; nothing when the hash already shows the route;
- on `initialized` reads the hash: a known name navigates there with `{history: 'none'}` (the next transport command, so `engine.init().then(() => engine.start())` lands on the route and then plays); an unknown name warns once, replaces the URL with the home route and navigates there; an empty hash is replaced with the current route's hash; a hash without the prefix (a page anchor) is left alone;
- after `initialized` follows Back, Forward, edited hashes and clicked `<a href="#/name">` anchors (popstate/hashchange) with `{history: 'none'}`: a known name navigates there (also the current route: it rewinds), an empty hash goes home, an unknown name warns and the URL is put back, a page anchor is ignored;
- one engine per window owns the URL; a second one with `routeHistory` warns once and stays inert. An engine without routes leaves the URL alone. `destroy()` disconnects it and leaves the URL as it is.

### Services and the `navigateToRoute` operation

`services.getRoutes()` and `services.navigateToRoute(name, options?)` (fire-and-forget; throws synchronously for an unknown name; a later rejection is logged and broadcast as `engine-command-error` `['navigate', error]`).

Operation `navigateToRoute`, category Action, operation data `{routeName: string}` (`@type=ParameterType:string`, `@required`, `@erased`):

```json
{"systemName": "navigateToRoute", "operationData": {"routeName": "appendix"}}
```

- It starts the navigation and returns at once (no deadlock from init actions).
- It reports `replace` when the engine itself started the run (the operation scope's `automatic`): a **timeline action**, an **init action**, or an **event action on a playback event** (`timeline-complete`, `timeline-route-change`, `timeline-time`, `timeline-firstframe`, `timeline-restart`, `timeline-current-timeline-change`, with or without a topic), and any action those run through `startAction`/`endAction`. Everywhere else (actions run by a `DOMEventListenerController`, i.e. Eligian interactions, a `KeyboardController`, event actions on other events) it reports `push`. There is no configuration field for the history mode. `on event "timeline-complete"` + `navigateToRoute` to the next chapter is the documented way to chain chapters: each one replaces the entry. `navigateToRoute` must run before any asynchronous operation of that action (a fade-out with `animateWithClass`, a `wait`), or the next chapter is reached but stays stopped. Only those engine event names count as playback: an event action on a custom event, also one a timeline action broadcasts, pushes. Two `timeline-route-change` actions navigating to each other's routes loop forever, and so does one on `timeline-time`.
- An unknown route name throws `navigateToRoute: cannot navigate to route '<name>'. ...` with a did-you-mean hint.
- In a timeline action it runs again on every seek or deep link into the action's range, so it navigates again (in end operations: whenever one leaves the range); in an init action it competes with the deep link. eligius reports these as lint warning W331, also in an action they request by a literal name and in an event action on an event they broadcast with a literal name. W331 also covers event actions on `timeline-time`, `timeline-route-change`, `timeline-current-timeline-change` and `timeline-firstframe`, which run on every seek or deep link. Event actions on `timeline-complete`, `timeline-restart` and other events are not reported. A lookup action run through `startAction`/`endAction` replaces or pushes like the action that started the chain.

### Authoring rule for deep links (important for generated presentations)

A jump (deep link, `navigate`, Back, Forward) is a seek: the engine ends the active actions that do not cover the target and starts every action that covers it (open-ended ones included). It does **not** replay what happened before the target: DOM state set by actions that already ended, globals, variables, earlier broadcasts to event actions, `animateParameter` end values, language switches. What a route needs on screen must live in actions that cover the route position, or in open-ended actions.

## 5. Suggested Eligian changes

These are suggestions from the eligius roadmap (`specs/009-routing/roadmap.md`, section "Eligian hand-off"); the Eligian session decides the final shape.

### Step 1: pin bump and breaking fixes

1. Bump `"eligius": "4.4.1"` to `"4.5.0"` in `package.json:37` and `packages/cli/package.json:63`, and reinstall.
2. Remove `timelineFlow: undefined,` from `packages/language/src/compiler/ast-transformer.ts:324` and the three compiler specs (section 2), and the line `'- \`timelineFlow\` is never emitted.',` from `packages/cli/scripts/generate-knowledge.ts:1121`.
3. Add `getRoutes` and `navigateToRoute` to the services doubles in `else-if.spec.ts:188` and `runtime-concatenation.spec.ts:68`.
4. Regenerate: `pnpm run generate` in `packages/language` (`generate:metadata` refreshes `src/completion/metadata/operations.generated.ts`, `controllers.generated.ts` and `timeline-events.generated.ts`; `generate:registry` refreshes `src/compiler/operations/registry.generated.ts`, which gains `navigateToRoute`). Then the generated knowledge.

### Step 2: a `route` program element (position routes)

Eligian names its timeline actions `timeline-action-<start>-<end>` (`packages/language/src/compiler/transformers/timeline-transformer.ts:938`), so an eligius **action** route would point at a generated name. Emit **position** routes with compile-time resolved times instead.

- Grammar: `ProgramElement` is at `packages/language/src/eligian.langium:78-79` (`EventActionDefinition | ActionDefinition | Timeline | VariableDeclaration | InitBlock`). Add a `RouteDefinition`, for example:

  ```eligian
  route "chapter-2" in "Main" at intro.end
  route "appendix" in "Extra" at 0s
  ```

  Make `route` a contextual keyword like `init` (the keyword list is around `eligian.langium:1015`).
- Times: resolve the `at` expression at compile time with the labels of the target timeline (labels of `at … as intro` events, collected in `timeline-transformer.ts:86-147`; `resolveTimelineTimes` in `packages/language/src/compiler/transformers/time-resolver.ts:116` and `transformTimeExpression` in `time-transformer.ts:43` do this for the `navigate … at` positions already, see `interactionLabelTimes` in `navigate-operations.ts`).
- `timelineUri`: use `timelineUri(timeline)` from `packages/language/src/compiler/transformers/navigate-operations.ts:130-132` (the name for `raf` timelines, the media source for media timelines), as `timeline-transformer.ts:192` does.
- Emit `routes` in the `IEngineConfiguration` literal of `ast-transformer.ts:311-326` (declaration order matters: the first route is the home route). Leave `routes` out when there are none.
- Validators (new codes in `packages/language/src/validators/codes.ts`, registered like `NavigateValidator` in `packages/language/src/eligian-validator.ts:13,72,86`; keep `diagnostic-code-registry.spec.ts` green): the name pattern `/^[A-Za-z0-9][A-Za-z0-9._~-]*$/`, duplicate names, unknown timeline (did-you-mean), a time past the timeline duration (not for media timelines), and two routes at the same time on one timeline. eligius rejects all of these too, but Eligian can report them at the source location.

### Step 3: a `navigate to route "x"` interaction verb

Today `on click "#sel" navigate "Timeline" (at t)?` (grammar `eligian.langium:541-547`) compiles to a `DOMEventListenerController` plus a synthetic action that broadcasts `request-timeline-uri [uri, position]` (`buildNavTargetAction`, `navigate-operations.ts:327-348`). In 4.5.0 that is a `switch` with history `replace`: it moves the URL but **creates no Back entry** (owner decision 1).

Add a verb that emits the operation instead, for example `on click "#next" navigate to route "chapter-2"`:

- the call site (`packages/language/src/compiler/transformers/operation-transformer.ts:405-417`) and the central generator (`ast-transformer.ts:205-230`) share the synthetic action name through `interactionActionName` (`navigate-operations.ts:184-191`); add a route variant (for example `__route__<name>`);
- the synthetic action's start operation is `{systemName: 'navigateToRoute', operationData: {routeName: '<name>'}}`. Because the action runs from a `DOMEventListenerController`, it pushes a history entry;
- `routeName` has `ParameterType:string`, which `isTypeSingleCompatible` (`packages/language/src/compiler/operations/validation/parameter-types.ts:110-118`) already accepts, so a direct call `navigateToRoute("chapter-2")` in an action also type-checks after the metadata regeneration;
- validate the route name against the program's routes (unknown name with did-you-mean), like `NavigateValidator.checkNavigateTarget` (`packages/language/src/validators/navigate-validator.ts:40-59`) does for timelines.

The existing `navigate "<Timeline>"` keeps working unchanged. Whether it should become `navigate to route` when a route lies at that timeline and position is an Eligian decision.

### Step 4: the bundler opts in

`packages/cli/src/bundler/runtime-bundler.ts:251` creates `new EngineFactory(createBundleImporter(), window)` without options. Pass `{routeHistory: true}` when `CONFIG.routes` is non-empty. Its `engine.init().then(() => engine.start())` (`runtime-bundler.ts:254`) is supported: the deep link is queued before `start()`, so a bundle opened at `#/chapter-2` lands there and then plays from it (for a video timeline the browser may still block autoplay, as today). `navigateToRoute` reaches the bundle's `createImporter` operations like any other used operation (the `allOperations` list); check that the collector picks it up from synthetic actions.

Do not enable `routeHistory` in the VS Code preview (`packages/extension/media/preview.ts:131`, a webview) or in the smoke runner (`packages/cli/src/smoke/smoke-runner.ts:247`) unless a test needs it: only one engine per window may own the URL, and a webview URL is not a user-facing address.

### Step 5: documentation and knowledge

- `LANGUAGE_SPEC.md`: the route element, and the new verb in the interactions section (the verb table is around `LANGUAGE_SPEC.md:2083`).
- A curriculum page "routes and deep links" in `packages/cli/src/mcp/knowledge/curriculum/` (next to `runtime-engine-lifecycle.md`), with the authoring rule of section 4 and the history semantics of section 4 (`push` only for user navigation).
- `generate-knowledge.ts`: describe `routes` in the compiled configuration section (where the `timelineFlow` line was).

### Later (eligius phases 2 and 3; not in 4.5.0)

- Phase 2 (planned): an eligius eventbus event `timeline-route-change` `[routeName, previousRouteName, cause]` (so `on event "timeline-route-change"` event actions can react), lint codes E330 (unknown literal `routeName`) and W331 (`navigateToRoute` in a timeline or init action), and fluent `addRoute`/`removeRoute`/`getRoute`. Regenerate the Eligian metadata when it ships.
- Phase 3 (implemented in 4.5.0 on the owner's request, 2026-12-20): `NavigationController` renders its menu from routes, and `RoutingController`, `RequestVideoUriInterceptor`, `before-request-timeline-uri` and nine legacy video-url/navigation events are removed. The Eligian specs that use `before-request-video-url` as a fixture are listed in section 2; also delete `packages/cli/src/mcp/knowledge/curriculum/controllers/RoutingController.md` and rewrite `NavigationController.md`.

With phase 3, `NavigationController` no longer reads or writes the URL itself (it navigates through `navigateToRoute`), so it combines with `routeHistory`; `RoutingController` no longer exists.

## 6. Checks for the Eligian session

- `pnpm` build, tests and typecheck green after step 1 alone (the pin bump is safe without any route feature).
- A compiled program with routes passes `eligius/lint` with no `E001`.
- A bundle opened at `#/<route>` lands on the route; Back and Forward between `navigate to route` clicks work; playback does not add history entries.
