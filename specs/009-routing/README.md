# 009: Routing for linear presentations (named routes, deep links, browser Back/Forward)

Design output of the `routing` workflow (`.claude/workflows/routing.js`, design mode), 2026-12-20.

- [roadmap.md](roadmap.md): the decision and phased plan. Start here.
- [roadmap.json](roadmap.json): the same phases, structured. Implement mode takes one phase object from it.
- [critiques.md](critiques.md): three adversarial reviews of the candidate plans.
- [plans.md](plans.md): the two candidate plans (A minimal, B complete).
- [research.md](research.md): code dossier from three readers.

Scope (owner decision): linear presentations only; deep links and browser Back/Forward. Owner decisions D1 to D4: the URL holds the route name only, hash URLs, only user navigation pushes history (playback replaces), a route targets a named timeline action or a fixed position.

Verdict: go with conditions: phase 1 is buildable and delivers deep links and Back/Forward on its own. Before it starts, the owner has to confirm the open decisions (mainly the D3 classification of seeks and Eligian's existing navigate). The manual browser checklist from increment 1.14 has to pass in Chrome, Firefox and Safari before 4.5.0 is published, and the Eligian hand-off has to be scheduled in the same release window.

Estimate: Phase 1: 7 days. Phase 2: 1.5 days. Phase 3 (deferred, only on request): 3 days. That is 11.5 days for one developer with an AI assistant, or 8.5 days without phase 3, plus about 1 day of Eligian work outside this repository.

Phases:
1. Deep links and Back/Forward (14 increments, 7 days for one developer with an AI assistant (14 increments of half a day or less), plus about 1 day in Eligian outside this repository)
2. Configuration reach: route event, lint rules, fluent API (3 increments, 1.5 days for one developer with an AI assistant)
3. Menu from routes and legacy navigation removal (deferred, run only on request) (5 increments, 3 days for one developer with an AI assistant, plus Eligian fixture updates)

Open decisions: all 13 resolved on 2026-12-20 (roadmap.md, last section). 1 to 12 accepted as recommended; 13 changed: Eligian work is out of scope here, increment 1.14 writes a self-contained eligian-handoff.md for a session in the Eligian repository. Phase 3 runs only on request.

First action: Increment 1.1: write src/test/unit/configuration/route-resolution.spec.ts (the valid-resolution cases) and the generate-schemas.spec.ts routes/timelineFlow assertion. Then add the route types to src/configuration/types.ts, create src/configuration/route-resolution.ts with resolveRoutes, wire it into ConfigurationResolver.process in place of timelineFlow (configuration-resolver.ts:171), swap 'timelineFlow' for 'routes' in TOP_LEVEL_KEYS (lint-configuration.ts:145), fix the two timelineFlow test literals, and run generate-schema with all gates green.

## Decision summary

**Base: Plan A's scope and emission timing.** Phase 1 covers only typed routes, `engine.navigate`, `currentRoute`/`routeChange`, an opt-in URL adapter, and (pulled forward at the value critic's request) a fire-and-forget `navigateToRoute` operation, so Eligian's click navigation can push history. `routeChange` is emitted when the engine commits the position: right after `_lastPosition = position` in `_seekSourceAndReconcile` (eligius-engine.ts:999) and right after `_lastPosition = target` in `_switchTimeline` (:1191). That removes Plan B's fatal race, where a playback tick during a slow end operation swallowed the push.

**From Plan B:** route names restricted to URL-unreserved characters, so no percent-decoding is needed and `/` stays free for the D1 offset. The hash is read on `initialized`, not at connect. The 1.1/1.2 split of resolution and validation. The browser checklist and the Eligian hand-off as deliverables.

**What the critics changed:**
- Plan A's fatal flaw: a popstate could push and truncate Forward. Fixed by passing the history intent *through the engine*: `navigate(name, {history: 'push'|'replace'|'none'})` plus a 4th `routeChange` argument. `cause` stays truthful, and the adapter never infers intent from names.
- Cross-timeline `resume` is captured at navigate call time, because a naturally ended source deactivates itself in the same callback.
- `engine.routes` comes from the resolved configuration in the constructor (adapters connect before `init()`, engine-factory.ts:318).
- Routes are shape-checked before placeholder resolution, because the lint importer stubs `json:` with `{}`.
- No resolver error for `timelineFlow`; the schema rejects it.
- replaceState writes are coalesced and wrapped in try/catch.
- Back to an empty entry goes to the home route; Back to an equal-name entry rewinds.
- `navigateToRoute` replaces inside timeline actions.
- Plan B's autoNext continuation, services `onRouteChange`, `ParameterType:routeName`, the bench gate and the required resolved `routes` were cut.
- The `timeline-route-change` event name follows the event convention.
- The menu rebuild and legacy removal are deferred to phase 3.

**Open:** see open_decisions. The most important is D3 for seeks and for Eligian's `request-timeline-uri` navigate.

## Owner decisions (resolved 2026-12-20)

Accepted as recommended, except 13 (hand-off document only).


1. D3 for seeks and switches: only navigate pushes. Progress-bar scrubs, timeline-seek-request, switchTimeline, request-timeline-uri, keyboard steps and scroll crossings replace. Consequence: Eligian's existing `navigate "<Timeline>"` buttons create no Back entry until Eligian emits navigateToRoute. Recommended: accept.
2. navigateToRoute history mode is inferred from the running action: replace inside a timeline action, push elsewhere, with no configuration field. Recommended: accept.
3. Factory option name and shape: `routeHistory?: boolean | IRouteHistoryOptions` with `prefix` (default '#/'). Recommended.
4. Route names restricted to /^[A-Za-z0-9][A-Za-z0-9._~-]*$/ (no percent-encoding; '/' stays free for the D1 offset; placeholders rejected). Recommended.
5. Resolver strictness: reject two routes at one position on a timeline, ambiguous action names, and action routes onto zero-length actions. The alternative is warnings, with the first declaration winning. Recommended: reject.
6. After stop(): currentRoute is the route at 0 (recommended), or keep the last route as a natural end does.
7. A cross-timeline navigate from a non-playing engine leaves the new timeline inactive, so playState reads 'stopped'. Recommended: accept.
8. Home route and empty entries: routes[0] is the home route. An empty initial hash is tagged with the current route. Back to an empty entry goes home. Back to an entry naming the current route rewinds to its start. Recommended.
9. Navigating to the current route rewinds to its start with no routeChange and no history entry. Recommended.
10. replaceState writes are coalesced to at most one per 250 ms. Recommended.
11. No replay mode: deep links use seek (skip) semantics plus a documented authoring rule (state lives in covering or open-ended actions). Recommended.
12. RoutingController and NavigationController stay untouched in phases 1 and 2, with a README warning. The menu rebuild and legacy removal are phase 3, run only on request. Confirm, and decide whether phase 2 and phase 3 are wanted at all.
13. Eligian scope in the same release window: pin bump to 4.5.0, timelineFlow literal removal, a `route` element emitting position routes, a `navigate to route` verb emitting navigateToRoute, and the standalone bundler passing routeHistory when the configuration has routes.
