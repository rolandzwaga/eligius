# 009 research dossier

Written by three Sonnet code readers on 2026-12-20 (routing workflow, design mode). Citations are file:line at commit 83b5d770.

## Existing navigation and routing code (NavigationController, RoutingController, navigation json, legacy video-url events, request-timeline-uri path) and its dependents, including Eligian

**Summary**

Today's "routing" is two sibling controllers sharing one untyped JSON format ({navigationData: [...], roots: [...]}, built by src/controllers/helper/navigation-data.ts). NavigationController renders a nested menu (anchors with href #/<id>, click and Space activation, aria-current, current-menu-item class, translated labels through internal LabelControllers), tracks an "active navigation point", honours autoNext and follows timeline-current-timeline-change. RoutingController syncs window.history with entries (#/<id>/<seconds> URLs, 3 s rewind, pushState/replaceState, popstate). Both reach the engine only through eventbus events: request-timeline-uri [uri, position] for entries with a timelineUri (handled by EngineEventbusAdapter, src/adapters/engine-eventbus-adapter.ts:167-175, which calls engine.switchTimeline(uri, position)), and the deprecated request-video-url family for entries without one, which NOTHING in the engine handles (dead). The two controllers cooperate through three more events: request-current-navigation (callback pattern, NavigationController answers), push-history-state (NavigationController broadcasts after a menu navigation, RoutingController pushes) and before-request-timeline-uri (broadcast by RequestVideoUriInterceptor, registered per engine in engine-factory.ts:265-269; RoutingController saves the current entry on it).

Gaps relative to the routing feature: (1) no engine API navigates within a timeline: switchTimeline to the CURRENT timeline is a silent no-op (_switchTimeline returns early when _currentTimelineUri equals the target, src/eligius-engine.ts ~1098-1103, documented at ~1058), so request-timeline-uri for the current timeline ignores the position; seek is reachable on the bus only through timeline-seek-request (position only). (2) Entry ids are unrelated to actions; URL positions are seconds. (3) RoutingController is self-declared work in progress and Eligian's knowledge base marks it do-not-use. (4) The only typed placeholder is timelineFlow?: ITimelineFlow (Record<string, never>), copied by the resolver and listed as a known key by the linter, otherwise unused.

Eligian EXISTS locally at F:\projects\eligius\eligian (pnpm monorepo: packages/language, cli, extension, shared-utils; pins eligius 4.4.0 exactly in package.json:37 and packages/cli/package.json:63). It does not emit NavigationController or RoutingController itself: they are only reachable as ordinary user-written controller calls (addController("NavigationController", {navigationData, roots})). Its own navigation sugar is the interaction statement `on click "#sel" navigate "<Timeline>" (at <time>)?` (eligian.langium:531-537), compiled by packages/language/src/compiler/transformers/navigate-operations.ts and ast-transformer.ts:197-226 into a DOMEventListenerController plus a synthetic action broadcasting request-timeline-uri [uri, position]. Eligian writes timelineFlow: undefined into every compiled config (ast-transformer.ts:319). It has no routes grammar yet.

### Findings

#### NavigationController: what it does, in order

**Detail**

src/controllers/navigation-controller.ts. Data: {selectedElement (@dependency), json (@required)}; configurationKeys=['json'] (l.51-53). init (l.74-93): copies operationData, builds lookups via buildNavigationData, builds _navByTimelineUri (first entry per timelineUri wins). attach (l.95-129): returns silently without a container; beginAttach; listens to navigate-to-video-url (legacy), highlight-navigation, request-current-navigation, video-complete (legacy), timeline-complete, timeline-current-timeline-change; then _buildHtml (ul/li/a; only entries with truthy `visible` are rendered, l.234; cycle guard via ancestors set) and _initHistory. Each anchor: href=#/<id>, id=nav_<videoUrlIndex>, label through a LabelController created with services.createInstance('LabelController') (l.368-385) that is tracked before attach so detach releases it. Activation (l.268-279): click (preventDefault) and keydown Space/Spacebar; Enter works natively through the anchor href. _navigateTo (l.300-307): highlight, requestNavigation (broadcast), set activeNavigationPoint, then broadcast push-history-state with title from request-translation (l.198-218). _initHistory (l.136-145): reads the first hash segment, active point = that entry, else the entry with videoUrlIndex 0, and highlights it; it does NOT request anything (only highlights). detach (l.178-196): detaches label controllers, removes the ul (jQuery unbinds handlers), clears maps, nulls eventbus/services.

**Implication**

Worth keeping: aria-current='page' and current-menu-item highlight, anchor href semantics + Space handler, nested rendering with cycle guard, tracked label controllers, idempotent detach. A rebuilt menu from `routes` should reuse these but key on route name instead of videoUrlIndex (the nav_<videoUrlIndex> anchor id and the highlight-navigation index event go away). The 'active point' should come from engine.currentRoute / routeChange, not from the controller's own bookkeeping.

#### NavigationController autoNext and timeline following

**Detail**

_handleTimelineComplete (l.342-354): only acts when the active entry has timelineUri, autoNext and next; it asks timeline-request-current-timeline (request) and returns when the engine's current timeline differs from the entry's (guards stale/other timelines); then _navigateTo(nav.next), which also pushes a history entry. Legacy _handleVideoComplete (l.328-335) does the same for video-complete by index, else broadcasts request-video-cleanup. _handleTimelineChange (l.360-366) makes the entry whose timelineUri equals the new timeline active and highlights it, regardless of who requested the switch (first entry with that uri wins; entries sharing one timeline cannot be told apart). `next` is entry order unless nextId (buildNavigationData l.61-64).

**Implication**

autoNext is the only 'linear chain across timelines' feature. In a routes model it becomes either 'timeline-complete goes to the first route of the next timeline' (a per-route/per-timeline flag) or is dropped. Note it pushes history on autoNext, which contradicts decision D3 (playback must replace, not push); a new design must route this through the replace path. Same-timeline route highlight cannot come from timeline-current-timeline-change; it needs the new routeChange event.

#### RoutingController: what it does, in order

**Detail**

src/controllers/routing-controller.ts. Data {json (@required)}. Doc says 'work in progress, do not use this yet please' (l.35, copied into metadata/routing-controller.ts and the controllers README). attach (l.70-114): beginAttach; listens to before-request-video-url, before-request-timeline-uri, push-history-state; installs ONE popstate listener with window.addEventListener on the GLOBAL window (l.88-94; not the factory's window); reads hash segment 0 as nav id: if present, _findNavigation (unknown id or missing falls back to first entry) and requests it as a history request; otherwise replaceState({navigationId: first.id}, '', '#/'+id) so first Back leaves the page. NOTE: with an unknown id the fallback requests the FIRST entry even though the hash had content. Popstate (l.122-142): null state (hash edited, in-page link) re-reads the URL; state with string navigationId uses it; any other state object is ignored (host page's); then broadcasts highlight-navigation[nav.videoUrlIndex] and _requestFromHistory. _requestFromHistory sets _isHistoryRequest (try/finally) around requestNavigation so the before-request-timeline-uri handler does not save. _pushState (l.233-253): ignores states whose navigationData.visible is falsy; position from state or request-current-timeline-position minus REWIND_SECONDS=3 (clamped to 0) or the legacy request-current-video-position callback; if history.state.navigationId equals the id then replaceState else pushState; also sets document.title = state.title. detach: super.detach, removes popstate listener, nulls eventbus.

**Implication**

Nothing here should be copied except the lessons: add/remove popstate on the factory window, tag the initial entry with replaceState, ignore foreign state objects (history.state owned by the host page), try/finally around self-initiated navigations, and replace-vs-push by comparing ids. Do NOT keep the rewind or seconds-in-URL (D1). The synchronous _isHistoryRequest flag only works because broadcast and interceptors are synchronous; navigate() is async through the transport queue, so a new adapter must suppress pushes with an explicit flag/origin on the navigation, not a try/finally around a broadcast.

#### Event choreography of one menu click with both controllers attached (ordering)

**Detail**

NavigationController._navigateTo: (1) _highlightNav(new); (2) requestNavigation broadcasts request-timeline-uri; the engine's interceptor (engine-factory.ts:265) synchronously broadcasts before-request-timeline-uri first; RoutingController._handleBeforeRequestTimelineUri then calls _saveCurrentNavigation: broadcast request-current-navigation -> NavigationController answers with the OLD activeNavigationPoint (still old, it is set after the broadcast, l.305) -> _pushState(old, position -1 -> engine position minus 3) which replaces if history.state already has that id else pushes; (3) the adapter calls engine.switchTimeline (async, errors surface as engine-command-error); (4) activeNavigationPoint = new; (5) push-history-state broadcast -> RoutingController pushes #/<newId>/<position>, sets document.title. Verified by NavigationController.engine.spec.ts:133-151 (hash becomes #/nav2/0, history.state {navigationId:'nav2', position:0}, exactly one pushState). The interceptor fires for EVERY request-timeline-uri (also KeyboardStepSource timeline-switch? no: the engine switches directly; only bus requests), so any other component requesting a timeline also triggers a save.

**Implication**

A history entry is pushed even if the engine rejects the switch (unknown timeline, video load failure); there is no success check. The new adapter should push only after navigate() resolves, or push first and roll back, and must key off the engine routeChange/navigation result rather than the request event.

#### Legacy / dead video-url path (every item the engine ignores)

**Detail**

Events handled by nothing in src: request-video-url, before-request-video-url, navigate-to-video-url, video-complete, request-video-cleanup, request-current-video-position (all @deprecated in src/eventbus/events/*, CHANGELOG.md:303 already lists them as legacy, 'the engine does not handle them'). Used only by NavigationController (_handleNavigateVideoUrl l.281-294, _handleVideoComplete, attach listeners l.104-125), RoutingController (before-request-video-url handler l.188-196, legacy position callback l.272-278) and navigation-data.ts requestNavigation fallback branches (l.104-114). Not dead: push-history-state, request-current-navigation, highlight-navigation (used only by these two controllers, but not marked deprecated), request-timeline-uri, before-request-timeline-uri (interceptor), timeline-current-timeline-change, timeline-request-current-timeline, request-current-timeline-position (all engine/adapter backed).

**Implication**

Remove with the controllers: the six video-url events (event files, events/index.ts, generated events/types.ts and metadata/ via npm run events-metadata), the three Navigation-only coordination events (push-history-state, request-current-navigation, highlight-navigation) unless the new design reuses them, and navigate-to-video-url. Keep request-timeline-uri/before-request-timeline-uri (the interceptor and its spec) unless the design replaces them; Eligian's navigate verb compiles to request-timeline-uri, so it must keep working or Eligian must change in the same release.

#### Engine and factory wiring that handles request-timeline-uri

**Detail**

EngineEventbusAdapter (src/adapters/engine-eventbus-adapter.ts) is the ONLY place bus commands reach the engine (l.136-193): request-timeline-uri (uri, position=0) -> _handleRejection('switchTimeline', engine.switchTimeline(uri, position)); a rejection is console.error'd and broadcast as engine-command-error [command, error]. State queries via onRequest: request-current-timeline-position, timeline-duration-request, timeline-container-request, timeline-request-current-timeline. Engine event timelineChange is forwarded as timeline-current-timeline-change (l.94-96). No adapter for routes exists; EngineFactory builds adapters at engine-factory.ts ~290-304: [EngineEventbusAdapter, LocaleEventbusAdapter, EngineInputAdapter], connected together, and engineInstance.on('destroyed') disconnects the input adapter immediately and calls releaseEngine (which disconnects all adapters) in a microtask. EngineInputAdapter gets this._windowRef (the factory's window) and {playToggleHotkey, ...options.input}. Interceptor: RequestVideoUriInterceptor registered per engine and removed through addEngineRemover (engine-factory.ts:265-269); exported from src/eventbus/index.ts:5; its spec src/test/unit/eventbus/request-video-uri-interceptor.spec.ts.

**Implication**

Hook point for S3: a RouteHistoryAdapter in the adapters list next to engineInputAdapter, constructed with this._windowRef, with its own early disconnect in the 'destroyed' handler if it touches window listeners. The adapter runs after init() only if it waits for it (adapters connect inside createEngine, before engine.init()); initial-URL handling must be triggered after init actions, not at connect().

#### Engine switchTimeline semantics that matter for navigation

**Detail**

src/eligius-engine.ts:1051-1200. Switching to the current timeline does nothing (early return in _switchTimeline), position ignored. Unknown uri rejects with a did-you-mean error (l.~1088, _unknownTimelineError). Not initialised rejects. It seeks only when position > 0 and the new source isSeekable; at position 0 it leaves the new source at source.getPosition() (not an explicit rewind). Order: prepare provider, deactivate previous, end active actions of the old timeline, set current uri, seek source, emit timelineChange, request 'switch' frame, then _reconcileActions(uri, target) (starts actions covering the target), then source.activate(). Position is clamped to the duration. Concurrent calls queue through _schedule.

**Implication**

navigate(route) cannot be 'switchTimeline then seek' blindly: for the same timeline use seek only; for another timeline pass the route position to switchTimeline (which seeks inside) and do NOT also seek afterwards. Returning to the first position of a timeline via switchTimeline(uri, 0) of another timeline leaves the source at its own getPosition(), which may not be 0 if it was left mid-way: a design must define the route-at-0 behaviour. timelineChange fires BEFORE actions reconcile, so a routeChange derived from timelineChange would see the old action state.

#### Configuration surface that exists today

**Detail**

src/configuration/types.ts:96-97 IEngineConfiguration.timelineFlow?: ITimelineFlow with comment 'for navigation between timelines'; l.114 same on IResolvedEngineConfiguration; l.129-134 type ITimelineFlow = Record<string, never> ('Currently a placeholder'). References to remove: configuration-resolver.ts:171 (timelineFlow: deepCopy(configuration.timelineFlow)), src/lint/lint-configuration.ts:145 (allowed top-level key list), jsonschema/eligius-configuration.json:71-72 and :831 (generated, regenerate), tests engine-smoke.spec.ts:96, configuration-resolver.spec.ts:64 and :1217-1233 (a test that a 'json:data' timelineFlow placeholder is resolved and copied, which would need a replacement test for routes). The linter has a closed allowlist of top-level keys, so a new `routes` key must be added there or it is reported as unknown.

**Implication**

S1 fits: replace timelineFlow with routes in types, resolver output, lint key list and schema. The resolver spec at :1217-1233 shows config: placeholders / json: values are resolved on that key today; decide whether routes may be a json: reference (then validation must run after resolution).

#### Other places that mention these controllers (removal reference list, Eligius repo)

**Detail**

Source: src/controllers/index.ts:19-26 (exports of Navigation and Routing controllers and their data types), src/controllers/metadata/navigation-controller.ts and routing-controller.ts and metadata/index.ts (generated, gitignored per CLAUDE.md but present), src/controllers/README.md:18,24 (committed, regenerate), src/controllers/helper/navigation-data.ts, src/operation/add-controller-to-element.ts:124 (JSDoc example 'loadJson followed by a NavigationController and a RoutingController') plus generated src/operation/metadata/add-controller-to-element.ts and src/operation/README.md copy, src/importer/eligius-resource-importer.ts:198 (comment about NavigationController's createInstance('LabelController')), src/eventbus/index.ts:5 (interceptor export). Specs: src/test/unit/controllers/RoutingController.spec.ts (594 lines), NavigationController.spec.ts (808), NavigationController.engine.spec.ts (152, drives a real EngineFactory engine incl. a NavigationController+RoutingController test), src/test/unit/operation/add-controller-to-element.spec.ts:7-8,544-640 (loadJson -> NavigationController -> RoutingController json sharing test: needs another pair of controllers to keep proving that configurationKeys erase only configured keys), src/test/unit/performance/memory-leak-detection.spec.ts:3,5,35,251+ , src/test/unit/controllers/configuration-keys.spec.ts (iterates all built-in controllers), src/test/unit/lint/conformance.spec.ts (checks controller lists), src/test/unit/tools/code-generator/event-arg-metadata.spec.ts (uses request-video-url as example text; test depends on the event file). Event specs: src/test/unit/eventbus/request-video-uri-interceptor.spec.ts, integration/engine-factory-lifecycle.spec.ts (several before-request-timeline-uri call counts), adapters/engine-eventbus-adapter.spec.ts:164-270,580-590, eligius-engine.spec.ts:755,1338-1506 (request-timeline-uri). CHANGELOG.md mentions at lines 76, 86, 229-244, 303, 316, 321. README.md has no navigation/routing section (only 'Playlists... multi-item navigation' at l.102); CLAUDE.md lists RoutingController/NavigationController in the controller list and says built-in controller names are Breaking when added; removing a built-in name is also a breaking change to record. The keyboard-step-source 'timeline-switch' / 'chapter-navigation' hits are unrelated (marker jumps, handled by the engine).

**Implication**

Removal is mechanical but wide: ~7 spec files, generated metadata/schema/README outputs (npm run metadata, generate-schema, typedoc+generate-readmes), CHANGELOG entry (minor bump, breaking noted). Keep a controller-pair for the add-controller-to-element json-sharing test (use LabelController+another controller, or two NavigationControllers). Also the 'built-in controller names cannot be shadowed' rule means the importer's built-in name set shrinks: a host controller named RoutingController becomes legal.

#### Eligian: how it emits navigation today and what a routes block needs

**Detail**

Eligian (F:\projects\eligius\eligian, pins eligius 4.4.0) emits no NavigationController/RoutingController. Grep hits are: user-facing knowledge docs (packages/cli/src/mcp/knowledge/curriculum/controllers/NavigationController.md status recommended, RoutingController.md status do-not-use, map-*.md, presentation-patterns.md, runtime-*.md), generated metadata (packages/language/src/completion/metadata/controllers.generated.ts:205,252, timeline-events.generated.ts, operations.generated.ts, compiler/operations/registry.generated.ts), LANGUAGE_SPEC.md (l.1596-1598, 1810-1833 event lists, 1942, 2543-2545 controller table, 2072-2123 navigate), generate-knowledge.ts and mcp-*.spec.ts fixtures, evals transcripts. The compiler path: eligian.langium:531-537 InteractionStatement verb navigate target=STRING ('at' position=TimeExpression)?; navigate-operations.ts expands to selectElement + getControllerInstance('DOMEventListenerController') + addControllerToElement + a synthetic action broadcasting request-timeline-uri [timeline uri (= timeline name), position]; positions are compile-time constants, including labels of the target timeline (`at beat.start`). ast-transformer.ts:319 builds IEngineConfiguration with timelineFlow: undefined; same literal in compiler/__tests__/emitter.spec.ts:39, optimizer.spec.ts:37, type-checker.spec.ts:41. Program structure: ProgramElement = EventActionDefinition | ActionDefinition | Timeline | VariableDeclaration (eligian.langium:75-79); timeline events `at 0s..5s as <name> ...` carry an optional label (TimedEvent, l.647-650) and sequence items `for 5s as intro` carry labels (l.~686) used for intro.start/intro.end time references. Timeline lifecycle blocks (on enter/on leave) compile to ONE open-ended timeline action starting at 0 that is not counted in the duration (l.600-615).

**Implication**

A declarative route block would be a new ProgramElement, for example `route "chapter-2" at <timeline>.<label>` or `route "x" in "Timeline" at 5s`; it needs: timeline names (already the uri), action names from `as` labels (CHECK that the label is emitted as the Eligius action `name`; compile-time label times are resolved to numbers, so for D4 'action' targets Eligian must emit the action name, not the time), duplicate-name and unknown-target validators (the existing navigate validator is the template), and a lifecycle caveat: the on-enter action (start 0) exists on every timeline and would be the natural 'start of timeline' action. Eligian also needs `navigate` to a route (verb extension or `navigate "Timeline"` staying as is) and a way to switch routes: today's navigate emits request-timeline-uri, which is a no-op on the same timeline. Eligian keeps working unchanged if request-timeline-uri stays; it breaks only by the timelineFlow literal and removed controller metadata. Update its eligius pin and regenerate its generated metadata in the same change window.

#### Test patterns to reuse and constraints for new specs

**Detail**

NavigationController.engine.spec.ts builds a real EngineFactory engine with jsdom and a setUrl helper (replaceState-based), flushes microtasks and uses spies on window.history.pushState/engine.switchTimeline. RoutingController.spec.ts uses a real Eventbus for history entries (l.528+) and reads window.location.hash; popstate is dispatched manually (jsdom fires none). Memory-leak spec covers attach/detach cycles for both controllers. TESTING-GUIDE.md rules: vmThreads, vi.stubGlobal, createMockServices etc.

**Implication**

New adapter specs can follow NavigationController.engine.spec.ts (EngineFactory with a stub window or iframe window passed to the factory, manual PopStateEvent dispatch) and must assert that listeners are removed on destroy and that history.length does not grow during playback (D3).

### Hypothesis verdicts

H5 (mostly confirmed): inside the Eligius repo, removing RoutingController, the navigation json helper and the legacy video-url events breaks only the specs, generated files and docs listed in the removal reference finding (all fixable, none reachable by a shipped consumer except Eligian). Eligian never emits either controller; its hard break from this change is the compile error on `timelineFlow: undefined` (ast-transformer.ts:319 and three specs) if ITimelineFlow is removed without a replacement, plus regenerated controller/event metadata and docs (LANGUAGE_SPEC.md, cli knowledge docs, MCP spec fixtures). Eligian's `navigate` keeps working as long as request-timeline-uri stays. Second half of H5 (Eligian DSL can express routes declaratively): NOT today; needs new grammar (a route ProgramElement), validators and an emitter, and a check that `as` labels become Eligius action names. H2 and H4 (partial evidence from this area): switchTimeline to the current timeline is a no-op and only seeks for position > 0 on seekable sources (eligius-engine.ts ~1098-1146), so 'navigate within the same timeline' needs a seek path and 'route at position 0 on another timeline' relies on the new source's own getPosition(). H1 and H3 are outside this area.

### Hazards

- switchTimeline to the current timeline is a silent no-op and ignores position (src/eligius-engine.ts _switchTimeline early return). A request-timeline-uri for the same timeline, which is exactly what a same-timeline route click or Eligian's navigate to the current timeline sends, does nothing. navigate() must branch: same timeline -> seek, other timeline -> switchTimeline(uri, position) and no extra seek.
- switchTimeline seeks only if position > 0 and the source is seekable; at 0 it keeps source.getPosition(). A route at position 0 on a re-entered timeline may land mid-timeline if the source remembers its position. Ordering inside the switch: timelineChange is emitted BEFORE _reconcileActions, so a handler computing currentRoute or touching history on timelineChange sees pre-reconcile state.
- RoutingController's popstate listener uses the GLOBAL window (routing-controller.ts:88-94,181-183) and reads window.location.href, violating the iframe/several-windows rule; the new adapter must use EngineFactory's window reference (this._windowRef, as EngineInputAdapter does) for location, history and popstate.
- Pushing history before knowing the navigation succeeded: today a click pushes an entry even when switchTimeline rejects (error only surfaces later as engine-command-error). D3-compliant design must push only after the transport command resolves (or roll back), and playback-driven route changes must use replaceState only; NavigationController's autoNext currently pushes history (via _navigateTo) which violates D3.
- RoutingController suppresses its own saves with a synchronous _isHistoryRequest flag around a broadcast (routing-controller.ts:148-158). That only works because eventbus broadcast and interceptors are synchronous; engine.navigate() is queued and async, so the same trick will not work for the new adapter.
- The before-request-timeline-uri interceptor fires on EVERY request-timeline-uri bus broadcast, including those from Eligian's navigate actions, so removing or repurposing the interceptor changes timing for any listener; its spec and several engine-factory-lifecycle integration tests count before-request-timeline-uri calls.
- history.state belongs to the host page: RoutingController ignores popstate with a foreign state object and uses null state to mean 'hash change'. Any new popstate handler must not clobber foreign state, must preserve existing history.state when replaceState-ing the first entry if possible, and only own entries it tagged. With several engines per window only one may own the URL (S3), and popstate listeners must be removed on destroy in the factory's 'destroyed' path (disconnect happens in a microtask for the generic release, but the input adapter is disconnected synchronously, copy that for a window listener).
- Unknown route in the hash: RoutingController silently requests the FIRST entry even when the hash named something else, and NavigationController _initHistory silently highlights videoUrlIndex 0; neither warns. S3 says one warning plus first route; make sure initial navigation does not also push a history entry (RoutingController tags the first entry with replaceState so Back leaves the page).
- NavigationController's menu behaviours that are easy to lose: Space activation (links do not handle it natively), preventDefault on click so the anchor href does not itself change the hash and trigger popstate/hashchange navigation (an href of #/<id> that is NOT prevented would create a hash entry and, with a popstate listener, a second navigation), Enter via native anchor click, aria-current only on the one highlighted anchor, hidden entries (visible falsy) not rendered and not pushed, label controllers released on detach even after a failed attach.
- addControllerToElement erases configurationKeys ('json') after attach only for keys the configuration set; the add-controller-to-element.spec json-sharing test depends on NavigationController+RoutingController existing as a pair, so removing them requires rewriting that test, not just deleting it.
- Generated and committed outputs must be regenerated, not hand-edited: src/controllers/metadata/*, src/eventbus/events/types.ts and metadata/, jsonschema/eligius-configuration.json, src/controllers/README.md and src/operation/README.md (the add-controller-to-element doc comment mentions both controllers), and in Eligian the *.generated.ts metadata and knowledge docs.
- Entry ids are used as URL segments and as object keys (navLookup is a plain object guarded with Object.hasOwn; an id such as __proto__ or constructor is a hazard). Route names in the new design appear in URLs and need encodeURIComponent/decodeURIComponent and the same own-property guard (and lint/resolver rejection of __proto__).

### Open questions

- Does Eligian emit the `as <label>` of a timed event as the Eligius action `name` in the compiled JSON, and are names unique across a timeline? A route that targets an action by name (D4) depends on this; check packages/language/src/compiler/transformers/timeline-transformer.ts and a compiled fixture (e.g. packages/language/src/compiler/__tests__/__fixtures__/configs-before/examples/eligian-tour/tour.eligian.json).
- Should autoNext survive (a route/timeline flag that navigates to the next route when a timeline completes) or be dropped? Today it is the only cross-timeline linear chaining and pushes history; under D3 it must replace.
- Does the menu (S4) keep the nested children / roots / nextId structure, or become a flat list of routes with a showInMenu flag? The existing nested rendering and cycle guard are only needed if nesting is kept.
- Are the surviving events push-history-state, request-current-navigation and highlight-navigation reused by the new design or removed with the controllers? Nothing outside the two controllers uses them.
- Is NavigationController's click path to go through a new navigateToRoute operation/engine.navigate or the existing request-timeline-uri bus event? Eligian's `navigate "<Timeline>" at <time>` currently relies on request-timeline-uri and is a no-op for the current timeline.
- Should RequestVideoUriInterceptor / before-request-timeline-uri stay? It is only consumed by RoutingController today (tests aside); Eligian does not listen to it as far as this research found (not exhaustively searched in Eligian examples).
- Eligian version pin: it uses an exact eligius version (4.4.0); the routing release needs a coordinated Eligian bump, a regenerated metadata set, and knowledge-doc updates; confirm how Eligian's generate-knowledge.ts treats a removed controller (it reads status from the knowledge files, so RoutingController.md must be deleted too).

## Engine jump mechanics: transport queue, seek/switch reconciliation, per-tick position path, position sources (raf, video, scroll, keyboard), eventbus adapter

**Summary**

A jump is implemented by two engine paths. seek(position) (src/eligius-engine.ts:930) reconciles the current timeline: it ends every active action whose half-open range [start,end) does not cover the target, then starts every inactive action that does (_reconcileActions :2138, coversPosition :312). switchTimeline(uri, position) (:1069/_switchTimeline :1101) deactivates the old source, ends the old timeline's active actions, activates nothing yet, seeks the new source, emits timelineChange, reconciles the new timeline at the target, and only then calls source.activate(), so it always ends up playing. Both go through one promise-chain queue (_schedule :1682). Playback itself uses a different mechanism: _onTimeHandler (:1950) -> _dispatchActionsBetween (:1994) replays EVERY start and end in (from,to] via a binary search over a per-timeline sorted schedule (upperBound :319), so playback and seek differ in what skipped actions do.

Key results. H1 is only partly true: reconcile rebuilds actions whose range covers the target (including controllers they attach), but an action whose whole range lies before the target is never started or ended, so its side effects are lost (DOM changes without end ops, globals, event-action triggers, parameter end values, language switches). H2 is true: an action starting exactly at the target is started (start is inclusive), actions ending exactly there are ended first, all actions sharing the start begin in configuration order, and a route on another timeline works through switchTimeline. Exceptions: an action already active is not restarted, and a zero-length action is never started by a seek. H3 is true: the engine already runs a binary search per tick and already allocates per tick for the eventbus broadcast, so a route lookup (with an O(1) same-segment fast path) is free; the hook points are not only _onTimeHandler, though. H4 is true with caveats per source (see findings). Navigation must be implemented as one task inside the transport queue because several things are decided at call time in the public methods and are wrong when a command is queued ahead.

Tick rates: RafPositionSource ticks every 100 ms (quantised, seek positions are exact), video reports on timeupdate (about 4 Hz), scroll per scroll event, keyboard per key press.

### Findings

#### Transport queue semantics

**Detail**

_schedule (eligius-engine.ts:1682-1698): tasks run in call order; if _transportPending===0 the task runs synchronously up to its first await, else previous.then(task). The tail settles on success AND failure, so a failed init does not block later commands (they run and no-op when there is no source). init() (:1213) creates the layout, rebuilds the lookups (_createTimelineLookup :1754), sets _currentTimelineUri to timelines[0].uri SYNCHRONOUSLY (:1227) and sets _initCalled, then schedules _initialize (:1235): await localesReady, prepare provider, set active source, await each init action's start() IN ORDER (:1309-1317), emit 'initialized' (:1318). A command called after init() (even without awaiting) runs after the init actions have finished. seek/start/stop/switch/destroy all go through it, except pause() which is synchronous.

**Implication**

navigate(name) must be a scheduled task (same queue). A deep link can safely run after init actions because anything queued after init() waits for them. Subscribe to the engine 'initialized' event (emitted inside the init task, before the init promise resolves): a navigate scheduled there is queued before any start() the host calls after awaiting init(), so the first actions at 0 never flash. If the host calls init() and start() without awaiting, start is queued first and the seek then happens while playing.

#### seek() details and silent failures

**Detail**

seek (:930-969): returns Promise.resolve(this.position) without doing anything when destroyed, position non-finite or <0, or (when a source exists at CALL time) position > that source's duration (:935). It bumps _positionToken (supersedes every earlier queued or running seek, which then resolves with the current position, emits no seekComplete and drops its pending starts), cancels pending starts, increments _pendingSeeks (frames held), then schedules _seekSourceAndReconcile (:976). That task returns undefined (silent no-op) if there is no source (before init), the token is stale, or position > duration at run time (:986). Otherwise: emit 'seekStart'(target,current,duration), _cancelPendingStarts, await _seekSource (ignores source position callbacks via _seekDepth, skips non-seekable sources entirely :1937), set _lastPosition=position, call _reconcileActions at the REQUESTED position (not the position the source ended at). The outer promise then awaits step.reconciled (until the starts have begun, not until start ops finish), and unless superseded emits 'seekComplete'(finalPosition,duration), requests a 'seek' frame, then emits 'time'(finalPosition). Never rejects for failing actions (they go to the 'error' event); it rejects only if source.seek throws. Seek never changes play state: paused/stopped stays paused/stopped.

**Implication**

navigate cannot just call seek and trust its promise: an out-of-range, pre-init or superseded seek resolves normally. A route past the duration is silently ignored, so it must be validated at resolve time. Seek returns the final position, so navigate can compare it with the route position to detect a failed jump.

#### switchTimeline() details

**Detail**

switchTimeline (:1069): rejects if not init'd or unknown URI (with did-you-mean). It captures playToken at CALL time. _switchTimeline (:1101): returns immediately (does nothing, ignores the position) when destroyed or when uri === _currentTimelineUri (:1107-1113). Throws if no provider for the type or the playlist lacks the item. await _prepareProvider (first-use init of source/container; on failure current timeline untouched and the promise rejects, a later call retries). Then _switching=true (frames held), previousSource.deactivate() (RAF/Base reset position to 0, video also sets currentTime=0), _lastPosition=-1, cancel pending starts, end the old timeline's active actions (await, raced with the position token), set the new active source/container/playlist/_currentTimelineUri, source.loop=timeline.loop, playlist.selectItem. The seek is done ONLY when position>0 && finite && isSeekable(source) (:1164), clamped to duration when the duration is finite and >0, else target=source.getPosition() (so a non-seekable source silently lands at its own position). Then _switching=false, emit 'timelineChange'(uri), request 'switch' frame, _lastPosition=target, await _reconcileActions(newUri,target), and finally, if playToken is unchanged (no start/pause/stop/destroy since the call), source.activate(). It does NOT emit seekStart/seekComplete/time. After activation, _onFirstFrameCallback emits timelineFirstFrame and duration.

**Implication**

(1) A switch always starts playback, even when the engine was paused or stopped before (navigate across timelines from a not-yet-started engine would autoplay, and with VideoPositionSource that rejects with NotAllowedError after timelineChange was already emitted and actions reconciled). navigate needs its own internal variant that keeps the prior play state (activate only if the previous source was 'active'). (2) switchTimeline to the current timeline is a no-op, so same-timeline navigation must seek. (3) The switch/seek decision must be taken inside the queued task, not at call time. Counter-example: switchTimeline(t2) queued, then navigate to a route on t1 decided at call time as 'same timeline, just seek' would seek t2 at t1's position. (4) Listeners of 'timeline-seeked' (SubtitlesController subscribes: subtitles-controller.ts:84) see nothing for a switch-based jump; a route change must be announced separately.

#### H2: boundary semantics at action.start (verified)

**Detail**

coversPosition(action,p) = start <= p && p < actionEnd(action) where an end <0 means Infinity (:302-314). seek(start) therefore starts the action at start (inclusive) and ends one that ends exactly at start (exclusive). _runEndsThenStarts (:2073): all ends run first and the starts wait for them (Promise.all) and for any earlier start batch (_startGate). Actions sharing a start are queued in CONFIGURATION order (the loop at :2144 iterates timelineActions in config order) and _runPendingStarts (:2116) calls action.start() on each without awaiting, so their start operations begin concurrently up to their first await (test at eligius-engine-transport.spec.ts:1504). Already-active covering actions are NOT restarted (:2148 requires !action.active). Zero-length actions (start===end) are never started by a seek, though playback crossing them starts and ends them. Another timeline: handled by _switchTimeline calling _reconcileActions(newUri,target); actions of the new timeline are inactive when entered because the old timeline's active ones were ended on the way out. TimelineAction.runId increments synchronously on start (action/timeline-action.ts:79-87).

**Implication**

A route 'targets the start of action X' = route position equals action.duration.start; no special engine code is needed, and the same number is used on both sides so there is no float drift. Navigating to the route you are already inside (action still active) does not re-run its start operations, only ends later actions that no longer cover the position. Routes onto zero-length actions will not run them. Two actions with one start both run; route names refer to a position, not an action instance.

#### H1: what a seek/deep link does NOT rebuild

**Detail**

Reconcile only touches actions in the target timeline: covering ones started, non-covering active ones ended. NOT done: (a) actions whose entire range [start,end) is before the target are never started nor ended (confirmed by the maxCatchUp tests, eligius-engine-transport.spec.ts:1252, where a jump reconciled like a seek drops the skipped momentary action, versus :1278, where the default replays it). Their start-operation side effects are missing: persistent DOM changes, addClass without end ops, controllers they attach, setGlobal/setData variables, broadcast events that event actions react to, animateParameter ramps (the parameter keeps its initial value instead of the ramp's final value; bindings only exist for actions that start). (b) Event actions only run on eventbus events; the seek emits timeline-seek, timeline-seeked and timeline-time, not whatever earlier actions would have broadcast. (c) Init actions ran once at init and are not rerun. (d) Globals/variables (operation/helper/globals.ts) and locale/language state are independent of position: not rewound on a backward jump, not replayed on a forward one. (e) Actions without end operations leave residue on a backward jump. (f) Start operations of covering actions run in full from their beginning, not 'as if mid-way' (timers, CSS transitions restart), while position-driven things (frame.progress, animateParameter progress) are correct. (g) Open-ended actions (end -1/absent, Infinity) ARE rebuilt for any target >= start, so they are the idiom for persistent state.

**Implication**

H1 holds for 'what is on screen is a function of the covering actions'; it fails for presentations that rely on state set by finished actions. Planner options: document the rule (state must live in open-ended or covering actions) and let the linter warn when a non-covering action has no end operations/persistent ops; or offer an opt-in replay navigation that starts from 0 and dispatches (0,target] with the same _dispatchActionsBetween used by playback (it runs every start and end including skipped ones). Caveat for replay: _runPendingStarts calls end right after start for endAfterStart actions, so A.end can run before B.start even if A ends later than B starts (ordering is not strictly chronological); replay costs the sum of all skipped actions' operations and needs _lastPosition set to 0 first. Playback by user-driven source jumps (keyboard End, scroll jumps) already uses replay semantics by default (maxCatchUp default Infinity, :471/:558), while seek() always uses skip semantics, so the engine is already inconsistent between those.

#### Per-tick position path and hook points for a route lookup (H3)

**Detail**

Position flow: source.onPosition -> wired in _wireSource (:1369) -> _onTimeHandler(position) (:1950). It ignores NaN and anything while _seekDepth>0. If _reconcileNextPosition (set in _start :836 and after a switch :1197) it clears the flag and, only if _lastPosition !== position, reconciles and emits 'time' (:1954-1961). Otherwise it ignores an unchanged position, then _dispatchActionsBetween(previous,position) and emits 'time' (:1963-1970). Not through _onTimeHandler: seek completion emits 'time' itself (:961), switch emits only 'timelineChange' (:1179) and sets _lastPosition=target, pause() calls _onTimeHandler(source.getPosition()) (:872), stop() sets _lastPosition=-1 and the source position resets to 0 (BasePositionSource.deactivate :194-207) without any time event, natural end: deactivate() resets the source position to 0 but _lastPosition stays at the duration, and start() afterwards reconciles at 0. Per tick the engine already does upperBound (binary search, :319) and the adapter allocates [position] for the timeline-time broadcast (engine-eventbus-adapter.ts:73), so one more binary search over sorted route positions, or an O(1) check 'is position still within [routes[i].pos, routes[i+1].pos)', adds no measurable cost and no allocation (only allocate on a change). Per-timeline sorted route table can be built next to _timelineSchedules in _createTimelineLookup (:1754). _currentTimelineUri is valid from the init() call on.

**Implication**

Hook the route evaluation at: _onTimeHandler (both branches, after _lastPosition is set), seek completion (:957-961), switch (after timelineChange :1179, with target), stop (:898), natural end (do not flip back to the first route; keep the last route although position resets to 0, so track state in the hook, do not derive it from engine.position), loop wrap (position 0 then currentRoute = first route or undefined; this is a replace in D3). The 'time' emitter isolates handler errors (util/typed-event-emitter.ts), so a throwing routeChange subscriber cannot break the tick. currentRoute = last route with position <= p (inclusive), consistent with coversPosition. For RAF the route flips on the same 100 ms tick on which the action starts, so route state and action state agree; a seek target is exact and immediate. Note that route change fires synchronously while the pending start for that action may still be waiting for ends, so routeChange can precede the actual start operations.

#### Action lookup by name (D4) and uniqueness

**Detail**

services.getAction only covers actions and eventActions (configuration-resolver.ts:197-204 createActionsLookup); timeline actions and init actions are NOT in it, and the duplicate-name check only spans those two lists (:512-521). Timeline action names are therefore NOT unique, neither within a timeline nor across timelines. The engine builds a per-timeline name index lazily for frame.progress (_getProgressIndex :734: Map<name, ITimelineAction[]> sorted by start, stable so equal starts keep config order; _getFrameProgress :717 picks the greatest start <= position, else the first). TimelineAction has timelineUri (set by the resolver, timeline-action.ts:33, configuration-resolver.ts:820), an id and a normalised duration {start,end:-1|n} (resolveDuration :762-788: start finite >=0, end optional or -1 = open, end>=start). The timeline `duration` in config (ITimelineConfiguration.duration, types.ts:401) is what engine-factory.ts:474 hands to the source; VideoPositionSource ignores it and reports the media duration (0 until metadata, video-position-source.ts:409-413).

**Implication**

A route needs {timelineUri, action name}, not just the name (the name alone is ambiguous across timelines). Within one timeline a duplicate name is a validation error (suggested) or resolves to the first by start; a name the route can't find is an error with a JSON path. Resolve action routes to a plain position at resolve time (action.duration.start from the resolved or raw config), so the engine only needs a sorted position table. Validating 'position past the duration' against timeline.duration is only meaningful for non-media sources; for VideoPositionSource the duration is unknown in the DOM-free resolver (skip the check or warn). Add 'routes' to TOP_LEVEL_KEYS in src/lint/lint-configuration.ts:133-147 (it currently lists timelineFlow), and the resolver's timelineFlow deepCopy at configuration-resolver.ts:171 is the placeholder to replace.

#### Concurrency: navigate while a seek or switch is queued or running

**Detail**

Latest seek wins: every seek() bumps _positionToken at CALL time (:939) and an earlier queued seek then no-ops; one already running resolves early with the current position and its pending starts are dropped (_cancelPendingStarts, tests :305, :359, :1370). A seek superseded while the old timeline's end operations are slow does not start the old actions. switchTimeline is not superseded by a later seek token; it runs to completion in order, and a later seek then runs on the NEW timeline (the seek's duration pre-check at :935 uses the source that was active when seek() was CALLED, so a seek queued behind a switch is validated against the wrong duration: accepted/rejected by the old timeline's length, then re-checked at run time against the new one and silently dropped if too long). A later start/pause/stop/destroy changes _playToken so a queued switch no longer activates. pause() is immediate and not queued.

**Implication**

navigate should bump _positionToken at call time (so rapid popstate bursts or double clicks coalesce, last wins), then do ONE queued task that at run time (a) looks up the route, (b) if route.timelineUri !== _currentTimelineUri performs the switch steps with the 'keep play state' variant else calls the seek steps with its own run-time duration check, (c) emits routeChange (with cause 'navigate') exactly once. Do not compose public seek() and switchTimeline(). An unknown route name should reject (throw with did-you-mean, like _unknownTimelineError :1091) while the adapter turns it into 'warn once, first route'. Before init() navigate should reject like switchTimeline does (:1073) or be queued; seek() silently no-ops there.

#### navigate timing relative to init/start and play state

**Detail**

State when seek runs on a not-started engine: source 'inactive', playState 'stopped'. Seeking stores the position in RafPositionSource/Keyboard/Scroll/Video without emitting (BasePositionSource.setPosition emits only when active, :291-298), actions are reconciled and 'time'/'seekComplete' are emitted. A later start() sets _reconcileNextPosition, activate() -> RAF startTicking re-emits the stored position (raf-position-source.ts:125-132), the unchanged position is not reconciled twice (_lastPosition===position, :1956). stop() later resets the source to 0 and ends all actions. After the engine started and then paused, seek keeps it paused. engine.position getter is source.getPosition() (:498), 0 before init and after destroy. Event order for a same-timeline navigate: seekStart, [ends, starts], seekComplete, frame 'seek', time. For a cross-timeline navigate: timelineChange, (no seek events), then playback starts.

**Implication**

Recommended flow for a deep link: await init() -> navigate(route) (paused, shows the route's state) -> host or user start(). Navigation does not need the engine to be playing. Frame consumers get one 'seek'/'switch' frame so canvases redraw while paused.

#### H4: RafPositionSource

**Detail**

seek (raf-position-source.ts:155-173) clamps to [0,duration], setPosition (emits only when active), restarts the session when active. Fully seekable in any state; tick quantised to 100 ms by default (tickInterval); positions after activation are exact seek position + k*tick. getFramePosition gives a continuous position between ticks. pause latches the exact paused time (not emitted; the engine flushes it via _onTimeHandler in pause()).

**Implication**

Works as designed; route flips at tick granularity (up to 100 ms after a fixed-position route or action start while playing, exact for navigation).

#### H4: VideoPositionSource

**Detail**

Seek (video-position-source.ts:308-368): before init or after destroy it returns getPosition(); on video.error or seekable.length===0 it returns currentTime WITHOUT seeking; at readyState HAVE_NOTHING (metadata missing) it sets video.currentTime and the position and returns the requested position immediately (but init() resolves only on canplay, so the engine normally never sees this state; a transient media reset could); otherwise it sets currentTime and resolves on 'seeked' (or error/emptied, with the media time). Since the engine reconciles at the REQUESTED position, not the landed one (:999-1003), a seek the media could not perform (seekable empty, server without Range support, error) leaves actions for X started while the video is at Y; the first activation re-emits Y and the engine reconciles again at Y (self-healing when playing, wrong while paused). Landing slightly below a target (e.g. frame snap) makes the post-activation reconcile END the action that navigation just started (coversPosition false). getDuration is the media duration, 0 before metadata (:409). activate() = startTicking: setPosition(getPosition()) then await video.play(); on NotAllowedError the state reverts to the previous one, activate() and thus engine.start() reject, the position stays at the seek target (video.currentTime also stays; deactivate would reset it to 0) (base-position-source.ts:152-169). A seek while paused/inactive works and fires 'seeked' (the video shows the frame). switchTimeline into a video timeline auto-activates and so autoplay-blocks (see switch finding); VideoPositionSource.deactivate resets currentTime to 0 (:420-430). timeupdate is about 4 Hz, so fixed-position routes flip up to about 250 ms late during playback.

**Implication**

Deep link on a video timeline: navigate while paused, then let the user start (gesture). navigate must not auto-activate and must tolerate blocked autoplay. Consider a small tolerance when ending actions after a seek (or reconcile at source.getPosition() after the seek lands) so a landing 1 ms before the route does not undo it. Document that deep links into video need Range requests / seekable media. Route positions on media timelines cannot be validated against a duration at resolve time.

#### H4: ScrollPositionSource

**Detail**

Yes, seek scrolls: scroll-position-source.ts:162-174 + _scrollInstantlyTo (:228-242) calls element.scrollTo({top, behavior:'instant'}) on the configured selector element (an element, not necessarily window), in any state including inactive ('Seeking while inactive moves the scroll offset too'), top = position*scrollableHeight/duration where scrollableHeight=scrollHeight-clientHeight; with scrollableHeight<=0 (not laid out, hidden, fonts/images not loaded) top is 0 and nothing scrolls, but _programmaticScroll keeps the exact position as long as scrollTop is unchanged. Later activate() (startTicking :116-133) syncs from the current offset (programmatic exact position while the offset still matches). A real user scroll reports a pixel-derived position (can be slightly below a route start: scrollTop/H*duration), 'end' boundary at scrollableHeight-scrollTop<1. Playback here is user scrolling: every position change is user input, not playback.

**Implication**

Navigation to a route moves the page (matches deep-link intent) but only if the element has layout; run the deep link after layout/images, or re-seek on load. Browser scroll restoration on reload can override the programmatic scroll before activation (activation then reconciles at the restored offset, replacing the deep link). D3 'playback replaces' for a scroll presentation means every scroll across a chapter replaces, never pushes, even though the user caused it; that is consistent with D3 but should be an explicit decision. Seeks are exact, user scrolls are pixel-quantised.

#### H4: KeyboardStepSource

**Detail**

seek (keyboard-step-source.ts:235-242) only clamps and calls setPosition (no visual), works while inactive (stored, not emitted). Keys are bound only while 'active' (startTicking just binds keys and does NOT emit the stored position, :215-217), so after navigate+start the first key press is handled by the engine's _reconcileNextPosition branch (reconcile at the new position instead of an interval dispatch). Key steps/Home/End/markers are source position updates, not seeks, so the engine replays all crossed actions (skipped ones run) via _dispatchActionsBetween, unlike seek. Wrap forward emits setPosition(0)+'start' boundary; Home/End emit boundaries (not complete/loop frames since the source is not clocked). It has its own chapter-navigation markers (number[]), onMarkerJump, and timeline-switch mode (engine switchTimeline(uri,0) on Up/Down, engine :1411-1444).

**Implication**

navigate works (seek stores the position, reconcile starts the actions), but the engine's own sibling concept 'markers' overlaps with routes and could later be derived from them. Every keyboard step crossing a route changes currentRoute and by D3 replaces the entry, so hash updates occur on every step across a boundary.

#### Non-seekable or custom sources

**Detail**

isSeekable(source) false: _seekSource is a no-op (:1938) but seek() still reconciles actions at the requested position (:999-1003); _switchTimeline ignores the position and lands at source.getPosition() (:1164).

**Implication**

navigate should refuse (reject/warn) when the target timeline's source is not seekable and the route position is >0, otherwise actions and position disagree.

#### Events and the eventbus adapter

**Detail**

EngineEvents (src/types.ts:28-80) has start,pause,stop,time,duration,seekStart,seekComplete,timelineChange,timelineComplete,timelineFirstFrame,timelineRestart,initialized,destroyed,error. EngineEventbusAdapter (engine-eventbus-adapter.ts:59-119) forwards to the eventbus: start->timeline-play, pause->timeline-pause, stop->timeline-stop, time->timeline-time [position], duration->timeline-duration, seekStart->timeline-seek, seekComplete->timeline-seeked, timelineChange->timeline-current-timeline-change, timelineComplete->timeline-complete, firstFrame->timeline-firstframe, restart->timeline-restart, error->engine-error (forwardOnly). 'initialized' and 'destroyed' are NOT forwarded. Commands (:140-175): timeline-play-request, -pause-, -stop-, -seek-request(position)->engine.seek, -play-toggle-request, request-timeline-uri(uri, position=0)->engine.switchTimeline; each rejection is logged and broadcast as 'engine-command-error'. State queries via onRequest (:178-191). The engine itself subscribes only to the five callback-style queries (:1721-1742). A RequestVideoUriInterceptor (eventbus/request-video-uri-interceptor.ts) rebroadcasts request-timeline-uri as 'before-request-timeline-uri' before it reaches the adapter; engine.switchTimeline called directly does not go through it.

**Implication**

routeChange needs: an EngineEvents entry, an eventbus event file (e.g. timeline-route-change, args route name/uri/position/cause), adapter forwarding, and a navigate-request command in the adapter ('timeline-navigate-request' name, say) for the navigateToRoute operation. A navigate that bypasses the eventbus skips before-request-timeline-uri, which only the RoutingController (to be removed) uses. Include the cause ('navigate' | 'seek' | 'switch' | 'playback' | 'loop' | 'stop') in the event so the URL adapter can implement D3 (push only for 'navigate'; a scrub via the progress bar is a seek, which the planner must classify), and compare with location.hash instead of a synchronous suppress flag in the popstate handler, because the routeChange arrives asynchronously after the queued seek.

#### Destroy and lifecycle

**Detail**

destroy (:1558-1654): sets _destroyed first, destroys the frame clock, bumps playToken/positionToken (all queued tasks check _destroyed after each await and do nothing), deactivates the source, ends the current timeline's active actions and the started init actions (reverse order), detaches controllers in the container, destroys locale manager, sources/containers, empties the container, emits 'destroyed', removes all emitter listeners. seek after destroy returns Promise.resolve(position), switchTimeline resolves, start resolves; init rejects. EngineFactory (engine-factory.ts:~283-297) on 'destroyed' disconnects the input adapter and queues releaseEngine which disconnects all adapters; adapters array is [EngineEventbusAdapter, LocaleEventbusAdapter, EngineInputAdapter].

**Implication**

A URL adapter must remove its window listeners (popstate/hashchange) when the engine emits 'destroyed' (it is the last event, before removeAllListeners), as well as on factory destroy(), and must not touch location afterwards. The adapter is created after the engine (engine-factory.ts:~303-318) so it can subscribe to 'initialized' before init() is called.

#### Route table design constraints from the engine

**Detail**

Existing precedents: _timelineSchedules is built once in _createTimelineLookup (rebuilt on each init() call), keyed by uri; _progressIndex is lazy per timeline and reset there too. Positions are plain numbers, actions sorted by stable sort so ties keep config order.

**Implication**

Build the route table at init (not per tick): per timeline an array sorted by position (stable; routes with equal positions: define that the last or first wins for currentRoute, and navigate by name is unaffected), plus a Map name->route. currentRoute per timeline needs only the index of the last route with position<=p. Keep it in the engine (it owns _currentTimelineUri/_lastPosition) and keep the adapter dumb.

### Hypothesis verdicts

H1 PARTLY TRUE. Seek reconciliation plus init actions rebuilds what is on screen for every action whose range covers the target, including controllers attached by those actions (eligius-engine.ts:2138-2153, start ops run in full). It does NOT rebuild: actions that lie wholly before the target (never started or ended; confirmed by transport spec :1252 versus :1278), their persistent DOM/global/variable changes, events they would have broadcast to event actions, animateParameter end values, language changes, residue of earlier actions without end operations on a backward jump; and an already-active covering action is not restarted. Open-ended actions are rebuilt. Playback by source updates replays everything, seek skips, so deep link != playing there. H2 TRUE with edge cases: seek(action.start) starts it (coversPosition :312 inclusive start, exclusive end), ends the actions ending at that position first, starts all actions sharing the start in configuration order concurrently, and works across timelines via _switchTimeline's _reconcileActions (:1192); not restarted if already active, zero-length actions never started by a seek. H3 TRUE: a per-tick binary search (or an O(1) same-segment check) over a prebuilt sorted route table is cheaper than work the tick already does (upperBound over the schedule :1994-2005, eventbus [position] allocation, :1970), no allocation until the route actually changes; hook points are more than _onTimeHandler (seek completion, switch, stop, natural end, pause, loop wrap). H4 TRUE WITH CAVEATS: Raf fine; Video: seek works while paused and init waits for canplay, but start() can reject with NotAllowedError, the engine reconciles at the requested position not the landed one, switchTimeline auto-activates (autoplay block), duration unknown at resolve time, Range support needed; Scroll: seek DOES scroll the configured element instantly (also while inactive) but needs layout and can lose to browser scroll restoration; Keyboard: seek just stores the position (keys bind only on activate) and keys replay instead of seeking. H5 is outside this area (not tested here); one engine-side fact: the legacy request-timeline-uri path goes through the RequestVideoUriInterceptor and the adapter's switchTimeline(uri, position=0) (engine-eventbus-adapter.ts:167-175), which a new navigate would not use.

### Hazards

- switchTimeline always activates the new source at the end (_switchTimeline :1194-1199) regardless of prior play state: navigate across timelines from a stopped/paused engine would autoplay, and fails with NotAllowedError for video after timelineChange and the reconcile have already happened.
- switchTimeline to the current timeline does nothing and ignores its position argument (:1107-1113); same-timeline navigation must use the seek path, and the choice must be made at run time inside the queue, not at call time.
- seek() pre-checks the duration against the source active at CALL time (:935); a seek queued behind a switch is validated against the wrong timeline, then dropped silently at run time if too long. seek/navigate out-of-range, pre-init or superseded all resolve successfully without doing anything.
- Reconcile uses the requested position, but sources may land elsewhere (video without seekable ranges, media errors, a landing just below the target); the first activation re-reconciles at the actual position and can END the action the navigation started.
- Seeking skips (never starts or ends) actions that lie entirely before the target, whereas playback and keyboard/scroll jumps replay them (maxCatchUp default Infinity). Presentations with state set by finished actions render differently after a deep link.
- currentRoute must not be derived from engine.position after a natural end or stop: the source resets its position to 0 while _lastPosition stays at the duration (natural end) or -1 (stop). Track the route in the hook state.
- Route/seek events: a switch emits timelineChange but no seekComplete or time; a seek emits seekComplete then time; position updates during a seek are swallowed (_seekDepth); the route must be emitted at each of those points exactly once (de-dupe against the last emitted route).
- Timeline action names are not unique (not within a timeline, not across timelines); services.getAction does not know timeline actions. Resolve routes by (timelineUri, name) and decide the duplicate rule explicitly; the existing progress index picks 'greatest start <= position, else first', which is NOT the right rule for a route.
- Zero-length actions (start===end) are never started by a seek; an already-active covering action is not restarted by a navigate to its own start (clicking 'chapter 2' while inside chapter 2 does not reset the chapter's start operations).
- RAF quantises playback positions to 100 ms (route flips on the tick, not at the exact route position) and the video source reports about every 250 ms; a fixed-position route at a non-grid time is entered a tick late during playback but exactly by navigation.
- Scroll source: seeking with zero layout height scrolls nothing but pins the engine position; later layout makes the page and position disagree. Browser scroll restoration can override a deep link at activation.
- Non-seekable custom sources: seek reconciles actions at the requested position without moving the source; switch ignores the position.
- Engine 'time' handlers/emitter errors are isolated, but eventbus 'timeline-time' broadcast allocates every tick; do not add per-tick allocations in the route hook.
- init() may be called again and resets lookups (_createTimelineLookup :1754); route tables must be rebuilt there, not cached in the constructor.
- KeyboardStepSource does not emit its stored position on activation, so after navigate+start the first key press (not the activation) triggers the engine's reconcile.

### Open questions

- Should navigate use skip semantics (seek reconcile, as seek does) or offer an opt-in replay from 0 to rebuild state set by finished actions? The replay ordering caveat (end right after start) applies.
- Should a user scrub via the progress bar or a timeline-seek-request that crosses routes count as 'navigation' (push) or 'playback' (replace) under D3? The engine can only distinguish navigate() calls, not seeks.
- What is currentRoute before the first route (undefined, or implicitly the first route), and when two routes have the same position (first or last wins)?
- Duplicate timeline action names: error at resolve time, or take the first by start? How are routes onto an action that is never reachable (start > source duration) reported for video timelines?
- Should navigate across timelines keep the previous play state (recommended) or always play like switchTimeline? Is a new internal parameter on _switchTimeline acceptable, or a separate path?
- For video, should the engine reconcile at the landed position after seek (source.getPosition()) rather than the requested one, for all seeks or only for navigate?
- Should navigate reject, warn, or be a no-op for an unknown name, for a non-seekable source, or before init() (seek currently no-ops silently, switchTimeline rejects)?
- Is routeChange also announced on the eventbus with a cause, and does a looping timeline wrap (route 0 -> last -> first) produce routeChange events every loop (replaceState churn, no push)?
- Does the planner want the route table in the resolved configuration (IResolvedEngineConfiguration.routes with resolved positions) so the engine does no lookups by action name at runtime?

## Configuration, validation, schema, linter, fluent API, adapters, factory wiring and entries (routing feature)

**Summary**

The configuration pipeline has one choke point per concern, so a top-level `routes` array touches a short, well-defined list of files. (1) Types: `src/configuration/types.ts` (IEngineConfiguration at :71, IResolvedEngineConfiguration at :102, the placeholder `ITimelineFlow = Record<string, never>` at :134). The JSON schema is GENERATED (gitignored) from IEngineConfiguration by ts-json-schema-generator with `additionalProperties: false` (`src/tools/schema-tools/generate-schemas.ts:67-79`), so a new key must be in the interface or every configuration using it fails schema validation; nothing else needs hand editing. (2) Validation: `ConfigurationResolver.process` (`configuration-resolver.ts:~118-215`) resolves placeholders in place on the input, then builds the resolved config, resolving timelines (`resolveTimelines`) which normalises action durations via `resolveDuration` (:~620). Every error uses the form `Invalid configuration at <path>: ...` or `... at <path>.field ...`, which the linter parses back into a JSON path. Route validation belongs after `resolveTimelines`, reading the resolved timelines (TimelineAction objects with `.name`, `.duration.start`) and the timeline `uri`/`duration`. It must import only DOM-free helpers (`find-closest-names`, guards), because the resolver graph is guarded by `src/test/unit/lint/node-environment.spec.ts` and `src/test/published/lint-entry.spec.ts`. (3) Linter: `lintConfiguration` runs the real resolver with stub importer and maps a thrown error to E001 with `extractPath`, which only accepts paths whose first segment is in `TOP_LEVEL_KEYS` (`lint-configuration.ts:136-150`, currently lists `timelineFlow`, not `routes`). Rules are keyed on operation `systemName` strings in `rules.ts`; E310 (`requestAction` name) at `rules.ts:303,494-513` with `ILintContext.actionNames` built by `collectActionNames` (`lint-configuration.ts:~190`) is the exact model for an unknown-route-name rule. (4) Fluent API: `ConfigurationFactory` (`configuration/api/configuration-factory.ts`) is a flat set of chainable methods (`addTimeline` :577, `setTimelinePositionSource` :628, `removeTimeline` :695) over `this.configuration`, with `syncInPlace` matching array entries by string `id` else by position; no editor class is needed for a flat routes list. (5) Adapters: `IAdapter {connect(); disconnect()}` (`adapters/types.ts`), constructed in `EngineFactory.createEngine` (`engine-factory.ts:303-326`) with `(engine, eventbus, this._windowRef, options)`, connected right after engine construction (BEFORE `engine.init()`), disconnected in three places (the `destroyed` listener :322, `destroyEngine` :343, `releaseEngine` :218 and the catch path :329). `IEngineFactoryOptions.input` (`types.ts:543-600`) is the opt-in pattern. (6) Entries: `index.ts`/`runtime.ts` re-export `@adapters/index.ts` and `@configuration/types.ts`; `lint.ts`, `configuration-api.ts` re-export configuration types type-only; `metadata.ts` is metadata only. A history adapter lives only in the engine entries; route types and validation stay DOM-free.

### Findings

#### Files for typed top-level `routes` end to end

**Detail**

Source changes: (a) src/configuration/types.ts: add `IRouteConfiguration` (+ discriminated action/position variants) and `routes?: IRouteConfiguration[]` to IEngineConfiguration (:96-97 replaces `timelineFlow?`), add `routes: IResolvedRoute[]` (or optional) to IResolvedEngineConfiguration (:114 replaces `timelineFlow?`), delete `ITimelineFlow` (:128-134). (b) src/configuration/configuration-resolver.ts: replace `timelineFlow: deepCopy(configuration.timelineFlow)` (:171) with routes resolution; add a `resolveRoutes(configuration.routes, resolvedTimelines, ...)` function (new DOM-free module, e.g. src/configuration/route-resolution.ts, recommended) and extend the @throws doc block (:60-90). (c) src/lint/lint-configuration.ts: `TOP_LEVEL_KEYS` (:136-150) swap `'timelineFlow'` for `'routes'` (REQUIRED or E001 paths for route errors come back as '' because extractPath requires a known first segment); add `collectRouteNames`; extend the doc list of codes (:27-42). (d) src/lint/rules.ts: add `routeNames: ReadonlySet<string>` to ILintContext (:32) and an unknown-route rule for the `navigateToRoute` operation modeled on `lintRequestAction` (:303, :494-513); free code is E330 (E310 and E320 are taken; E3xx is the 'names' series). (e) src/operation/navigate-to-route.ts + export (data interface and operation) in src/operation/index.ts; generated metadata under src/operation/metadata/ is gitignored and regenerated by `npm run metadata`. (f) src/configuration/api/configuration-factory.ts: `addRoute/removeRoute/getRoute` style methods. (g) src/types.ts: EngineEvents, IEligiusEngine, IEngineFactoryOptions. (h) src/eligius-engine.ts, src/engine-services.ts, src/adapters/*, src/engine-factory.ts. (i) docs/tests: README sections, CHANGELOG (current version 4.4.1, so 4.5.0 with a Breaking list), CLAUDE.md (lint code list, adapter list, timelineFlow mention absent but 'routing' controller list), src/lint.ts header comment, lint-configuration.ts doc. Schema `jsonschema/eligius-configuration.json` and `jsonschema/operations/*.json` regenerate via `npm run generate-schema`; never hand edit.

**Implication**

S1 is feasible exactly as sketched. Planner should list these as the Phase 1 file set; E330 and TOP_LEVEL_KEYS are the two easy-to-forget items.

#### Removing `timelineFlow` (blast radius)

**Detail**

All references: types.ts:97,114,134; configuration-resolver.ts:171; lint-configuration.ts:145 (TOP_LEVEL_KEYS); tests src/test/integration/engine-smoke.spec.ts:96 (`timelineFlow: undefined` in a hand-built IResolvedEngineConfiguration) and src/test/unit/configuration/configuration-resolver.spec.ts:64 (createTestConfig) and :1217/:1233 (the test 'given a json: import whose value contains placeholder strings...' USES `timelineFlow = 'json:data'` purely as a vehicle for a json: placeholder, so it must be re-pointed at another property, e.g. `(config as any).extra`, since resolvePlaceholders walks every key of the config). Nothing in src/eligius-engine.ts, engine-factory.ts or controllers reads timelineFlow. Generated: jsonschema and docs.json only. A configuration still containing `timelineFlow` will fail schema validation (additionalProperties false) but the resolver itself ignores unknown top-level keys (no unknown-key check exists), so runtime silently ignores it; consider a one-time resolver error 'timelineFlow was removed in 4.5.0, use routes' (path-citing) since only Eligian consumes it.

**Implication**

Removal is safe and tiny. Record it under Breaking in CHANGELOG. Decide whether the resolver rejects a leftover `timelineFlow` key (cheap and helpful) rather than ignoring it.

#### Resolver validation: where, ordering, JSON-path format

**Detail**

Resolver order today: resolvePlaceholders ('import' pass then 'config' pass, mutating the input in place :124-141) -> timelineProviderSettings shape check -> build resolvedConfig (actions, initActions, timelines via resolveTimelines :~340-420) -> assertTimelineProviderSettings -> eventActions -> createActionsLookup (duplicate action names, `Duplicate action name 'x' at actions[0].name and eventActions[1].name`) -> register event actions only after everything is accepted (so a rejected config leaves no live listeners). Routes should be validated AFTER resolveTimelines (needs normalised durations and uri set) and BEFORE the event-action registration block, and must throw (not register anything). Error style to copy: `Invalid configuration at routes[2].timelineUri: unknown timeline 'x'. Did you mean 'y'?` using `findClosestNames`/`formatDidYouMean` from @util/find-closest-names.ts (DOM-free). Checks to implement with paths: routes not an array -> `at routes` (use `assertArray`, :190); element not an object; `name` missing/non-string/empty -> `routes[i].name`; duplicate name -> `Duplicate route name 'x' at routes[0].name and routes[3].name` (copy createActionsLookup incl. null-prototype lookup so a route named `__proto__` is safe); `timelineUri` unknown -> `routes[i].timelineUri`; both or neither of `action`/`position` -> `routes[i]`; `action` not on that timeline -> `routes[i].action` with did-you-mean over that timeline's action names; `position` not a finite number >= 0 or > timeline.duration -> `routes[i].position`. IMPORTANT ambiguity: timeline action names are NOT unique (only actions/eventActions names are checked; the engine's progress index explicitly handles several actions with one name, eligius-engine.ts:~712-735). Decide: reject an `action` route whose name matches more than one action on the timeline (recommended, path-cited), or take the first by start. Also: a timeline `duration` is not validated anywhere in the resolver and for 'mediaplayer'/video timelines the real duration comes from the position source (`source.getDuration()`), so `position > timeline.duration` is only a best-effort config check; engine.seek silently ignores positions > source duration (eligius-engine.ts:931-935). Use resolver warnings (`IConfigurationResolverOptions.onWarning`, `IConfigurationWarning{path,message}`, console by default; lint silences them via `onWarning: () => {}`) for non-fatal oddities such as two routes at the same position on one timeline (currentRoute tie-break) or an action route whose action has start beyond duration.

**Implication**

Planner gets a complete validation table. Key design decisions to make explicit in the plan: ambiguity policy for duplicate timeline-action names, tie policy for equal positions, and warnings vs errors. Resolved routes should carry absolute `position` (action.duration.start) plus `timelineUri`, pre-sorted per timeline, so the engine's currentRoute is a pure binary search with no per-tick allocation (H3).

#### Placeholder interaction

**Detail**

`resolvePlaceholders` walks the whole configuration object including `routes`; any route string starting `template:`, `json:` or `config:` is substituted before validation (e.g. a `label` of `config:...`). A route `name` of `json:x` would be replaced by the imported value (and may be non-string -> caught by the name check). `config:` placeholders resolve against the root config, so `routes[i].timelineUri: 'config:timelines[0].uri'` works for free.

**Implication**

No special handling needed, but mention in docs and test that validation sees post-placeholder values. Keep route names free of the placeholder prefixes in lint docs.

#### Schema generation specifics

**Detail**

`generate-schemas.ts:67-79` runs ts-json-schema-generator on IEngineConfiguration with `expose: 'all'`, `jsDoc: 'extended'`, `additionalProperties: false`; `postProcessConfigSchema` (:459-488) only swaps the IOperationConfiguration definition for a oneOf of operation schema files and applies `forbidVideoOptions`. `isExternalType` (:~598) drops/replaces any definition whose NAME CONTAINS 'JQuery','HTMLElement','Element','Node','Document','Window','Event','DOM','CSS', but that filter (`filterExternalDefinitions`, `replaceJQueryRefs`, `pruneDefinitions`) is applied only in the OPERATION schema generation path (:444-454), not the configuration schema; still avoid such substrings in new type names. For 'exactly one of action/position' model the type as a union `IRouteActionTarget | IRoutePositionTarget` with `position?: never` / `action?: never` (generator emits anyOf/not) and still enforce it in the resolver, because JSON schema errors are not path-cited by the engine. JSDoc on interface properties becomes schema `description`; use `@minimum 0` style tags only if `jsDoc: 'extended'` supports them (it does for standard annotations). The configuration schema is not committed (jsonschema/ untracked), CI regenerates it.

**Implication**

S1's schema impact is automatic. Use a union type for the target and add a schema test (there are existing schema specs under src/test/unit/tools; check for one that snapshots the root properties) to prove an action-route and a position-route validate and a both/neither route does not.

#### Operation `navigateToRoute`: model, metadata, and a deadlock hazard

**Detail**

Model: src/operation/request-action.ts (data interface with `@type=ParameterType:actionName @required @erased`, `@category` on the exported TOperation, `lookupNamedEntry` helper) and start-action.ts. Parameter types are a closed list: `PARAMETER_TYPES` in src/operation/metadata/parameter-types.ts (generator fails on an unknown name) and `parameterTypeMap: Record<TParameterTypeName,string>` in src/tools/schema-tools/parameter-type-schema.ts:12-45 (compile-checked exhaustive record). A new `ParameterType:routeName` (Eligian completion hint, symmetric with `actionName`) needs both lists plus PARAMETER_TYPES is a public export of index/runtime/metadata (minor addition); otherwise use `ParameterType:string`. Operations reach the engine only through `this.services` (IEngineServices, engine-services.ts:22-117; `TServicesEngine = Pick<IEligiusEngine,'engineRoot'|'onFrame'|'requestFrame'|'currentTimelineUri'>` at :125) or the eventbus. Adding `navigateToRoute(name)` to IEngineServices requires updating: the interface, `EngineServices`, `TServicesEngine`, `createUnavailableServices` (:274-290), and the fixture `createMockServices` (src/test/fixtures/engine-services-factory.ts:77+), plus a CHANGELOG Breaking line (hand-written services objects). HAZARD: the engine transport queue (`_schedule`, eligius-engine.ts:1678-1700) serialises init/start/seek/switch/stop, and init actions are awaited INSIDE the init task (`await action.start()` at :1309-1311). An operation that awaited `engine.navigate()` from an init action (or any action started inside a queued task) would wait on the queue that is waiting for it: deadlock. Seek reconciliation runs outside the queue (seek returns `step.reconciled` awaited after the scheduled step, :938-950) so that case is safe, init is not. The existing precedent for operations that command the transport is fire-and-forget through the eventbus (`broadcastEvent` of `timeline-seek-request`, handled by EngineEventbusAdapter with `_handleRejection`, which logs and broadcasts `engine-command-error`).

**Implication**

Make `navigateToRoute` fire-and-forget: either `services.navigateToRoute(name): void` that starts `engine.navigate()` with `void` and reports rejection through the engine error/`engine-command-error` path, or a request event `route-navigate-request` handled in EngineEventbusAdapter (but events reach every engine on a shared eventbus, the documented limitation, whereas services are per-engine and preferred). Do not return the navigation promise to the operation chain. Unknown names throw synchronously in the operation (lookup against the resolved route list) with the operation name in the message, like requestAction.

#### Linter: unknown route name rule (E330) and sync with runtime

**Detail**

Implementation recipe: in lint-configuration.ts add `routeNames: collectRouteNames(configuration)` (tolerant of non-arrays, like collectActionNames which skips non-plain objects and non-string names) to the ILintContext literal (:106-114); in rules.ts add `if (systemName === 'navigateToRoute') lintNavigateToRoute(data, dataPath, context, report)` next to the requestAction branch (:303), skipping non-literal values via `getParsedChain(name) !== null` (a `$operationdata.x` chain is dynamic, then W150 handles the chain if the field is not resolving), reporting at `childPath(dataPath, '<field>')` with `formatDidYouMean(findClosestNames(name,[...routeNames]))` and a fallback 'Route names come from routes[].name.'. Operation list scanning (`collectOperationLists`) already covers timeline, init, lookup and event actions. Add the field to nothing in RESOLVING_FIELDS (src/lint/resolving-fields.ts, hand-maintained; its conformance spec `conformance.spec.ts:41` checks the set equals operations that import a chain-resolving helper, so do NOT import a chain helper in navigateToRoute unless you also list it). Other sync points: the lint importer needs nothing for operations (it reads generated metadata via built-in-names.ts), the conformance spec `built-in-names` lists must still match the runtime importer, the operations README spec (`src/test/unit/tools/doc-tools/operations-readme.spec.ts`) fails until src/operation/README.md is regenerated (`npx typedoc --options typedoc-metadata.json` then `npm run generate-readmes`), and add cases to seeded-corpus.spec.ts (each rule has a seeded invalid configuration) and resolver-parity.spec.ts (resolver errors for routes must equal the runtime's: 30-case list pattern at the top of that file). Optional extra lint rules: W-code for route whose action target starts after the timeline duration; E-code is not needed for resolver-detectable problems since those arrive as E001.

**Implication**

Linter work is mechanical and low risk. Route resolver errors automatically surface as E001 with the correct path once `routes` is in TOP_LEVEL_KEYS. Dedicated lint codes only for things the resolver cannot know (operation-data route names).

#### Fluent API shape

**Detail**

ConfigurationFactory methods are flat, chainable (`return this`), throw with `ConfigurationFactory.<method>:` prefix for bad input (`_requireTimeline`, :665-678) and keep unique-name checks inside the factory (`UNIQUE_NAME_LISTS` for actions at :28; `assertUniqueActionName`). `TEngineConfigurationLists = KeysOfType<IEngineConfiguration, any[]>` (:23) will automatically include `routes` (KeysOfType accepts optional arrays, src/types.ts:486) and is only used by `_internalAddAction`. `init()` (:254) fills empty arrays for the required lists via mergeIfMissing; do NOT add `routes: []` there (optional key; an empty array is harmless but changes every generated config and snapshot). `getConfiguration(cb)` and `syncInPlace` match array elements by string `id` else by index: routes have no id, so index matching is used (fine; names are the key). Proposed API: `addRoute(route: IRouteConfiguration)` / `addActionRoute(name, timelineUri, actionName, menu?)` / `addPositionRoute(name, timelineUri, position, menu?)`, `getRoute(name)`, `removeRoute(name)`, `setRouteMenu(...)` optional; names unique (throw 'Route name x already exists'), initialise the array lazily with `_initializeCollection(this.configuration,'routes')` (:447). `removeTimeline(uri)` (:695) should NOT silently cascade; leave dangling routes to be caught by the resolver/lint (or throw if routes reference it, a decision for the planner). No editor class like ActionEditor is needed; all new methods work through `eligius/configuration-api` since that entry re-exports configuration-factory.ts wholesale (`export *`), no change to configuration-api.ts is needed beyond types (`export type * from '@configuration/types.ts'`).

**Implication**

Fluent API is a small, DOM-free addition in one file plus tests (src/test/unit/configuration/api/, node-environment.spec.ts there guards the Node environment).

#### History adapter placement and the window

**Detail**

EngineInputAdapter is the template: `class X implements IAdapter`, constructor `(engine: IEligiusEngine, eventbus, windowRef: Window, options?)`, idempotent `connect()` (guard flag) and `disconnect()` that runs a removers list. The factory passes `this._windowRef` (set from the EngineFactory constructor, engine-factory.ts:100,117) so an iframe factory gets the iframe's window; the adapter must use only `windowRef.location`, `windowRef.history`, `windowRef.addEventListener`, never globals. Existing violations to replace, not copy: NavigationController `_getQueryVariable` reads global `window.location.href` (navigation-controller.ts:148) and RoutingController uses global `window.history`/`window.addEventListener('popstate')` (routing-controller.ts:88-108,233-252); `get-query-params.ts:38` too. Wiring in createEngine: add an adapter class `EngineHistoryAdapter` (src/adapters/engine-history-adapter.ts, exported from src/adapters/index.ts so it reaches index.ts and runtime.ts automatically) created only when `this._options?.history` (name TBD, e.g. `urlSync`) is set AND the config has routes; push it into the `adapters` array (:313-317) so the catch path (:329) and releaseEngine (:218) disconnect it; ALSO disconnect it explicitly in the two engine-destroy paths next to `engineInputAdapter.disconnect()` (:324 inside the `destroyed` listener and :343 in destroyEngine) so no popstate can navigate a destroying engine (the input adapter is handled exactly this way). Option type goes in src/types.ts next to `input` (:543-600), as `IEngineFactoryOptions.history?: IEngineHistoryOptions` (it is a factory-wide option: every engine this factory creates gets it, hence the second-engine warning). The adapter needs engine API for routes (navigate, currentRoute, route list, `routeChange` event); `IEligiusEngine` is the only type the adapter sees, so the new members must be on the interface (a Breaking CHANGELOG line, like 4.4.0's onFrame; test doubles of IEligiusEngine in src/test/unit/adapters/*.spec.ts and eligius-engine-*.spec.ts will need the new members).

**Implication**

Adapter lives at src/adapters/, uses factory window, no change to the DOM-free entries. Add `engine.navigate`, `engine.currentRoute`, `engine.routes` (or `getRoutes()`), `routeChange` to IEligiusEngine; adapter sees nothing else.

#### Adapter lifecycle and timing details

**Detail**

Adapters connect inside createEngine, before `engine.init()`. S3 wants the hash read 'after the init actions': the engine emits `initialized` inside the init task after the init actions ran (eligius-engine.ts:1318 inside `_initializeTimelineProvider`, run via `_schedule(() => this._initialize())` :1232). A listener on `engine.on('initialized')` that calls `engine.navigate(name)` is queued BEHIND the still-running init task by `_schedule` (pending count > 0), so it runs right after init completes, before any `start()` the host queued after awaiting init; it must NOT be awaited from inside the listener's task. The engine's emitter is cleared on destroy (`removeAllListeners` :1645) and engine events are subscribed with `engine.on(...)` returning removers (pattern in EngineEventbusAdapter `_onEngineEvent`). Eventbus-side: engine events are forwarded to the bus only in EngineEventbusAdapter._subscribeToEngineEvents (:~60-125) with explicit one-per-event handlers, so a `routeChange` engine event needs a new case there broadcasting a new event (suggest `route-change`, args `[route: string | undefined, previous: string | undefined, cause: ...]`) plus the event file src/eventbus/events/route-change.ts exported from src/eventbus/events/index.ts (`npm run events-metadata` fails when an event file is missing from index.ts; generated types.ts/metadata are gitignored). Event naming convention: kebab-case, category prefix; existing `timeline-current-timeline-change` pairs with engine event `timelineChange`. The 4 legacy events used only by NavigationController/RoutingController (`push-history-state`, `navigate-to-video-url`, `request-current-navigation`, `highlight-navigation`, plus `request-video-url`, `before-request-video-url`, `request-current-video-position`, `video-complete`, `request-video-cleanup`) have no other src users (grep over src excluding tests/metadata), so removing the controllers allows removing those event files; `before-request-timeline-uri` is also broadcast by `RequestVideoUriInterceptor`, which `EngineFactory.createEngine` registers on every engine (engine-factory.ts:265-270) and is used only by RoutingController (routing-controller.ts:79), so the interceptor, its file, and its factory registration can go with it.

**Implication**

For D3 the engine must tell the adapter WHY the route changed so it can push vs replace: carry a cause on routeChange ('navigate' for engine.navigate calls, 'playback' for natural crossing, 'seek' for other seeks, 'switch' for timeline switches, 'init'). Only 'navigate' pushes (scrubbing is not 'navigation the user starts' under D3; confirm with owner). For popstate-driven navigation the adapter must call navigate WITHOUT pushing: use a cause such as 'history' (navigate option) or an internal 'applying URL' guard keyed to the target name, because routeChange is emitted when the seek settles, after the promise resolution ordering is hard to rely on.

#### URL/hash handling rules for the adapter

**Detail**

Read: accept only hashes starting `#/` and decode with decodeURIComponent (try/catch: a malformed escape must be treated as unknown name, not throw); write with encodeURIComponent so a route name containing `/`, `#`, `%` or spaces round-trips. Write only with `history.pushState`/`replaceState(state, '', '#/name')` (resolve against current URL by passing just the hash so path/query are untouched). pushState/replaceState fire neither popstate nor hashchange, so the adapter's own writes need no echo suppression; assigning `location.hash` does fire hashchange and creates an entry, so never use it. Browser behaviour to verify in a real browser (not asserted here): whether a manual hash edit or anchor click fires popstate, hashchange or both; the safe design listens to both and ignores events whose decoded name equals the last name the adapter applied or already shows (de-dup). Mark own entries with `history.state` (e.g. `{eligius: {id: config.id, route}}`) so the adapter can ignore foreign entries and avoid clobbering state set by other code; preserve unknown existing state on replace. Foreign hashes (`#section`, `#/other-router/...`) that are not a known route: D1 says unknown name warns once and goes to first route, but a hash that is not route-shaped (no `#/` prefix) should be left alone silently, and the adapter should not rewrite the URL until a route change occurs or init chooses one. No route yet (position before the first route on the timeline, or the current timeline has no routes): do not strip the hash; leave URL unchanged. jsdom (CLAUDE.md): pushState/replaceState/location.hash work, no popstate on its own, so tests call `windowRef.dispatchEvent(new PopStateEvent('popstate', {state}))`. Reload-at-route follows from reading the hash at init, no storage. Bounded history: only 'navigate' pushes; playback and seeks replace; so a 3-hour presentation adds no entries (meets the 'no history accumulation' constraint).

**Implication**

These are the adapter test cases: malformed percent escape, foreign hash, repeated popstate for the same route (dedup), push on navigate, replace on playback crossing, no write while destroyed, no write when no route.

#### Second URL-owning engine on one window

**Detail**

A per-factory field cannot detect it: two EngineFactory instances may share one window, and the factory option is per factory. The repo already has the right precedent: src/util/keyboard-input-registry.ts keeps a module-level `Map<Document, IKeyboardRegistry>` (:161) joined via `joinKeyboardRegistry(doc, participant)` that returns a remover. Do the same keyed by the window: a module-level `WeakMap<Window, owner token>` (WeakMap rather than Map, so a closed iframe window is collectable) in e.g. src/util/url-owner-registry.ts (DOM-free, not exported from entries). `connect()` claims the window: if claimed by another live adapter -> `console.warn('[EngineHistoryAdapter] ... another engine already owns the URL of this window; this engine will not sync it')` once and stay inert (still returns normally so createEngine succeeds); `disconnect()` releases ONLY when it is the owner (idempotent), so destroying the second engine never frees the first's claim. Release must also happen on the createEngine failure path and when engine.destroy() is called without the returned destroy() (the `destroyed` listener path :322-326). The module is part of the index+runtime shared chunk, so `shared-singletons.spec.ts` semantics hold (one registry whichever entry is imported); the lint, metadata and configuration-api builds never import it. Existing similar 'second engine' precedent: factory warns when creating a second live engine on a shared eventbus (`_liveSharedEngines`, engine-factory.ts:179-183).

**Implication**

Implements S3's 'factory warns on a second' without factory-level state; add a published/ shared-singletons assertion only if the registry can be reached from both entries (it can, same chunk).

#### DOM-free entry constraints (what must stay out)

**Detail**

Hard rules from CLAUDE.md and tests: every module reachable from configuration-resolver.ts must not import jquery/lottie-web (guarded by src/test/unit/lint/node-environment.spec.ts and published/lint-entry.spec.ts). So: route validation/resolution module imports only types, @util/find-closest-names.ts, @util/guards/*, @operation/helper/deep-copy.ts (already imported). NOT allowed there: anything from @adapters, @controllers, the engine, engine-services.ts (note lint-configuration.ts DOES import `createUnavailableServices` from '@/engine-services.ts', which imports ParameterRegistry; so engine-services.ts is already in the lint graph and must stay jquery-free: adding `navigateToRoute` there is fine only if it adds no value imports). Type-only references to `JQuery` are erased. The route types in configuration/types.ts are re-exported type-only by lint.ts and configuration-api.ts (`export type *`), and the DOM-free .d.mts get a structural JQuery banner (tsdown.config.ts:60-72), so route types must not mention DOM types. The fluent routes methods go in configuration-factory.ts which configuration-api.ts already re-exports; no jquery. The unknown-route lint rule and any route-name collection must live in src/lint/ using only plain data. The history adapter (window/history), the engine route index, and `navigateToRoute` operation implementation stay out of lint/metadata/configuration-api: they are only reachable from index.ts/runtime.ts. tsdown aliasPlugin (tsdown.config.ts:8-28) lacks an `@adapters` entry (and lists `@importer` twice); alias resolution works today anyway (engine-factory imports '@adapters/index.ts'), do not rely on adding a new alias; if the planner adds any new alias keep tsconfig.json, vitest resolve.tsconfigPaths and tsdown in sync as CLAUDE.md demands.

**Implication**

Planner must put route resolution in a dedicated DOM-free module and add a node-environment spec case that resolves a config with routes under mocked jquery/lottie-web.

#### Public exports and package surface

**Detail**

src/index.ts and src/runtime.ts both `export * from '@adapters/index.ts'`, `export * from '@configuration/types.ts'`, `export * from './types.ts'`, `export * from '@operation/index.ts'`, `@eventbus/events/index.ts`; so a new adapter class, route types, engine option types, the operation and the new event types are exported from BOTH with no edit to index.ts/runtime.ts beyond the adapters barrel line (src/adapters/index.ts). `src/lint.ts` exports types via `export type * from '@configuration/types.ts'` and explicit lint types; if a new lint option is added (none needed for routes) extend ILintOptions in src/lint/types.ts. `src/metadata.ts` unaffected (operation metadata regenerates; PARAMETER_TYPES, if extended, is exported from index, runtime and metadata). `src/configuration-api.ts` needs no edit (configuration-factory.ts is `export *`). package.json `exports` map (./runtime, ./metadata, ./configuration-api, ./lint) needs no change; `sideEffects:false` is unaffected because no module registration at import time is added. `npm run check:types` guards published declarations (the new `IRouteConfiguration` types must be self-contained, no DOM types in DOM-free entries).

**Implication**

Export plumbing is nearly free; the work is in tests (published/ specs, check:types) and docs, not in index files.

#### Resolved route model and engine-side data (supports H3)

**Detail**

IResolvedEngineConfiguration is passed to the engine constructor (EngineClass(resolvedConfiguration, eventbus, timelineProviders, localeManager, timelineProvidersByUri, localesReady, options), engine-factory.ts:292-300), so adding `routes` to it needs no constructor signature change and custom engines receive it automatically. Hand-built resolved configs exist in src/test/integration/engine-smoke.spec.ts:~60-98, src/test/unit/engine-factory-create-timeline-providers.spec.ts and src/test/unit/performance/timeline-benchmarks.spec.ts; making `routes` required in IResolvedEngineConfiguration forces edits to those (like `timelineFlow: undefined` today); making it optional with `?? []` in the engine avoids that churn. The engine already builds per-timeline lookups in `_createTimelineLookup` (eligius-engine.ts:1754-1772: timeline cache, schedules, progress index), the natural place to build a per-timeline sorted `Float64Array`/array of route positions (+ names) once at init; `currentRoute` is then a binary search over that array for `engine.position` on `_currentTimelineUri`, O(log n), no allocation, and can be evaluated only when the `time` event fires (ticks every 100 ms for RafPositionSource) rather than per display frame; emit `routeChange` only when the index changes. The resolver should output `{name, timelineUri, position, label?, translationKey?, menu?}` so the engine never re-derives positions from actions (an action route's position = that TimelineAction.duration.start after resolveDuration).

**Implication**

H3 holds structurally: the cost is one binary search per position update and an equality check, far below the 16 ms budget, provided the index is built once and no objects are created per tick.

#### S4: NavigationController from routes (config-side facts only)

**Detail**

Controllers only receive `(eventbus, services)` in attach (IController, CLAUDE.md), and IEngineServices has no route access, so a menu built from `routes` needs `services.getRoutes()` (or similar) plus `services.navigateToRoute`; both have to be added to the interface, `EngineServices`, `createUnavailableServices` and `createMockServices` (see operation finding). Controller metadata and `configurationKeys` are checked by src/test/unit/controllers/configuration-keys.spec.ts against generated metadata; removing a controller (`RoutingController`) requires removing it from src/controllers/index.ts (:19-26), regenerating src/controllers/metadata (gitignored) and src/controllers/README.md, removing its spec src/test/unit/controllers/RoutingController.spec.ts, checking src/importer/eligius-resource-importer.ts (references NavigationController at :198 for createInstance('LabelController')), `built-in-names.ts` (derived from generated metadata, so automatic), and the lint conformance specs. Removing a built-in controller name is a Breaking CHANGELOG entry (the inverse of the 4.4.0 'CanvasController is a built-in name' note).

**Implication**

S4 is a separate phase from deep links/back-forward; it depends on the services additions from phase 1 only if navigateToRoute lands there.

#### Testing and generated-file obligations

**Detail**

Per CLAUDE.md: write specs first; units under src/test/unit/{configuration,lint,adapters,...} mirroring src; new fixtures should go through src/test/fixtures (createMockServices needs the new services members; lint-configuration-factory.ts `createValidConfiguration()` is the base for lint specs). Spec files that must change or be added: configuration-resolver.spec.ts (routes errors with exact path strings; remove timelineFlow lines 64, 1217, 1233), lint-configuration.spec.ts (+E330, E001 route path extraction, TOP_LEVEL_KEYS), seeded-corpus.spec.ts, resolver-parity.spec.ts, node-environment.spec.ts (resolve with routes under mocked jquery), published specs (lint-entry), src/test/unit/configuration/api (fluent), adapters spec for the new adapter (jsdom pushState/replaceState/popstate dispatch; `vi.stubGlobal` not needed because the window is injected), engine-factory spec (option wiring, second-owner warning, destroy removes listeners), engine-eventbus-adapter.spec (routeChange forwarding), events metadata, operations README conformance, `npm run metadata && npm run generate-schema` regeneration, `npm run check:types`, `npm run test:published`, Biome/Oxlint (`void` for un-awaited promises; adapter listeners returning promises need `void`).

**Implication**

A checklist for each roadmap increment; the generated artifacts (operation/controller/event metadata, jsonschema) are never hand edited.

### Hypothesis verdicts

H1 (seek rebuilds everything): not tested from this area; relevant config facts only: init actions run once in init (eligius-engine.ts:1309-1318) and `initialized` is emitted after them, so a deep link navigation queued from `initialized` runs after init actions and before any start. Seek runs reconciliation outside the transport queue (eligius-engine.ts:938-950), so operations started by a seek do not hold the queue. H2: partly supported by config structure: action target = TimelineAction.duration.start after `resolveDuration`; several timeline actions may share a name (progress index handles it, eligius-engine.ts:~712-735) so the `action` route MUST define an ambiguity rule; actions sharing a start are not distinguished by a route (it targets a position). H3: supported structurally (resolved routes pre-sorted per timeline, index built next to `_createTimelineLookup` at :1754, binary search per position update, no allocation); not measured. H4: not evaluated here, but note `engine.seek` silently ignores positions greater than `source.getDuration()` (:933-935) and config `timeline.duration` is not validated against the real source duration, so for video timelines route position checks against `timeline.duration` are best-effort. H5: supported for the config side: `timelineFlow` is unused outside types/resolver/lint list and two tests; RoutingController/NavigationController are the only users of events push-history-state, navigate-to-video-url, request-current-navigation, highlight-navigation, request-video-url, before-request-video-url, request-current-video-position, video-complete and request-video-cleanup (grep over src), and RoutingController is the only user of `before-request-timeline-uri` and thus of `RequestVideoUriInterceptor` registered in engine-factory.ts:265-270; the Eligian DSL part was not checked in this area.

### Hazards

- extractPath only recognises paths whose first segment is in TOP_LEVEL_KEYS (src/lint/lint-configuration.ts:136-150): forget to add 'routes' and every route error is reported as E001 with an empty path.
- Resolver mutates the input configuration (placeholder resolution in place); lint deep-copies first. Route validation must read post-placeholder values and must not throw after event actions were registered: keep it before the registration loop so a rejected configuration leaves nothing registered.
- Timeline action names are not unique; an `action` route to a duplicated name is ambiguous. Likewise two routes at one position on one timeline make currentRoute and the URL ambiguous. Decide and test both.
- Timeline `duration` in configuration is unvalidated and, for video timelines, differs from the source's real duration; engine.seek silently returns for position > source duration. Route position checks are best-effort.
- Deadlock: navigateToRoute (or any operation) must not await engine.navigate(): init actions are awaited inside the init task on the transport queue (eligius-engine.ts:1309-1311, _schedule :1678-1700). Fire-and-forget with error reporting through engine-command-error/engine error path.
- A listener on engine 'initialized' runs inside the init task; calling engine.navigate() there queues behind it (fine) but awaiting it there would deadlock.
- pushState/replaceState fire no popstate/hashchange but assigning location.hash does and creates a history entry: never write the hash with location.hash. Listening to only popstate or only hashchange may miss manual hash edits in some browsers (unverified here): listen to both and de-duplicate by decoded name.
- decodeURIComponent throws on malformed escapes (%E0%A4%A); a hand-typed URL must not crash the adapter. Route names containing '/', '#', '%' or spaces need encodeURIComponent on write.
- Adapter disconnect must happen in all of: engine.destroy() without the returned destroy() (the 'destroyed' listener), returned destroy(), createEngine failure path, and releaseEngine; and must release window ownership only if it is the owner, or destroying a second (inert) engine would free the first engine's claim.
- Window-ownership registry must be keyed by the factory's Window (WeakMap<Window, ...>), never by the global window, and by window not by factory instance (two factories can share a window); module state is shared by index and runtime only because they are one tsdown build.
- Adding members to IEligiusEngine and IEngineServices is a Breaking type change (hand-written test doubles in src/test/unit/adapters/*.spec.ts, eligius-engine-*.spec.ts, createUnavailableServices, createMockServices); CHANGELOG under a new 4.5.0 section.
- ParameterType additions require edits in PARAMETER_TYPES (public export) and parameterTypeMap (exhaustive Record); the metadata generator fails on unknown parameter types.
- ts-json-schema-generator: avoid definition names containing JQuery, HTMLElement, Element, Node, Document, Window, Event, DOM, CSS (isExternalType substring match) in operation-data types; for the configuration schema a discriminated union with `never` optionals is needed to express action XOR position.
- NavigationController and RoutingController read the global window (navigation-controller.ts:148, routing-controller.ts:88-252), which breaks the per-factory-window rule; do not copy that into the new code.
- jsdom: location.hash assignment may fire hashchange but pushState does not fire anything; tests must dispatch events manually and must not rely on location.hash writes.
- `init()` must not gain `routes: []` (would change generated configs); `getConfiguration`/syncInPlace match array entries by `id` else index, routes have no id.
- A route label or name starting with template:, json: or config: is substituted by resolvePlaceholders before validation.
- Removing the legacy event files requires `npm run events-metadata` to regenerate types.ts; the generator fails if an event file is not exported from src/eventbus/events/index.ts, and a removed file must be removed from that index too.

### Open questions

- Ambiguity policy: reject an `action` route when its name matches several timeline actions on that timeline, or take the first by start? (Recommend reject, with path.)
- Tie policy for two routes at the same position on one timeline: warn via onWarning and let the first declared win currentRoute, or reject?
- Does scrubbing/seeking (timeline-seek-request, progress bar) across a route boundary push or replace? Under D3 only 'navigation' pushes; confirm that seek is not navigation.
- Should the resolver reject a leftover `timelineFlow` key with a migration message, or ignore it?
- Operation vs services: `services.navigateToRoute(name)` (per-engine, preferred) or a `route-navigate-request` eventbus command (consistent with seek/play commands but hits every engine on a shared bus)?
- Resolved config: make `routes` required (cleaner, edits to 3 hand-built test configs) or optional (`?? []`)?
- Factory option name and shape: `history`, `urlSync` or `routing`; boolean or object (hash prefix, title updates, `replaceInitial`)? Should absence of routes in the config with the option on warn once or stay silent?
- When no hash is present at init, should the adapter replaceState the first route's hash so a reload lands there, or leave the URL untouched until a route is entered?
- Does the engine event `routeChange` carry a cause (recommended) and what is the exact set (navigate, playback, seek, switch, init, history)? Is `navigate(name, {cause})` public or is the history guard internal to the adapter?
- Should routes carry menu data (`label`, `translationKey`, `menu` flag) in the typed schema now (S4) or only the minimal {name, timelineUri, action|position} in phase 1 with menu fields added later (additive, minor)?
- Should `removeTimeline()` in the fluent API refuse or cascade when routes reference the timeline?
- Real-browser behaviour of popstate vs hashchange for manual hash edits and anchor clicks needs a manual check (checklist) because jsdom cannot show it.
- Eligian repo (H5, DSL expressing routes): not inspected in this area; whoever covers dependents should confirm whether Eligian reads `timelineFlow`, RoutingController or the legacy events.
