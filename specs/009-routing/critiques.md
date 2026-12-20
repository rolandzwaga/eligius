# 009 critiques

Three adversarial critics, 2026-12-20. Scores: navigation A=5 B=4, api A=6 B=5, value A=7 B=4.

## Lens: navigation

NAVIGATION SEMANTICS: where each plan lands on the wrong place or corrupts browser history. I checked the plans' semantics tables against src/eligius-engine.ts, base-position-source.ts, raf-position-source.ts, video-position-source.ts, scroll-position-source.ts and engine-factory.ts.

**Preferred:** Hybrid, built on Plan A's scope and emission timing. Take A's phase 1 scope, its routeChange emission at reconcile time inside _seekSourceAndReconcile and after `_lastPosition = target` in the switch (no playback race), and its URL rollback on rejection. Add B's engine-level cause ('history' and 'playback' through navigate options), so the origin of a navigation never depends on adapter bookkeeping, plus B's URL-safe names and B's reading of the hash at 'initialized'. Neither plan is buildable as written: A can push from a popstate under supersession, and B loses the user's push whenever end operations take longer than a tick, and its continuation design stalls at a natural end.

#### Plan A: score 5/10

**Fatal flaws**

- A popstate can push a history entry, which truncates Forward history. The adapter calls engine.navigate() with cause 'navigate' and tells its own navigations apart only by the name in `_ownTarget`. Plan A says: a 'navigate' routeChange whose name is not _ownTarget is pushed (1.6 test 'given an own navigation pending to intro and a host navigate(chapter-2) winning ... then pushState is called'). A cross-timeline navigation is not cancelled by a later position token. `_switchTimeline` (eligius-engine.ts:1101-1200) checks only `_destroyed` and `playToken` after it starts, so it runs to `_lastPosition = target` (l.1191), where Plan A emits routeChange. Failing scenario: entries E1 #/intro, E2 #/chapter-2 (main), E3 #/appendix (extra). The user presses Back twice quickly. Popstate 1 starts navigate('chapter-2'), a cross-timeline switch that awaits `_prepareProvider` and the end operations (l.1131, l.1148). Popstate 2 sets _ownTarget='intro'. The first switch then completes and emits routeChange(chapter-2, appendix, 'navigate'). 'chapter-2' is not _ownTarget, so the adapter calls pushState('#/chapter-2') while the browser is on E1. E2 and E3 are destroyed, and a new entry is added. navigate('intro') then replaces it with #/intro, which leaves two adjacent #/intro entries. The same corruption follows when an own deep-link navigation into a slow-to-prepare video timeline (init waits for canplay) is overtaken by an anchor click. The cause has to reach the engine (B's 'history' cause), not live in adapter bookkeeping.

**Major issues**

- The initial hash goes stale. Plan A reads and keeps the hash at connect() (1.6), which happens before engine.init() (engine-factory.ts:318), and applies it on 'initialized'. The layout template, and with it the anchor menu, is rendered synchronously in init() (_createLayoutTemplate, l.1220). Video init can wait seconds for canplay. If the user clicks an anchor in that window, the click's navigate is queued behind the init task. The 'initialized' handler then calls navigate(staleInitialHash), which bumps the token and supersedes the click (l.939 pattern), and its routeChange (name === _ownTarget) replaces the user's freshly pushed #/clicked entry with the stale route. A popstate before init() is even called makes navigate reject ('call init() first') with no recovery.
- Back to an entry whose hash is empty or not a route does nothing. parseRouteHash returns null for '', '#', '#/' and foreign hashes, and the handler ignores null. If the first route is not at 0, or the page loaded with #section, the initial entry carries no route hash. Plan A writes nothing at init when currentRoute is undefined, and leaves foreign hashes alone. After a navigate push, Back returns to that entry and the engine stays on the pushed route while the URL shows the old state. A second Back leaves the page.
- Seeks and playback replace the current entry, which creates adjacent duplicate entries and therefore dead Back presses. Example: E1 #/intro, navigate pushes E2 #/chapter-2, then the user scrubs back into intro (cause 'seek' replaces E2 with #/intro). Back to E1 finds name === currentRoute.name and is ignored, so nothing visible happens. The same happens after a rejected anchor navigation: the browser already pushed the entry, Plan A restores it with replaceState(currentRoute), and two identical entries remain. The plan never considers duplicate adjacent hashes.
- There is no way to make a configuration-driven navigation replace. Phase 2's navigateToRoute is always cause 'navigate', so any navigateToRoute in a timeline action, event action or init action pushes an entry on every playthrough. That violates D3 ('only navigation the user starts pushes'). Such an action also re-fires on every seek or deep link that reconciles into its range (seek starts covering actions, l.2138-2153), which can cause navigation ping-pong. Plan A gives navigate() no cause or replace option.
- A rejected own navigation can write the URL during destroy. 'destroyed' is emitted only after destroy() has awaited all end operations (eligius-engine.ts:1585-1591, emit at l.1644). The adapter is disconnected synchronously only on that event, or in destroyEngine. When engine.destroy() is called directly, a popstate in that window starts navigate, which resolves with no effect. `_navigateOwn` then 'replaceStates the hash of currentRoute when it differs', reverting the user's Back on a dying engine. This contradicts 'destroy leaves the URL alone'.
- History API rate limits are ignored. Every scroll crossing (ScrollPositionSource reports each scroll event as 'playback'), every keyboard step across a boundary and every loop wrap calls replaceState. WebKit and Firefox throttle the history APIs (on the order of 100 to 200 calls per tens of seconds) and throw SecurityError beyond that. Scrubbing back and forth over one route boundary, or a short looping timeline, reaches the limit. The writes are not try/caught or coalesced, so the hash silently goes stale.

**Minor issues**

- Test 1.3 'navigate(chapter-2) then navigate(intro) in the same tick ... exactly one routeChange navigate fired' is wrong. currentRoute is already intro after init and the first navigate is superseded before it reconciles, so zero routeChanges fire.
- Test 1.8 'right arrow ... actions are dispatched from 5' contradicts the engine. After navigate and start(), `_reconcileNextPosition` is true (l.836) and KeyboardStepSource does not emit on activation, so the first key press goes through the reconcile branch (l.1954-1960), which uses skip semantics, not dispatch.
- Plain anchors do not do what the table claims for 'navigate to the current route'. Clicking an anchor whose fragment equals the current hash fires no hashchange, so there is no rewind to the route start.
- Any '#/x' is claimed as a route. A host app that uses hash routing in the same window (Vue or Angular hash mode) has its routes 'restored' to currentRoute with a warning, so the adapter fights the host router.
- The equality check `location.hash === '#/'+encodeURIComponent(name)` misses equivalent encodings. Browsers leave characters such as ':' and '@' unencoded in fragments, while encodeURIComponent encodes them, so the adapter makes redundant writes.
- routeChange('init') fires for intro before the deep-link navigate, so menu highlighters flash intro.
- A second engine stays inert forever, even after the owning engine is destroyed. Only engines created later can claim the window.
- A deep link to a route at 0 starts that route's actions while the engine is stopped (navigate reconciles), whereas a load without a hash starts nothing until start(). The pre-start screen therefore differs between the two loads.

**What is good**

- routeChange for seek and navigate is emitted inside _seekSourceAndReconcile, right after `_lastPosition = position` (l.999) and before any source tick can be dispatched. The plan has an explicit test that no 'playback' routeChange overtakes the 'navigate' one, which is exactly the race Plan B falls into.
- navigate is one queued task that decides between seek and switch at run time, with a duration check at run time that rejects instead of the silent no-ops at l.935 and l.986.
- A cross-timeline navigate keeps the play state, so a deep link never autoplays (switchTimeline always activates at l.1194-1199). The duration and seekability checks run before the old source is deactivated, so a failed navigation leaves the current timeline untouched.
- After a rejected navigation the URL is restored to currentRoute; Plan B does not do this.
- Natural end keeps the route while the source resets to 0 (base-position-source.ts:194-207), and the loop wrap goes through _onTimeHandler (raf-position-source.ts:296-308), so the hook placement is right.
- The fake-window tests prove the adapter never touches the global window, and a real-jsdom test checks that history.length does not grow during playback.
- The scope is small enough to verify.

#### Plan B: score 4/10

**Fatal flaws**

- A user's navigate loses its history push when the engine is playing and end operations are asynchronous. Plan B emits the navigate routeChange only after seek-style post-processing ('wait unless superseded, then emit seekComplete, request the seek frame, emit time, and set the route', 1.4; its test pins 'seekStart, seekComplete, time and routeChange' in that order). It also hooks _onTimeHandler with cause 'playback'. While seek() awaits `step.reconciled` (eligius-engine.ts:951), the end operations run first and the starts wait for them (_runEndsThenStarts). Only `source.seek` is shielded by `_seekDepth` (l.1942-1947), so a playing RAF source keeps ticking every 100 ms through _onTimeHandler (l.1950-1971). The first tick inside the target route emits routeChange(target, prev, 'playback'), and the adapter replaces the entry. When the navigation settles, the route has not changed, so the 'navigate' routeChange is deduped away and nothing is pushed. Any navigation whose end operations await something for more than one tick therefore creates no Back entry, which breaks D3 and the 'Back/Forward between places' goal. The same applies to cause 'history', where it is harmless, but the 'navigate' push is lost.
- The designed replacement for autoNext does not work on the very path it targets. The continuation is a timeline action at the end of the timeline that runs navigateToRoute {cause: 'playback'}, and cross-timeline navigate activates the new source only if the previous one was 'active', 'captured before deactivate' after `await _prepareProvider` (l.1131). At a natural end the source deactivates itself synchronously in the same callback that reports the final position: RafPositionSource setPosition(duration), then emitBoundary('end'), then deactivate() (raf-position-source.ts:296-310), and VideoPositionSource `_handleEnded` does setPosition(duration), emitBoundary('end'), deactivate() (video-position-source.ts:755-773). When the continuation action is crossed by that final report, which is the norm for video (timeupdate about 4 Hz, the last report comes from 'ended') and for RAF with a tickInterval that skips the action's window, navigate runs synchronously up to its first await (_schedule runs idle tasks at once, l.1691), the source is deactivated before the task resumes, wasPlaying is false, and the presentation stops on 'finale' instead of continuing. Test 3.5 would pass only with 100 ms RAF ticks that land exactly on 59.9.

**Major issues**

- A rejected history navigation leaves the URL wrong, and the dedupe then makes it stick. The adapter only 'catches and console.warn's' a rejected navigate, for example a route past the video duration on Back or on a deep link, with no replaceState back to currentRoute. The URL shows #/appendix while the engine stays on chapter-2. The popstate dedupe is 'skip if the name equals the last handled name', and writes are recorded only when one happens. After the rejection, last handled stays 'appendix', so a later Back or Forward to another #/appendix entry is skipped silently. The same staleness follows when a route change writes nothing: a switch to a timeline without routes (route undefined) or a 'history' routeChange.
- navigate 'sets the route exactly to the target route' when it settles, whatever the position is by then. If playback has already crossed into the next route during the settle wait, currentRoute is forced backwards (a 'navigate' push of the target), and the next tick flips it forward again ('playback' replace). That makes two history writes and a currentRoute that disagrees with the actions.
- Back to an empty or foreign-hash entry is ignored ('foreign or empty → ignore'), so the same dead-Back problem as Plan A applies to the page's initial entry when no route is at 0 or the page loaded with #section.
- Duplicate adjacent entries from seek and playback replaces produce dead Back presses, as in Plan A: E1 #/intro, push E2 #/chapter-2, scrub into intro (replaced with #/intro), Back to #/intro is deduped or lands on the current route, so nothing visible happens.
- navigateToRoute defaults to cause 'navigate', so the same operation in a timeline or event action pushes on every playthrough unless the author remembers cause 'playback'. Any navigateToRoute in a timeline action also re-fires when a seek or deep link reconciles into its range, because covering actions start on seek. A deep link or scrub into the continuation window yanks the viewer to another timeline. No lint rule (E330 checks names only) warns about either problem.
- History API throttling (WebKit and Firefox throw SecurityError after roughly 100 to 200 calls in tens of seconds) is unaddressed. This is worse here because Plan B explicitly makes every scroll crossing a replaceState.
- The scope is too large for the lens. Phases 3 and 4 (NavigationController rewrite, removal of ten events and the interceptor) add no navigation correctness and multiply the regression surface of an engine change (_switchTimeline gets a second activation policy) that is already risky.

**Minor issues**

- The 'Rapid Back, Back' row claims the first navigation 'emits nothing'. That holds only if it has not started running: a cross-timeline switch that is already running is not cancelled by the position token (l.1101-1200) and emits its own routeChange. With cause 'history' this is harmless, but the table is wrong.
- The 'Natural end' row says the source resets 'without an update'. RAF and video both report the duration first (raf-position-source.ts:296, video-position-source.ts:766), so a route at exactly the duration is entered at the end.
- Scroll restoration is discussed for reload only. With history.scrollRestoration 'auto', Back and Forward also restore the document scroll offset saved with each entry, which competes with the adapter's navigate for a ScrollPositionSource on the document scroller.
- The initial hash is read on 'initialized', which is better than Plan A. But a popstate arriving before init() is called still rejects, and the result is only a warning.
- Any '#/x' is claimed, which fights a host hash router, as in Plan A.
- The second engine stays inert even after the owner is destroyed.

**What is good**

- The navigation's origin travels through the engine as a cause (INavigateOptions.cause 'history'), so a popstate-driven navigation can never push, even when it is superseded mid-switch. This is the correct fix for Plan A's fatal flaw.
- The URL-safe name pattern removes all encoding and equality pitfalls and keeps '/' free for the D1 offset extension.
- The initial hash is read at 'initialized' time, not at connect, which avoids Plan A's stale-hash supersession.
- Run-time branch decision, keeping the play state on cross-timeline navigate, exact seek also at 0, routeChange announced before activation so blocked autoplay still leaves the route set: same strengths as Plan A.
- Two fake windows test the per-window registry, and the manual browser checklist covers popstate/hashchange ordering, which jsdom cannot show.
- Cause 'playback' as an explicit replace option for automatic continuations is the right concept, even though the continuation mechanism built on it is broken.

### Things to cut

- B's continuation timeline action pattern (navigateToRoute {cause:'playback'} at 59.9 s) as the autoNext replacement. It stalls at a natural end (raf-position-source.ts:296-310, video-position-source.ts:755-773). If continuation is wanted, drive it from the engine's timelineComplete with an explicit 'resume' policy.
- B's 'set the route exactly to the target route' override after the navigate settles. Derive the route from the reconciled position only.
- B's ordering 'seekComplete, time, then routeChange' for navigate. Emit the route at reconcile time, as Plan A does.
- B's popstate dedupe by 'last handled name' as persistent state. Dedupe only the paired popstate and hashchange of one traversal, for example by comparing with the hash value seen in the immediately preceding event within the same task.
- A's _ownTarget-based push or replace decision in the adapter. Replace it with a cause passed into engine.navigate.
- B phases 3 and 4 (NavigationController rewrite and the removal of ten legacy events) from the routing delivery. They are orthogonal to navigation correctness.
- routeChange('init') before a deep link (A and B). Either suppress it when a deep link is pending, or accept the menu flash and document it.

### Things missing

- An explicit rule and tests for Back or Forward to an entry with an empty, '#/' or foreign hash. Today both plans ignore it, so Back to the page's initial entry is dead. Proposal: treat an empty or '#/' hash on traversal as 'go to the timeline-0 start, or to the first route', and tag the initial entry with replaceState even when no route is at 0 (for example '#/' plus a state marker).
- Handling of adjacent duplicate entries caused by seek and playback replacing a pushed entry. Either do not overwrite an entry that was created by a push, and push on the next navigate instead, or make Back to an equal-name entry rewind to that route's start. A test such as 'navigate, scrub back across the boundary, Back' must show a visible effect.
- A test where two popstates arrive while a cross-timeline navigate is in flight (deferred _prepareProvider), asserting that history.length and the forward entries are unchanged and that pushState is never called.
- A test where a navigate runs on a playing engine with a slow async end operation (longer than one 100 ms tick), asserting that exactly one 'navigate' routeChange fires and that exactly one push happens.
- Coalescing or throttling of replaceState, and try/catch around history writes, for scroll, keyboard and loop sources, with a test that sends 500 boundary crossings in a few seconds.
- A rule for navigateToRoute inside timeline actions: it re-fires on every seek or deep link that reconciles into its range. Add a lint warning, or restrict it, and give it a non-pushing default when it is not in an event or DOM-listener action.
- A policy for a host page that uses its own '#/...' hash router in the same window, for example a configurable prefix such as '#!/' or '#/eligius/'. Without it the adapter warns and rewrites the host's routes.
- A takeover rule when the URL-owning engine is destroyed while a second inert engine with URL sync is alive.
- Behaviour when popstate or hashchange arrives before init() is called: queue the hash for 'initialized' instead of calling navigate, which rejects.
- Scroll restoration on Back and Forward, not only on reload, for scroll timelines on the document scroller.

### Recommendations

- Make the origin an engine input: navigate(name, {cause: 'navigate' | 'history' | 'playback'}). The adapter pushes only for routeChange cause 'navigate' and never infers it from names. Add a regression test: 'given a cross-timeline history navigate superseded by a second popstate, then no pushState is called'.
- Emit routeChange at the moment the engine commits the position: in _seekSourceAndReconcile right after `_lastPosition = position` (eligius-engine.ts:999), and in _switchTimeline right after `_lastPosition = target` (l.1191). Never emit it in the seek() .then chain, which runs after the step.reconciled await (l.951) while ticks are already being dispatched.
- Decide 'resume after a cross-timeline navigate' from the play state at navigate CALL time, combined with the play token, not from previousSource.state after `await _prepareProvider`. A source that deactivated itself at a natural end in the same callback would otherwise read as 'not playing'.
- On a rejected navigation (own or history), always replaceState back to currentRoute and clear every dedupe state; on destroy, set a 'disconnected' flag before any async step so that no write happens after destroy() is called (directly or through the factory).
- Read the initial hash at 'initialized', and drop it if a popstate or hashchange has already been handled since connect().
- Handle traversal to an empty, '#/' or initial entry explicitly (navigate to the first route of timeline 0, or to position 0) instead of ignoring it, and tag the initial entry on init even when currentRoute is undefined.
- Coalesce replace writes, at most one per animation frame or per 250 ms with a trailing write of the latest route, and wrap every history call in try/catch with a one-time warning.
- Reject or warn in the resolver for an action route to a zero-length action, because seek never starts it: coversPosition is start <= p < end.
- Keep phase 1 to deep links and Back/Forward, as in Plan A. Defer the menu rebuild and the legacy removal until the history semantics have passed the manual browser checklist in Chrome, Firefox and Safari, including the double-Back, scrub-then-Back and iframe cases.

## Lens: api

API, tooling and project rules: public API shape and naming, configuration types and schema generation, resolver JSON paths, linter and conformance, fluent API, generated metadata, exports and DOM-free entries, window injection, removals, Eligian impact, docs, and jsdom testability.

**Preferred:** Hybrid on Plan A's base. Plan A's phase 1 is the right scope and has fewer public-API commitments. Take from Plan B: the `timeline-route-change` event name with a typed cause, the test-local controller pair for the add-controller-to-element test, the Eligian hand-off document and the browser checklist. Reject B's `cause` option on `navigate` and `navigateToRoute`, `ParameterType:routeName` (until Eligian's validator has it), `onRouteChange` and `addRouteListener`, and the required `IResolvedEngineConfiguration.routes`. Both plans must fix the problem that routes do not exist before `init()`, the timelineFlow lint path and the json-placeholder routes in the linter.

#### Plan A: score 6/10

**Fatal flaws**

- (none)

**Major issues**

- The adapter can go inert because routes do not exist yet when it connects. Increment 1.2 builds `_routesByName` and `_routeTables` in `_createTimelineLookup`, and that runs only from `init()` (`src/eligius-engine.ts:1229`; the constructor at :549 never calls it). The adapter, though, connects inside `createEngine` before `init()` (`src/engine-factory.ts:318`, `adapters.forEach(adapter => adapter.connect())`). Its `connect()` says 'inert and silent if engine.routes is empty' (1.5). If `engine.routes` is read from the lookup tables, every adapter goes inert and deep links never work. The 1.5 and 1.6 unit specs use a fake engine and cannot catch this; only the 1.7 integration spec would. The plan must say that `engine.routes` comes from the resolved configuration, which exists at construction, and not from the lookup.
- Phase 1 runs two hash systems side by side, and the plan does not address it. NavigationController stays as it is, and its `_initHistory` reads the GLOBAL `window.location.href` (`src/controllers/navigation-controller.ts:148`) and takes the first hash segment as a navigation entry id. With `routeHistory: true`, `#/chapter-2` is now a route name. NavigationController looks it up as a nav id, misses, and highlights entry `videoUrlIndex 0`. Its clicks go through `request-timeline-uri`, so they are cause `switch` and only replace: Back does nothing for menu clicks. The plan's own deferral makes a menu plus URL sync incoherent until phase 3, so the README must say 'do not combine NavigationController with routeHistory', or phase 1 must cover it.
- The phase 2 eventbus event name `route-change` breaks the project convention. CLAUDE.md, under Adding an event: 'Conventions: kebab-case names, category prefix (`timeline-`, `request-`, `language-`)'. Every engine-forwarded event in `src/eventbus/events/` has the `timeline-` prefix (`timeline-current-timeline-change`, `timeline-seeked`, ...). Its arg `cause: string` also throws away the literal union. The events generator copies the type text verbatim (`src/tools/code-generator/event-arg-metadata.ts:45-47`, `element.getTypeNode().getText()`), so Eligian's generated `timeline-events.generated.ts` would only see `string`.
- A defined `timelineFlow` gets a migration error with no path in the linter. 1.1 removes `'timelineFlow'` from `TOP_LEVEL_KEYS` and also throws `Invalid configuration at timelineFlow: ...`. `extractPath` only accepts a first segment in `TOP_LEVEL_KEYS` (`src/lint/lint-configuration.ts:156-163`), so E001 carries path `''`. That is exactly the failure the plan says the `TOP_LEVEL_KEYS` swap prevents for routes. Either keep `timelineFlow` in the set for the migration message or drop the resolver check. The schema already rejects the key (`additionalProperties: false`).
- The linter does not handle placeholders. `resolvePlaceholders` walks `routes` too, and the lint importer stubs an undeclared `json:` placeholder with `{}` (`src/lint/lint-importer.ts:123-124`, `placeholderValue('json', name, {})`). `"routes": "json:routes"` (or `config:`) therefore resolves to `{}` in the linter and gives a false E001 'not an array'. In phase 2, `collectRouteNames` would read nothing and E330 would fire for every `navigateToRoute`. The plan never decides whether `routes` may be a placeholder; it should reject a string `routes` with a clear path message, or the linter should skip route checks for placeholder values.
- Phase 2 `services.navigateToRoute` says failures are 'reported through the engine error path as engine-command-error'. `engine-command-error` documents its `command` as `'start'`, `'stop'`, `'seek'` or `'switchTimeline'` (`src/eventbus/events/engine-command-error.ts:6`) and is broadcast only by EngineEventbusAdapter (`engine-eventbus-adapter.ts:201`). Its doc and generated metadata need `'navigate'`, and the plan lists neither file.

**Minor issues**

- `@minimum 0` on `position` does nothing. I ran ts-json-schema-generator in the scratchpad with this repo's configuration options (`jsDoc: 'extended'`, `skipTypeCheck`, `additionalProperties: false`) on the exact union, and no `minimum` was emitted; the current schema has 0 `minimum` keywords. The `never` optionals are dropped rather than turned into `not`. Action XOR position still holds only because of `additionalProperties: false` on each anyOf branch. The plan's description ('anyOf with never optionals') is wrong, and a schema test should assert the behaviour.
- `routeHistory?: boolean` closes off the planned object form without a type break. The sibling option `input` (`src/types.ts:579`) is already an options object. Use `routeHistory?: boolean | IRouteHistoryOptions` or an object from the start.
- 1.6 reads the hash at `connect()`, during `createEngine`, but navigates on `initialized`. A host that sets or changes the hash between `createEngine()` and `init()` is ignored. Read it in the `initialized` handler.
- The 1.7 test 'a configuration the resolver rejects ... no window claim remains' is vacuous. The resolver runs before the adapter is constructed (engine-factory.ts: the engine and adapters are created after `createTimelineProvidersByUri`), so no claim ever exists on that path. Exercising the real catch path needs a failure after `connect()`, for example a later adapter's `connect` throwing.
- The 1.2 exit criterion 'no allocation verified by code review' cannot be tested. Nothing measures H3.
- Phase 2 `navigateToRoute` uses `ParameterType:string`. That is safe for Eligian (its `isTypeSingleCompatible` accepts `string`), but Eligian loses the completion and validation hint. A deliberate `routeName` type also needs the Eligian change B misses (see Plan B).
- Phase 1 leaves `RequestVideoUriInterceptor` registered for every engine (`engine-factory.ts:265-270`). With RoutingController gone, it broadcasts `before-request-timeline-uri` to nobody. This is harmless, but it is dead code that ships for another release.
- The Eligian migration note does not mention `packages/cli/scripts/generate-knowledge.ts:1121` ('`timelineFlow` is never emitted.'), which must change once the key is gone.

**What is good**

- Phase 1 meets the owner's two goals and nothing else. It removes only RoutingController, the one component that writes the same URL, so the blast radius of the breaking change is small.
- Route resolution lives in a dedicated DOM-free module. `routes` replaces `timelineFlow` in `TOP_LEVEL_KEYS`, so route errors surface as E001 with a path. There is also a `node-environment.spec.ts` case. All of this matches the project's DOM-free rules.
- It handles names that are not URL-safe with `encodeURIComponent` and with `decodeURIComponent` inside try/catch. It tests a route named `__proto__`. It uses a Map for duplicate detection.
- The window is injected everywhere. The adapter spec uses a fake window plus a spy proving the global `window.history` is never touched. A module-level `WeakMap<Window, ...>` holds ownership, and the adapter is disconnected synchronously next to `engineInputAdapter.disconnect()` (matching `engine-factory.ts:322-326` and `destroyEngine`).
- It names Eligian's real naming scheme (`timeline-action-${start}-${end}`, verified at `eligian/packages/language/src/compiler/transformers/timeline-transformer.ts:938`) and concludes correctly that Eligian must emit position routes.
- `IResolvedEngineConfiguration.routes?` is optional, which avoids churn in the three hand-built resolved configurations (`engine-smoke.spec.ts:69`, `engine-factory-create-timeline-providers.spec.ts:41`, `timeline-benchmarks.spec.ts:49`).
- The deferred phase 2 operation is fire-and-forget through per-engine services, which avoids the init-queue deadlock and the shared-eventbus fan-out.

#### Plan B: score 5/10

**Fatal flaws**

- (none)

**Major issues**

- The adapter can go inert, the same flaw as in Plan A. 1.3 builds `_routeTables` and `_routesByName` in `_createTimelineLookup`, which runs only in `init()` (`src/eligius-engine.ts:1229`). 1.6 `connect()` says 'if engine.routes is empty, warn once and stay inert', and the factory calls `connect()` before `init()` (`src/engine-factory.ts:318`). As written, every `urlSync` engine logs a spurious 'no routes' warning and never syncs. The fake-engine adapter spec (1.6) cannot catch it.
- The new `ParameterType:routeName` breaks Eligian's type checker, and the hand-off misses it. Eligian validates string arguments in `isTypeSingleCompatible` (`eligian/packages/language/src/compiler/operations/validation/parameter-types.ts:110-127`). It accepts `string` only when the parameter type contains 'string', 'className', 'selector', 'htmlElementName', 'actionName' or 'eventName', or matches a fixed regex list; `routeName` is in neither. Every `navigateToRoute("summary")` an author writes in Eligian would be a type error until Eligian adds `routeName`. The 4.3 hand-off lists only metadata regeneration and docs.
- The public API leaks URL-history policy as a 'cause'. `INavigateOptions.cause: 'navigate' | 'history' | 'playback'` and the configuration-level `navigateToRoute {cause: 'playback'}` make `TRouteChangeCause` mean 'what the URL adapter should do' instead of 'why the route changed'. A `'playback'` routeChange can now come from an operation, so NavigationController and host listeners cannot tell real playback from a scripted jump. `'history'` exists only for the adapter but is public on `IEligiusEngine`. The operation's `cause` also lands in the JSON schema and lint E120, so URL semantics enter every configuration and Eligian. A `{history: 'push' | 'replace'}` option (or an internal adapter flag) would keep `cause` truthful.
- The plan supports `routes: 'json:routes'` explicitly (1.1 test), and the linter then reports false errors. The lint importer stubs an undeclared `json:` value with `{}` (`src/lint/lint-importer.ts:123-124`), so the linter resolves `routes` to `{}` and reports E001 'not an array' at `routes`. `collectRouteNames` reads the raw string and finds no names, so E330 (2.4) fires for every `navigateToRoute`. The feature the plan tests in the resolver is broken in the linter, and no lint test covers it.
- Removing the legacy events breaks Eligian's test suite, and the hand-off misses it. `before-request-video-url` is the canonical 3-argument fixture event in `eligian/packages/language/src/__tests__/event-validation/argument-count-validation.spec.ts` (:34, :71, :88, :188), `argument-type-validation.spec.ts` (:34-119), `event-name-validation.spec.ts` (:43-87) and `event-action-integration/event-name-completion.spec.ts:187`, and it appears in doc examples in `completion/event-action-skeleton.ts:21,41`. The 4.3 hand-off mentions only MCP spec fixtures and LANGUAGE_SPEC, and 3.4 deletes the event in the same 4.5.0 release while Eligian pins 4.4.0 exactly.
- A defined `timelineFlow` gets a migration error with no path in the linter. 1.1 swaps `'timelineFlow'` out of `TOP_LEVEL_KEYS` and still throws `Invalid configuration at timelineFlow`. `extractPath` (`src/lint/lint-configuration.ts:156-163`) returns `''` for it.
- The API surface grows a lot for little gain. `IEngineServices` gains four members, including `onRouteChange`, which duplicates the engine emitter and widens `TServicesEngine` with `'on'`. `BaseController.addRouteListener` is added to a public class. A `routeName` parameter type is added to the public `PARAMETER_TYPES` (committed at `src/operation/metadata/parameter-types.ts`, imported by Eligian's `registry.spec.ts`). Each is a breaking or public addition the owner must keep; NavigationController could use the eventbus `timeline-route-change` through the existing `addListener`.
- Making `IResolvedEngineConfiguration.routes` required forces edits to three hand-built configurations (`engine-smoke.spec.ts:69`, `engine-factory-create-timeline-providers.spec.ts:41`, `timeline-benchmarks.spec.ts:49`) and to every custom resolved configuration, for no runtime gain: the engine can default to `[]`.
- 1.1 adds `IResolvedRoute.menu: boolean` 'fixed to true until phase 3', while the configuration field arrives only in 3.1. That ships a resolved field with no configuration counterpart for two phases, and its TypeDoc would describe a feature that does not exist yet.

**Minor issues**

- `@minimum 0` does not reach the schema with this repo's generator options (verified in a scratch run: no `minimum` emitted; the current schema has none). The union with `never` optionals works only through per-branch `additionalProperties: false`, not through 'anyOf/not'.
- The name regex `/^[A-Za-z0-9][A-Za-z0-9._~-]*$/` makes `encodeURIComponent` in the adapter dead code, and the semantics table writes `pushState(null, '', '#/' + name)` unencoded while the replace path encodes. Pick one.
- `urlSync?: boolean` cannot grow into the options object the open decisions already hint at (scrollRestoration, title) without a type change. The `input` option sets the precedent of an object.
- The 1.3 exit criterion 'the bench shows no measurable difference' depends on `npm run bench`, which is not a CI gate. The bench also has to reach the private `_onTimeHandler`. 1.6's '100% branch coverage' is likewise unenforced by tooling.
- The 2.4 test 'routeName $operationdata.target gives no E330' is correct only because W150 covers it. `navigateToRoute` resolves no chains, so the literal would be navigated at runtime. The test should assert that W150 fires, not merely that E330 is absent.
- The 1.7 test 'createEngine throws during resolution ... another engine owns the URL' is vacuous: the adapter is constructed after resolution (`engine-factory.ts:303-318`), so no claim exists on that path.
- 3.2 removes the public export `RequestVideoUriInterceptor` (`src/eventbus/index.ts:5`) and the built-in name `RoutingController`. Both are recorded, but phase 3 bundles them with a controller rewrite, so one increment touches about 17 files, against the 'small increments' rule.
- The hand-off omits `eligian/packages/cli/scripts/generate-knowledge.ts:1121` (the `timelineFlow` text).

**What is good**

- The eventbus event `timeline-route-change` follows the `timeline-` prefix convention and keeps the typed `cause`.
- The route-name pattern keeps `/` free for D1's later offset and gives Eligian a simple validator to mirror.
- It removes the whole legacy cluster (the video-url events, three coordination events, the interceptor, `navigation-data.ts`) with an exact file list. It also rewrites the `add-controller-to-element` json-sharing test with test-local controllers declaring `configurationKeys = ['json']`, which is more honest than reusing NavigationController twice.
- The replacement for `autoNext` through a timeline action (3.5) keeps D3 (replace, not push) and removes a controller-specific feature.
- The Eligian hand-off as a deliverable (4.3), the real-browser checklist as a recorded artifact (4.2), and `node-environment`/`lint-entry` published spec coverage for routes are all strong.
- The window injection, the `WeakMap` ownership registry and the synchronous disconnect in both destroy paths match the factory structure (`engine-factory.ts:322-326`, `destroyEngine`).

### Things to cut

- Plan B: `INavigateOptions.cause` and the `cause` parameter of `navigateToRoute`. Replace them with an internal adapter flag or a `{history: 'push' | 'replace'}` option, so `routeChange.cause` keeps meaning why the route changed.
- Plan B: `IEngineServices.onRouteChange`, `getCurrentRoute` and `BaseController.addRouteListener`. NavigationController can listen to `timeline-route-change` through the existing `addListener`, and a `getRoutes()` lookup is enough.
- Plan B: the new `ParameterType:routeName` in 4.5.0. Use `ParameterType:string` until Eligian's `isTypeSingleCompatible` accepts it, or ship both changes together.
- Plan B: the required `IResolvedEngineConfiguration.routes` (make it optional with `?? []`) and `IResolvedRoute.menu` before phase 3.
- Both: the resolver error for a defined `timelineFlow`. The schema already rejects it (`additionalProperties: false`), and once the key leaves `TOP_LEVEL_KEYS` the lint E001 path is empty anyway. Alternatively keep `timelineFlow` in `TOP_LEVEL_KEYS` for one release.
- Plan B: the `routes: 'json:routes'` support test, unless the linter is taught to handle it.
- Plan B: the route-lookup bench as an exit gate; a deterministic no-emission test is enough.

### Things missing

- Both: state that `engine.routes` comes from the resolved configuration (available at construction), not from `_createTimelineLookup`, which runs only in `init()` (`eligius-engine.ts:1229`). Adapters connect before `init()` (`engine-factory.ts:318`). Add a factory-level test with a real engine that the adapter is not inert after `createEngine`.
- Both: a decision and a lint test for placeholder routes. The lint importer resolves an undeclared `json:` to `{}` (`lint-importer.ts:124`), which turns into a false E001 and false E330 for every `navigateToRoute`.
- Both: update `src/eventbus/events/engine-command-error.ts` (its doc lists only start/stop/seek/switchTimeline) when `'navigate'` becomes a command value, and regenerate its metadata.
- Both: a schema test asserting that a both-target and a neither-target route fail through per-branch `additionalProperties: false`. ts-json-schema-generator drops `never` properties and ignored `@minimum` in my run with the repo's options.
- Plan A: phase 1 guidance or a guard for NavigationController combined with `routeHistory`. NavigationController reads the global `window.location.href` hash as a nav id (`navigation-controller.ts:148`) and its clicks only replace.
- Plan B: Eligian hand-off items for its event-validation specs, which use `before-request-video-url` as a fixture (argument-count, argument-type, event-name, event-name-completion specs, and `event-action-skeleton.ts`), and for `parameter-types.ts` `isTypeSingleCompatible` needing `routeName`.
- Both: an Eligian note on `generate-knowledge.ts:1121` (`timelineFlow` text).
- Both: a CLAUDE.md update to the lint code list (E330), the adapters list, the event list and the engine lifecycle section, scheduled in the increment that adds each item rather than at the end.

### Recommendations

- Base the work on Plan A's phase 1, but name the forwarded eventbus event `timeline-route-change` with `cause: TRouteChangeCause` (when phase 2 lands), following the CLAUDE.md event convention.
- Make `engine.routes` a plain getter over the frozen `resolvedConfiguration.routes` computed in the constructor. Build only the per-timeline tables in `_createTimelineLookup`. Add an integration assertion that the adapter is active right after `createEngine`.
- Keep `timelineFlow` in `TOP_LEVEL_KEYS` for 4.5.0 if the resolver keeps its migration error, or drop the resolver check and rely on the schema. Either way, add a lint spec for the path.
- Reject a non-array `routes` (including a placeholder string) with `Invalid configuration at routes: routes must be an inline array`, or make the linter skip route validation and E330 when `routes` is a placeholder. Test both the resolver and the linter.
- Give the factory option an object form from the start, `routeHistory?: boolean | IRouteHistoryOptions`, mirroring `input`.
- Keep `cause` truthful. The URL adapter decides push or replace from its own knowledge of which navigation it started (a pending own target, as in Plan A) plus cause `navigate`. Do not add `history` or `playback` options to the public navigate API.
- Defer removing the legacy events until the Eligian change is ready in the same window, and list every Eligian spec that uses them as fixtures in the hand-off.
- Use `ParameterType:string` for `routeName` in 4.5.0. Add a `routeName` parameter type only together with the Eligian validator change.
- Replace the two vacuous 'createEngine fails, no claim remains' tests with one that makes a later adapter's `connect()` throw, so the catch path at `engine-factory.ts:328-333` is exercised.

## Lens: value

VALUE AND SCOPE: does each plan deliver deep links and Back/Forward for linear presentations to the only real consumer (Eligian) first, with the least risk? What should be cut, what is missing for that goal, and are the estimates and increment sizes honest?

**Preferred:** Hybrid, built on Plan A. Use Plan A's scope and phasing, and borrow from Plan B: the explicit 'history' cause, kept internal or adapter-only rather than a configuration option, so the adapter needs no _ownTarget guessing; the URL-unreserved name rule, which removes decoding; and the 1.1/1.2 split. Also pull a minimal fire-and-forget navigateToRoute (services.navigateToRoute plus the operation; no E330, no ParameterType, no eventbus event) into phase 1. Without it Eligian's click navigation, the only navigation the only consumer has, never creates a Back entry. Plan B spends most of its time on work that is not the goal, puts the one real-browser check last, and adds a continuation pattern that likely breaks on the last RAF tick.

#### Plan A: score 7/10

**Fatal flaws**

- (none)

**Major issues**

- Phase 1 does not deliver Back/Forward for the only consumer's real navigation pattern. Eligian's navigate verb exists 'for hub <-> chapter timeline switching' (eligian packages/language/src/compiler/transformers/navigate-operations.ts:3). It compiles to a click-triggered `request-timeline-uri` (navigate-operations.ts:16,54). Plan A classifies every `request-timeline-uri` as cause 'switch', which only replaces. So in an Eligian presentation, hub -> chapter -> Back does not return to the hub. Plan A admits this in its risks ('Until phase 2 gives Eligian a route verb, Back does not return from those buttons') and still defers `navigateToRoute` to an optional phase 2. Under D3 these are clicks the user starts, so the D3 intent is broken for the main navigation mechanism of the only consumer. The only phase 1 workaround is hand-written `<a href="#/x">` anchors in the layout.
- The phase-1 menu workaround (anchors in layoutTemplate) silently does nothing unless the host turned on `routeHistory`. Navigation inside the presentation thereby depends on a host-side URL option. The layout is injected unsanitised (eligius-engine.ts:1275, `container.html(layoutTemplate)`), so the anchors survive. But with the option off, a click only changes the hash and no listener exists. The plan has no lint or runtime warning for this.
- Eligian-side enablement is marked optional or left out, so phase 1 has zero value to the only consumer when it ships. The Eligian standalone bundle builds `new EngineFactory(createBundleImporter(), window)` with no options (eligian packages/cli/src/bundler/runtime-bundler.ts:251), so `routeHistory` is never on. Eligian has no route grammar. Plan A's migration step 3 (route grammar) is 'Optional', and step 4 talks about a 'preview host', not the bundler that actually ships presentations. Phase 1's exit criteria should include the bundler opt-in and a minimal `route` element.
- The adapter's own-navigation bookkeeping is the riskiest piece and adds no value. Increment 1.6 decides push vs replace by matching `_ownTarget` against a later `routeChange`, with extra rules for 'a host navigate wins over a pending own navigation'. That is a race-prone inference of something the engine could simply state. Plan B's explicit `cause: 'history'` on navigate removes this whole class of bugs. Plan A rejected the simpler mechanism.
- Increment sizes are dishonest. 1.1 is 'half a day' for: four types, a validation module with about 13 path-cited checks, resolver wiring, the timelineFlow migration error, the TOP_LEVEL_KEYS swap, three test-file fixes, schema regeneration, a schema spec and lint, parity and node-environment cases. 1.6 (deep link, popstate/hashchange dedupe, unknown hashes, WeakMap ownership, 12 tests) and 1.8 (video, scroll and keyboard integration through a real factory, with video-element fixtures) are each also more than half a day. A realistic phase 1 is 6 to 7 days, not 4.5.

**Minor issues**

- Removing RoutingController (1.9) is cleanup, not goal work. The argument that it 'would fight the adapter' only applies if someone attaches a do-not-use controller. It costs spec rewrites (add-controller-to-element json sharing, memory-leak, the NavigationController.engine pair) inside the release-critical phase. Defer it to the cleanup phase, or keep it only because it is cheap.
- The resolver branch 'accept `timelineFlow: undefined`' protects nothing. Eligian's `timelineFlow: undefined` (ast-transformer.ts:319) disappears when the configuration is serialised to JSON. Eligian breaks at TypeScript compile time either way.
- Event order differs from seek's existing contract: routeChange fires between seekStart and seekComplete. That is harmless, but it is a different order from Plan B's, and the reason for it ('before a later tick can report playback') is extra coupling into `_seekSourceAndReconcile`.
- Allowing any route name with percent-encoding adds the malformed-escape code path and its tests. Restricting names to URL-unreserved characters (Plan B) removes the decode path, keeps '/' free for the D1 offset extension, and is trivial for Eligian to validate.
- The phase-2 estimate (2 days) bundles four unrelated deliverables. E330, the fluent API and the eventbus event serve no phase-1 goal and Eligian uses none of them (Eligian emits JSON from its own IR).

**What is good**

- Scope discipline. Phase 1 is exactly: routes, engine.navigate, currentRoute/routeChange, an opt-in adapter. NavigationController, legacy events, E330 and the fluent API are explicitly deferred and nothing in phase 1 depends on them.
- Navigate is one queued task that decides at run time between a seek and a switch that keeps the play state. Public seek/switchTimeline semantics stay unchanged, with the existing transport specs as the regression guard. This correctly avoids the dossier's counter-example of a switchTimeline queued ahead.
- It has an explicit position-source matrix increment (1.8) and the manual browser checklist in phase 1. The popstate/hashchange behaviour cannot be proven in jsdom and is the core of the Back/Forward goal.
- Rejects ambiguous action routes and same-position routes, which keeps currentRoute and the URL unambiguous. This matters for Eligian, whose generated names `timeline-action-<start>-<end>` (timeline-transformer.ts:938) can collide.
- It recognises that Eligian must emit position routes, because its timeline actions are not named by their labels.
- The adapter is tested against a fake window, which proves the global window is never touched. history.length stays bounded during playback, so history entries do not accumulate.

#### Plan B: score 4/10

**Fatal flaws**

- (none)

**Major issues**

- Most of the 10.5 days does not serve the owner's goal. Phases 2 to 4 (an eventbus event, four new IEngineServices members, BaseController.addRouteListener, a new ParameterType, E330, the fluent API, route menu fields, a NavigationController rewrite, deleting ten event files and the interceptor, a continuation pattern) are cleanup and polish. They widen the Breaking surface: IEngineServices gains four members that every hand-written services object must implement. Of all that, only `navigateToRoute` is needed for Eligian Back/Forward, and it is buried in phase 2 behind the eventbus event and services work.
- The real-browser checklist comes last (4.2, phase 4), after three phases of other work. popstate vs hashchange behaviour for Back, typed hashes and anchor clicks cannot be observed in jsdom (both dossiers). That checklist is the only evidence the core goal works in a browser, and Plan B schedules it after the menu rewrite and the legacy deletions.
- Phase 1 has the same Eligian value gap as Plan A. Eligian's click-triggered `navigate` compiles to `request-timeline-uri` (navigate-operations.ts:16,54), classified as 'switch'/replace, so hub -> chapter -> Back does not work until phase 2 plus an Eligian verb. The Eligian bundler opt-in (runtime-bundler.ts:251 passes no options) is only a phase-4 hand-off document. Phase 1 'ships deep links' to nobody who uses Eligius.
- The autoNext replacement (3.5, configuration example `ContinueToFinale` at 59.9..60) is fragile and, in the example as written, probably broken. On the last RafPositionSource tick, setPosition(duration), emitBoundary('end') and deactivate() run synchronously in one tick (raf-position-source.ts:293-311). The cross-timeline navigate with resume 'ifActive' activates only if the old source was active when the task ran. A continuation action dispatched in the same tick as the end, or queued behind any pending transport task, sees the source inactive, and the next timeline never plays. A seek or deep link into [59.9, 60) also fires the navigation. This is new design work the goal does not need.
- The public engine API carries adapter policy. `INavigateOptions.cause` ('navigate' | 'history' | 'playback') and the `cause` field on the `navigateToRoute` operation put URL-history semantics into the engine contract and into configurations. The 'history' value is useful for the adapter, but it belongs on an internal or adapter-only path. Configurations should not decide push vs replace.
- The estimates are internally inconsistent. Phase 1 is 4 days for 8 increments that include everything in Plan A's 4.5-day phase 1 except the RoutingController removal, plus a URL-name rule, a bench file and 16 adapter tests in one increment (1.6). The position-source matrix is not an increment at all; it is folded into the engine spec as 'one describe per source'. Realistically phase 1 takes 6 to 7 days and the whole plan 14 or more.

**Minor issues**

- `src/test/bench/route-lookup.bench.ts` proves H3, which is already evident from the structure (one comparison per tick on a prebuilt array). A no-emission unit test is enough. Cut it.
- Making `IResolvedEngineConfiguration.routes` required forces edits to three hand-built resolved configurations (engine-smoke, engine-factory-create-timeline-providers, timeline-benchmarks) for no functional gain. Optional with `?? []` is cheaper.
- `ParameterType:routeName` touches the public PARAMETER_TYPES export and the exhaustive parameterTypeMap only for an Eligian completion hint. That is not goal work.
- The adapter warns when urlSync is on and a configuration has no routes. With a factory-wide option and several configurations, that warning is noise.
- Phase 3 deletes `before-request-timeline-uri` and the interceptor, which changes call counts in engine-factory-lifecycle specs, while gaining nothing for routing.

**What is good**

- `navigate(name, {cause: 'history'})` lets the adapter know the change came from the URL without guessing. That is simpler and less race-prone than Plan A's `_ownTarget` bookkeeping.
- Route names are restricted to URL-unreserved characters, which removes the percent-encoding and decoding failure modes and leaves '/' free for the later D1 offset.
- 1.1 (valid resolution) and 1.2 (path-cited errors) are split, so the increments are honestly sized.
- Its phase 1 is self-contained and correct about running navigate as one queued task that decides at run time, keeping the play state across timelines, and deciding seek vs switch inside the task.
- The Eligian hand-off is concrete: it covers position routes, timelineUri vs name for mediaplayer timelines, and a `navigate to route` verb.

### Things to cut

- Plan B phase 2.1: the timeline-route-change eventbus event. Only the rebuilt menu needs it; defer it with the menu.
- Plan B: services.getCurrentRoute, services.onRouteChange and BaseController.addRouteListener. They exist only for the NavigationController rewrite.
- Both: lint E330 and fluent addRoute/removeRoute/getRoute. Eligian builds its JSON from its own IR and uses neither; the resolver already reports route errors as E001 with paths once 'routes' is in TOP_LEVEL_KEYS.
- Plan B: ParameterType:routeName (a public PARAMETER_TYPES change made only for a completion hint).
- Plan B 3.5 and the navigateToRoute `cause` field: the autoNext/continuation pattern. Cross-timeline continuation is not part of deep links or Back/Forward and the proposed mechanism is timing-fragile.
- Plan B 3.1 and 3.3 and Plan A 3.1 and 3.2: route menu fields and the NavigationController rewrite. Ship them as a separate, later feature.
- Plan B 3.4 and Plan A 3.3: deleting the ten legacy events and RequestVideoUriInterceptor. These are dead code that does not conflict with routes; it is a cleanup PR, not routing.
- Plan B: the route-lookup bench file. A 1000-ticks-no-emission unit test proves H3.
- Plan A: the resolver branch that accepts `timelineFlow: undefined`. Serialised JSON never contains it; reject any present key or ignore it, without the special case.
- Plan A 1.9: move the RoutingController removal out of the release-critical phase. It is optional cleanup unless the owner wants it in 4.5.0.

### Things missing

- Eligian enablement as a phase-1 exit criterion, in both plans. A minimal `route` program element that emits position routes, and the standalone bundler passing the factory option when CONFIG.routes is non-empty (runtime-bundler.ts:251 currently passes no options). Without both, the feature ships with zero users.
- A D3 decision on Eligian's existing click-triggered `navigate` (request-timeline-uri). Both plans silently treat it as 'switch' and replace, which contradicts D3 for user-started clicks. Either Eligian moves to navigateToRoute in the same window, or a request-timeline-uri that lands exactly on a route start is classified as navigation. The owner must choose; neither plan raises it as a top-level decision.
- A warning when the presentation contains `#/` anchors or routes but the host did not enable URL sync. In Plan A, layout anchors silently do nothing.
- Plan B: the real-browser checklist in phase 1, together with a small example presentation (two timelines, hub and chapter) used for that check. Plan A has the checklist but no example page to run it against.
- A test that the Eligian-style flow `engine.init().then(() => engine.start())` with a deep link lands on the route before playback starts (runtime-bundler.ts:254 is the exact production sequence).
- A defined behaviour for a deep link into a timeline other than timelines[0] when the host then calls start(): it must play the deep-linked timeline, not restart timelines[0]. It is implied in both plans but tested only in Plan B's integration list.

### Recommendations

- Adopt Plan A's phase 1 as the backbone. Add Plan B's `cause: 'history'` mechanism, internal or adapter-facing only, not on the operation, and delete Plan A's _ownTarget push/replace inference.
- Add a phase-1 increment for minimal user navigation from configuration: `services.navigateToRoute(name): void` (fire-and-forget, `void engine.navigate(...)`, rejection reported as engine-command-error) and the `navigateToRoute` operation with `@type=ParameterType:string`. No E330, no eventbus event.
- Make phase 1's exit criteria include an Eligian spike: a `route "x" in <Timeline> at <time>` element emitting position routes, `navigate to route "x"` emitting navigateToRoute, and the bundler opt-in. Verify end to end on one real Eligian presentation in Chrome and Firefox.
- Restrict route names to /^[A-Za-z0-9][A-Za-z0-9._~-]*$/. This removes decodeURIComponent failure handling, and Eligian can validate the same pattern.
- Split Plan A 1.1 into types/valid resolution and validation errors (Plan B's 1.1/1.2), and split 1.6 into deep-link handling and popstate/hashchange/ownership. Re-estimate phase 1 at 6 to 7 days.
- Put the manual browser checklist (popstate vs hashchange dedupe, iframe, video autoplay block, scroll restoration) at the end of phase 1 as a hard gate before release, not after menu or cleanup work.
- Keep routes optional on IResolvedEngineConfiguration (`?? []`) to avoid test-fixture churn.
- Ship the NavigationController rewrite, the legacy event deletion, E330, the fluent API and cross-timeline continuation as separate follow-up features, each justified on its own. None is part of deep links or Back/Forward.
- Raise to the owner explicitly: under D3, is a click-triggered request-timeline-uri (Eligian's current navigate) user navigation (push) or playback (replace)? This single decision determines whether Back works in existing Eligian presentations.
