# 010: GSAP integration (tweens, host choreographies, Flip jumps, ScrollTrigger)

Design output of the `gsap-integration` workflow (`.claude/workflows/gsap-integration.js`, design mode), 2026-12-23.

- [roadmap.md](roadmap.md): the decision and phased plan. Start here.
- [roadmap.json](roadmap.json): the same phases, structured, with a tier per increment. Implement mode takes one phase object from it.
- [browser-checklist.md](browser-checklist.md): what the owner checks by hand for phases 1 to 3.
- [browser-gate.md](browser-gate.md): phase 4, the measurements and the decision about I4.
- [critiques.md](critiques.md): three adversarial reviews of the candidate plans.
- [plans.md](plans.md): the two candidate plans (A core-first, B complete resource pack).
- [research.md](research.md): dossier from three code readers and a GSAP 3.15.1 spike.

Scope (owner decision, 2026-12-23): I1 position-bound tweens, I2 host-registered timelines, I4 a ScrollTrigger position source, I5 Flip-animated jumps. Out of scope: I3 (a generic GSAP timeline provider), SplitText, an easing bridge, Observer, Draggable, a reduced-motion policy.

Verdict: go with conditions: I1 and I2 are supported by measurements and go ahead as engine code, I5 goes ahead as two engine events plus a tested host recipe, and I4 is built only if a browser gate passes; the owner must first confirm the changes to the I1 sketch listed under open decisions.

Estimate: About 10.5 working days for one developer with an AI assistant for phases 1 to 4 (26 increments, 8 of them hard), or 13 days with the conditional phase 5 (31 increments, 10 hard), plus four owner browser sessions of 1 to 1.5 hours each (after phases 1 and 3, the phase 4 gate, and phase 5 if it runs).

Phases:
1. Position-bound tweens (5.5 days for one developer with an AI assistant (14 increments, 5 of them hard), plus one owner browser session of about one hour)
2. Host choreographies (2 days for one developer with an AI assistant (5 increments, none hard))
3. Jump events and the Flip recipe (2.5 days for one developer with an AI assistant (6 increments, 3 of them hard), plus one owner browser session of about one hour)
4. ScrollTrigger browser gate (0.5 day for one developer with an AI assistant (1 increment), plus one owner browser session of about 1.5 hours including a touch device)
5. **Not run, I4 was dropped on 2026-12-24.** ScrollTrigger position source recipe (2.5 days for one developer with an AI assistant (5 increments, 2 of them hard), plus one owner browser session of about one hour)

First action: Increment 1.1: add gsap 3.15.1 as devDependency and optional peer, add it to the tsdown externals and dependabot, and add the throwing gsap mocks to the four DOM-free specs plus the new published spec (under half a day, no source file imports gsap yet).

## Verdict per idea

**I1, position-bound tweens: engine code (phase 1).** A built-in `tween` operation for the start operations of a timeline action, plus `loadGsap` for init actions. Not a `GsapController` driven by `animateParameter`.
- GSAP side holds: `totalTime()` on a paused timeline is exact, synchronous and needs no ticker (spike U1), callbacks stay silent with `suppressEvents` true (U2), 100 elements with 4 properties cost 0.69 ms per call in jsdom.
- H2 is overturned: the parameter registry releases a binding in the frame after the action ended and then writes once more (`src/util/parameter-registry.ts:369-387`), which undoes a revert. The lifetime is therefore a new run cleanup that runs inside `TimelineAction.end()` (`src/action/timeline-action.ts:124-125`).
- The controller route also starts at time 0 and waits for a frame the engine may hold (`src/eligius-engine.ts:988-990`); `tween` renders at the engine position when it binds.
- JSON vars need an allowlist: `{"remove": 1}` removed the element from the document (re-run today against gsap 3.15.1).
- Two tweens on one property of one element are never built together; the tween of the action that starts first is shown.

**I2, host-registered timelines: engine code (phase 2).** An importer map `choreographies` in the mould of `renderers` (class with a `build` method, own name getter, resolver rejection, lint option and code E321) and the operation `runChoreography`, on the same registry as `tween`.
- `gsap.registerEffect` is page-global and silently replaces a name.
- The `functions` map was rejected: the resolver would tell authors to call the factory with `customFunction` (`src/configuration/configuration-resolver.ts:663-665`), and Eligian filters E320 (`eligian/packages/language/src/compiler/eligius-lint.ts:32`).
- Limit, measured today: two tweens inside one choreography that overlap in time on one property are path dependent in GSAP itself (0.75 after playback, 0.5 after a direct jump; 0.3125 forwards, 0.875 backwards). Sequential and staggered steps are exact. The contract says so; no priming step is built, because it does not fix this.

**I5, Flip-animated jumps: two engine events as engine code, Flip as a documented and tested recipe (phase 3).** H7 is false as stated: `seekComplete` fires when starts have begun, not settled; a cross-timeline jump emits nothing before the old DOM is torn down (`src/eligius-engine.ts:1624-1635`); a navigation to the current route emits no `routeChange` (`:2562-2566`). New events `jumpStart` and `jumpEnd(jump, completed)` bracket seeks, navigations and switches. The recipe (`src/recipes/gsap/flip-jumps.ts`, shipped in the npm package) captures at `jumpStart` and runs `Flip.from` in the first `overlay` frame after `jumpEnd(true)`. The operation pair is part of the recipe as host operations. No built-in `FlipController` yet: Flip geometry cannot be proven in jsdom and a built-in name is permanent.

**I4, ScrollTrigger position source: dropped by the owner on 2026-12-24, after the browser gate (phase 4).** `ScrollPositionSource` with CSS `position: sticky` and `scroll-snap` does the same without a dependency, and keeps the position when the content height changes; see [browser-gate.md](browser-gate.md). What the design run said before the gate: browser gate first, then a documented recipe (phase 5), or dropped. Not engine code. In jsdom a snap pulled a programmatic scroll from 350 to 300, snap targets are rounded to whole pixels (41% of sampled heights rest before the route), the scroll range goes stale when content grows, ScrollTrigger keeps page-wide listeners and is bound to the global window. Sources get only their options and the duration (`src/engine-factory.ts:481-492`). `ScrollPositionSource` with CSS `position: sticky` already pins with exact seeks. If snapping and smoothing both fail the gate, I4 is dropped.

## Decision summary

**Packaging:** built-in names in the core, GSAP as an optional peer loaded with `import()` on first use. Both plans and all three critics agree; a separate entry or package loses the generated metadata, schema, lint and Eligian's `eligius/runtime` bundler for almost no bundle gain.

**Taken from plan B:** the `tween` operation with a clock in timeline seconds, a render at the engine position when it binds, a run cleanup as lifetime, the vars allowlist shared with lint, the `choreographies` registration kind, new lint codes, a matched jump bracket, the browser gate before any ScrollTrigger code.

**Taken from plan A:** restraint. No overlap groups, forced writes, handles or writers; Flip and ScrollTrigger outside the engine as recipes; hand-off, CHANGELOG and version bump in every releasing phase.

**Changed by the critics:**
- Denylist replaced by an allowlist plus a check on element members (`remove`, `click`).
- The cleanup runs inside `end()` before the end operations, so superseded seeks and slow starts cannot leave a tween behind.
- Conflicting tweens are never built together; the outcome is ordered by action start, not by path.
- Loading GSAP never blocks an operation list, a seek or `destroy()`; a missing peer is not fatal.
- Jump events are per command with an id, closed when that command settles.
- `GsapController`, `revertTweens`, plugin keys in JSON, `FlipController` and a built-in ScrollTrigger source are cut.
- Both flagship examples are replaced (a `from` on a visible element blinks).

**New evidence from the synthesis:** priming does not make overlapping children exact (backward render gives another value), so it is not built and the choreography contract forbids such overlaps.

**Open:** the owner's agreement to the changed I1 sketch, the resting state, the non-fatal missing peer, the peer range, names that become permanent, the held-frame window of `navigate()`, the licence reading for standalone Eligian bundles, and the I4 gate result.

## Owner decisions

Resolved 2026-12-23: all accepted as recommended, except 9 (fixed by increment 1.0). 14: settled by the owner. A standalone Eligian bundle is part of a website, and the licence permits GSAP on "any website, web application, or digital interface". Increment 1.0 was added after the design run.

1. Confirm the changed I1 sketch: a `tween` operation on its own internal registry instead of a GsapController driven by animateParameter, with a clock in seconds since the action start. H2 is overturned: the parameter registry writes once more after the end operations (src/util/parameter-registry.ts:369-387).
2. Confirm the resting state: a tween is reverted the moment its action ends, before the end operations run, and there is no option to keep the end state. An outro therefore belongs in the tween (keyframes) or in a second action.
3. Missing GSAP is not fatal: loadGsap resolves and reports the error, tweens are skipped and the presentation starts. The alternative is a rejecting init action, which stops engine.init().
4. Peer range: '^3.15.1' (recommended, hosts often own GSAP) or an exact pin like jquery and lottie-web.
5. Names and positional orders that become permanent in 4.7.0: tween(from, to) and loadGsap().
6. An unknown CSS property in tween vars: warn and skip it (recommended, browsers differ) or throw.
7. Accept three new required members that break hand-written doubles, including Eligian's two services doubles: ITimelineAction.addRunCleanup, IEngineServices.getPosition and IEngineServices.onDispose.
8. Accept that JSON vars carry no plugin keys (motionPath, drawSVG, morphSVG, text); those need a choreography. This narrows H4.
9. Held frames: while a navigation waits for a slow source or a video play(), the engine holds all frames, so tweens (and CanvasController and animateParameter today) freeze. Fix it in a separate engine change, or accept the documented limit?
10. Before phase 2: the registration name `choreographies`, the operation name `runChoreography`, and an own registration kind instead of the existing `functions` map.
11. Before phase 3: I5 ships as jump events plus a recipe that the host copies, not as a built-in FlipController (which Eligian could use directly), and a plain seek() does not flip unless the host adds 'seek' to `kinds`.
12. I4: agree that the browser gate (phase 4) decides, and that dropping I4 is an accepted outcome when ScrollPositionSource with CSS position: sticky is judged good enough.
13. Release rhythm: one minor version per phase (4.7.0, 4.8.0, 4.9.0, 4.10.0; recommended) or one release at the end. (Decided on 2026-12-23: one release, 4.7.0.)
14. Licence: confirm the README wording, and check the position of standalone Eligian bundles that inline GSAP (the licence text does not address redistribution).
