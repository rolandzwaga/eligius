# 008: WebGL support (frame clock, action progress, frame parameters, canvas base)

Design output of the `webgl-support` workflow (`.claude/workflows/webgl-support.js`, design mode), 2026-12-19.

- [roadmap.md](roadmap.md): the decision and phased plan. Start here.
- [roadmap.json](roadmap.json): the same phases, structured. Implement mode takes one phase object from it.
- [critiques.md](critiques.md): three adversarial reviews of the candidate plans.
- [plans.md](plans.md): the two candidate plans (A core only, B complete).
- [research.md](research.md): code dossier from three readers.

Verdict: go with conditions: the plan is sound and fixes every critic's fatal flaw. Before phase 1 starts, the owner must confirm the pause policy, the natural-end policy and the reduced scope for F3, F5, F6 and F7 (open decisions 1, 2, 9 and 10).

Estimate: 13.5 working days for one developer with an AI assistant (phase 1: 6.5, phase 2: 4, phase 3: 3)

Phases:
1. Frame clock and action progress (F1 + F2) (14 increments, 6.5 days for one developer with an AI assistant)
2. Declarative frame parameters (F4) (8 increments, 4 days for one developer with an AI assistant)
3. Canvas base, shader resources, recipes and release (F3, F7, F5 and F6 as recipes) (6 increments, 3 days for one developer with an AI assistant)

Open decisions (owner, before phase 1):
- Pause policy: latch the exact position in RAF and video and dispatch up to it at pause (proposed), or snap the paused frame back to the last reported tick (a visible jump of up to 100 ms for RAF and 250 ms for video).
- Natural end: the 'complete' frame holds at the duration while engine.position is 0 (proposed), or it reports 0.
- A throwing frame handler is removed and logged once (proposed), or kept and called with rate-limited logs.
- maxFrameDelta defaults to 0.1 s, and a larger wall-clock gap is flagged as a 'gap' discontinuity (proposed).
- Progress of open-ended actions runs to the timeline duration (proposed), or is always undefined.
- Scroll and keyboard timelines get a frame every rAF with positionDelta 0, with onlyOnChange to opt out (proposed), or frames only on change by default.
- No eventbus frame event; frames go only through engine.onFrame and services.onFrame (proposed).
- VideoPositionSource reports its duration before 'end' (proposed). This changes behaviour and fixes an existing gap.
- F3 is an abstract CanvasControllerBase that hosts extend and register under controllers (proposed), or a built-in CanvasController plus a new 'renderers' registration kind (needs an Eligian grammar change).
- F5 asset preloading and F6 pinned labels are documented recipes only, F7 is template: locked by tests, and there are no new lint codes (proposed).
- F4 operation names: setParameter and animateParameter with a target field (proposed), or setSceneParam and animateSceneParam from the brief.
- F4 release write: when a run ends, write the value at the release frame's position (proposed), or leave the last written value.
- F4 start latency: accept that a binding starts when its start operations run, skipping up to one dispatch interval of a ramp (proposed), or plan a later declarative per-action parameter field.
- Release cadence: one 4.4.0 release after phase 3 (proposed), or a release after each phase.
- Export BaseController publicly so host controllers can extend it (proposed; phases 1 to 3 depend on it).

First action: Implement increment 1.1, about 2 hours. Write src/test/unit/action/action-progress.spec.ts first, then add getActionProgress in src/action/action-progress.ts and export it from src/action/index.ts. Finish with typecheck, lint and tests green.

## Decision summary

**Base.** The roadmap is a hybrid built on Plan A. Phase 1 ships F1 (frame clock) and F2 (action progress) together, and either can be used without the other. A has a sound timing model:
- Its pause latch is guarded on `state === 'suspended'`. That guard is needed because `deactivate()` calls `stopTicking()` while the source is still active (base-position-source.ts:194-205).
- After the latch it dispatches up to the paused position.
- Progress is a pure function of position.
- It adds no eventbus frame event.

**Taken from Plan B:**
- `jump` and `positionDelta` on each frame.
- Unsubscribing a handler that throws.
- Handler phases.
- `IOperationScope.action`.
- The generic `setParameter`/`animateParameter` operations with literal easings (checked by the existing E120 rule).
- LottieController as a parameter target, which shows F4 working without WebGL.
- The CanvasController seams.

**Critic fixes:**
- **Binding leak on loop wrap (B, fatal).** `TimelineAction.runId` now increments synchronously in `start()`. Bindings are keyed on it, and a binding is dropped on the first frame where its run is over. Covered by a 1000-loop test.
- **Unguarded latch (B, fatal).** Guarded, as in A.
- **Pinned-label tuple type breaks metadata generation (B, fatal).** F6 becomes a recipe.
- **One-frame render lag.** Bindings run in an `'update'` phase, before render.
- **Stale `_completedAt` (A).** Only clocked sources set it, and the start boundary, pause, seek, stop and switch clear it.
- **Seek hold too narrow.** Frames are held from the `seek()` call until the step settles, and during the whole switch window.
- **10 Hz judder.** The tick upper clamp is gone.
- **Paused redraw.** New `requestFrame()`.
- **Video end.** The video source now reports its duration before `'end'`.

**New finding.** `BaseController` is not exported (src/index.ts:1-32), so it must be exported before hosts can write controllers at all.

**Cut:**
- the `renderers` registration kind (F3 becomes an abstract `CanvasControllerBase` that hosts extend and register under `controllers`)
- the `timeline-frame` event
- AssetStore and `preloadAssets` (F5 becomes a recipe)
- lint codes E320 to E340
- the `@frame` alias

F7 stays `template:`, locked by tests.

**Still open:**
- the policies listed in `open_decisions`
- F4 start latency: a binding starts when its start operations run
- the release cadence
