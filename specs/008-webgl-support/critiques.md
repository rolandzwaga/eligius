# 008 critiques

Three adversarial critics (timing, performance, API), each scoring both plans 1-10.

| Lens | Plan A | Plan B |
|---|---|---|
| timing | 6 | 3 |
| performance | 7 | 4 |
| api | 6 | 4 |

## timing

**Lens**

TIMING SEMANTICS. I checked each plan's frame clock and action progress against the real code for these cases: pause/resume, seek forward and backward, seek into an action, switchTimeline, stop, destroy, the queued transport commands, video, scroll and keyboard sources, hidden tab, several engines, and an action that ends exactly at the timeline end. Files: eligius-engine.ts, raf-position-source.ts, base-position-source.ts, video-position-source.ts, scroll-position-source.ts, keyboard-step-source.ts, animation-interval.ts and timeline-action.ts, all under F:\projects\eligius\eligius\src.

### Plan a

**Score:** 6

#### Major issues

- Stale `_completedAt` gives a wrong position after any loop wrap, and after keyboard End or scroll to the bottom. RafPositionSource emits the 'end' boundary BEFORE a loop wraps (raf-position-source.ts:208-218: setPosition(duration); emitBoundary('end'); then if loop, setPosition(0); emitBoundary('start')). KeyboardStepSource emits 'end' on End or a step past the end while staying active (keyboard-step-source.ts:453-454, :490-491). ScrollPositionSource emits 'end' when it reaches the bottom and stays active (scroll-position-source.ts:199-200). Plan A's increment 1.5 sets `_completedAt = duration` on EVERY 'end' boundary and clears it only on activation, seek, stop and switch, not on loop or pause. readPosition returns `_completedAt` whenever the source is not 'active'. Scenario: a looping RAF timeline wraps at 60, plays to 12.3, then the user calls pause(). The source is 'suspended' and `_completedAt` is 60, so the 'pause' frame reports position 60, and frame.progress is computed at 60, while engine.position is 12.3. This breaks the plan's own claim that the paused frame equals engine.position. The keyboard case: End, then ArrowLeft twice, then pause gives the same wrong value.
- Boundary-driven causes are mislabelled for input sources. Keyboard Home or a wrap (keyboard-step-source.ts:440-441, :485-486) and a scroll back to 0 (scroll-position-source.ts:214-215) emit 'start'. Plan A maps that to request('loop'). Keyboard End and scroll-to-bottom map to request('complete') while the source is still playing. The FrameClock then delivers a 'complete' frame with playing:true and a 'loop' frame for a plain Home key press. The semantics table only covers RAF, so these rows are missing and wrong.
- The seek hold window is narrower than the table claims. Frames are held only while `_seekDepth > 0`, and that is true only for the `await source.seek()` inside `_seekSource` (eligius-engine.ts:1576-1587). 'seekComplete', which is where Plan A requests 'seek', comes after `await this._waitUnlessSuperseded(step.reconciled, token)` (:657-668). `reconciled` waits for the END operations of the actions the seek ends (`_runEndsThenStarts` gates on Promise.all of the end runs, :1712-1740). When those end operations are asynchronous (animate, animateWithClass, a wait), a playing RAF source has already been re-anchored at the target (raf-position-source.ts:143-147). Plan A's frames therefore show the jumped position with cause 'frame' and a normal deltaTime, and the 'seek' frame arrives later, mid-playback. Integrators that reset on cause !== 'frame' integrate straight across the jump. The same happens when a queued start() activates a paused timeline while a seek is still waiting on its end operations.
- The table says `deltaTime:0` on a 'seek' frame, but increment 1.1 makes deltaTime 0 only on the first frame of a run. A seek while playing is mid-run, so its 'seek' frame carries a full wall delta. The spec and the table contradict each other, so tests written from one will fail against the other.
- Video natural end is described wrongly. `_handleEnded` emits 'end' without setPosition(duration) (video-position-source.ts:695-705), so dispatch stops at the last 'timeupdate' (up to ~250 ms before the end). Actions inside (lastTimeupdate, duration] never start, and actions that end at the duration are never ended. The 'complete' frame reports position = video.duration and progress 1 for all of them, which hides the fact that their start operations, and the scene objects those create, never ran. The plan states 'Natural end: 1 for every action ending at or before the duration' and does not flag this gap. The gap already exists today, but it becomes visible as soon as frame positions run ahead of dispatch.

#### Minor issues

- 'No visible jump on resume' is not exact. On resume, `_startSession` takes `start` from document.timeline.currentTime, the timestamp of the last frame (animation-interval.ts:39-40), not from the resume moment. The first frames after resume therefore run up to about one frame ahead of wall time. The pause latch uses performance.now(), while frames use rAF timestamps. Both errors are bounded by the tick clamp, but the claim should be weakened.
- A pause latch can land exactly on the duration (clamp min(duration, last+tick)). Pause then dispatches (59.9, 60] and emits 'time' 60 without an 'end' boundary or timelineComplete. The engine sits paused at the duration in a state that is not complete, and the boundary only fires on the first tick after resume (about 100 ms later).
- Hidden-tab return: the first RAF tick after the tab becomes visible jumps the position by the whole hidden period, and that frame has cause 'frame' with deltaTime capped at 0.1. The jump is not flagged. The plan lists this as a risk but should flag it as a discontinuity, because the clamp makes it detectable.
- Between previousSource.deactivate() and the swap in `_switchTimeline` (eligius-engine.ts:835-846), the engine awaits the old actions' end operations. A subscriber added in that window gets a 'subscribe' frame at position 0 of the OLD timeline.
- pause() now runs start operations of actions in (lastTick, latch] while paused. Wall-clock start operations such as animate, animateWithClass or a Lottie autoplay then run during the pause. The CHANGELOG entry should say so.
- frame.progress(name) for duplicate names that overlap in time picks by greatest start <= position, which can silently pick a different action than the one the host expects.

#### What is good

- Pause dispatches up to the latched position (`_onTimeHandler(source.getPosition())` after suspend). Every action in (lastTick, latch] is crossed by the forward range dispatch, including zero-length ranges, which `coversPosition` can never match (eligius-engine.ts:284-286). On resume the latched position equals `_lastPosition`, so the reconcile is a no-op (:1593-1599). This is the correct way to make the latch safe, and Plan B misses it.
- The latch in stopTicking is guarded with state === 'suspended'. This is right, because deactivate() calls stopTicking while the state is still 'active' (base-position-source.ts:194-205), so an unguarded setPosition would emit.
- Progress is a pure function of the frame position (getActionProgress), not of dispatch. Short actions, actions shorter than the 250 ms video timeupdate interval, and actions that maxCatchUp skips still animate smoothly from 0 to 1 at display rate, and scrubbing is correct by construction.
- It binds to whichever source is active rather than to a source's identity, which handles a VideoPositionSource shared between timelines. The plan also handles a switch cancelled by pause() correctly, matching the playToken check at :876.
- The frame scheduler comes from the factory window, a seam that is correct for iframes and several engines.
- The plan correctly identifies `_switchTimeline` swap and timelineChange lines, and the frame seam table matches the real code paths for RAF.
- destroy() runs first in `_destroy`, and onFrame after destroy is a no-op.

### Plan b

**Score:** 3

#### Fatal flaws

- The pause latch is unguarded, so it starts actions during stop, switchTimeline and destroy. Increment 1.3 says: 'RafPositionSource.stopTicking computes the frame position at performance.now() ... calls setPosition with it, then aborts. State is already suspended, so nothing is emitted.' That is only true for suspend(). deactivate() calls stopTicking() while the state is still 'active' (base-position-source.ts:194-205), and so does destroy() (:111-114). The VideoPositionSource variant ('stopTicking calls setPosition(video.currentTime) after video.pause()') is also unguarded. So setPosition EMITS to the engine in three places:
- stop() (eligius-engine.ts:613, before `_lastPosition = -1`)
- `_switchTimeline` (previousSource.deactivate(), :835)
- `_destroy` (:1222-1223)
`_onTimeHandler` has no `_destroyed` check (:1589-1610). It dispatches (lastTick, latch] and starts actions in the middle of stop, switch and destroy, which is exactly what the `_destroy` comment forbids: 'Stop the clock first, so no tick starts actions while others end' (:1219).
- Bindings leak on every loop iteration, and on every stop/start or fast scrub. The registry releases a binding only when it observes `action.active === false` on an evaluated frame, which is a check on the flag's current value, not on the moment it changes. Consider a looping RAF timeline with action [0, duration):
- setPosition(duration) ends the action, and active becomes false synchronously (timeline-action.ts:72-79).
- setPosition(0) in the same `_onTick` call (raf-position-source.ts:208-218) restarts it through the backward path (end in (0,duration] and covers 0, eligius-engine.ts:1673-1681).
- With no gate pending, `_runPendingStarts` runs synchronously (:1721-1724), so active is true again before any frame.

The old binding never sees `active=false` and is never dropped, and the restarted start operations add a new binding. The list grows by one binding per animateParameter per loop iteration, and every binding is evaluated on every frame. A looping kiosk timeline therefore accumulates memory and per-frame cost without bound, which violates 'long-running timelines must not accumulate memory'. The same thing happens with stop() followed by start() for an action at 0, or with two seeks inside one rAF that cross the same action.

#### Major issues

- The latch without a dispatch drops actions on resume. Plan B does not dispatch on pause, so engine.position = latch while `_lastPosition` = last tick. On resume, startTicking re-emits the latch, and the engine RECONCILES it (`_reconcileNextPosition`, eligius-engine.ts:1593-1599) instead of dispatching a range. `_reconcileActions` uses `coversPosition`, which is half-open and never true for a zero-length range (:284-286, :1777-1790). Every action wholly inside (lastTick, latch] is therefore skipped: zero-length actions such as the plan's own example "Highlight" {8,8}, and sub-tick ranges. Today these are dispatched at the next tick. Users tend to pause right at such moments, so this is not a corner case. While paused, an action that covers engine.position is also not active, and timeline-time and the progress bar show the last tick, not engine.position.
- animateParameter is limited by the dispatch rate, which defeats F1. A binding exists only once the action's start operations have run. That is up to one 100 ms tick (RAF) or one ~250 ms timeupdate (video) after the crossing, and later still when ends are async (the `_startGate`, :1712-1740). The first evaluation then jumps to the current progress: a 0.3 s ramp on video can lose most of its frames and pop. An action shorter than the dispatch interval is started and ended in the same update (`endAfterStart`, :1755-1768). Plan B's own rule ('When the action is no longer active ... writes the final value and does not bind') then turns the whole ramp into a single snap. The semantics table presents this as 'never replays from 0', but it is a visible defect.
- Loop wrap: what the clock reports is undefined, and probably wrong. Plan B maps boundary 'end' to notify('end', duration) and 'start' to notify('loop'). RAF fires BOTH in one tick on every wrap (raf-position-source.ts:208-218), and so does video (video-position-source.ts:700-716). The plan does not say how two notifications pending for the same rAF are merged. If 'end' is delivered, it claims playing:false while the source is still active, and bindings for the restarted [0,duration) action evaluate progress(duration)=1, which flashes `to` on every loop before the 'loop' frame writes `from`. If the override from 'end' leaks into 'loop', the frame is at the duration. The table's 'loop: one frame at 0' row ignores the 'end' boundary.
- Keyboard and scroll rows contradict the plan's own seam table. The table says 'Home and End are ordinary steps' and that scrolling back gives 'jump:false'. But keyboard End or a step past the end emits 'end' (keyboard-step-source.ts:453-454, :490-491), Home or a wrap emits 'start' (:440-441, :485-486), and scroll emits 'end' at the bottom and 'start' on reaching 0 (scroll-position-source.ts:199-215). Under Plan B's seams these produce:
- an 'end' frame with playing:false and position = duration, while the source is still active
- 'loop' frames with jump:true on Home or a scroll to the top
- Seek hold window (same defect as Plan A). isHolding covers only `_seekDepth>0` (eligius-engine.ts:1576-1587). notify('seek') fires at seekComplete, which waits for async end operations (:657-668). The table promises 'No frames while the seek is pending ... one seek frame, jump:true, deltaTime:0'. In practice, 'tick' frames at the new position with jump:false arrive first.
- switchTimeline has no notification at previousSource.deactivate(). A frame already scheduled fires against the deactivated old source, whose position is 0 (base-position-source.ts:203-204), while the old actions are still active: their end operations are awaited at :837-843 before the swap at :846. Bindings see positionDelta != 0 on the same URI and write progress(0), which is `from`, so old-timeline visuals snap back before the 'switch' frame. The plan never says whether the frame that was already queued is suppressed.
- bind() does not request a frame. Consider a seek while paused into an action whose start chain has an async step before animateParameter: the binding registers after the 'seek' frame, and the clock is idle. The same applies to any binding added while scroll or keyboard sources sit idle (positionDelta 0). The value is never applied until something moves, so a paused scene shows a stale image after the seek.
- The natural-end row is wrong for video. It claims 'Actions ending at the duration were ended by the forward dispatch'. Video `_handleEnded` never reports the duration (video-position-source.ts:695-705), so those actions stay active and their bindings keep evaluating until the next start reconciles at 0.

#### Minor issues

- With frameEvents enabled on a shared eventbus (options.eventbus), 'timeline-frame' from several engines interleave, and IFrameInfo carries no engine identity.
- The default scheduler is globalThis rAF, not the EngineFactory window, which is wrong for an engine whose window is an iframe.
- The 'activate' cause carries jump:false only 'if the position differs from the last emitted frame'. After a stop and then start, the position is 0 again and equals the 'stop' frame, so jump is false. Bindings therefore do not re-evaluate on the restart frame, which depends on the stop release having happened (see the leak above).
- A latch on the duration is described as 'clamped below the end boundary' without a value. Any epsilon leaves actions that end at the duration active while paused.
- Hidden-tab return: as in Plan A, the large forward jump arrives with jump:false and a clamped deltaTime, so integrators are not told.

#### What is good

- An explicit `jump` flag and `positionDelta` are a better contract for integrators than a single cause string. The plan also skips binding evaluation when nothing moved.
- The video frame position reads currentTime and holds while `video.seeking` is true, which is correct for buffering stalls.
- Releasing a binding on a timeline URI mismatch without writing (switch) is the right idea; it only needs to be triggered by the moment the action ends, not by checking the flag later.
- It recognises that switchTimeline starts playback and that a shared video source needs seams driven by the engine, not by source identity.
- The per-row engine test list (superseded seek, seek taken over by switch, rejected activation, destroy during pending activation) is the right test matrix.

**Preferred**

A, with the fixes below. Plan A's core timing model is sound. Its pause latch is guarded and paired with a range dispatch, and its progress is derived from position, not from dispatch. Its defects are a state flag cleared in the wrong places (stale `_completedAt`) and an underspecified seek hold, and both are local fixes. Plan B adds a second timing system (bindings registered by start operations and released when a later frame sees the action inactive). That system is tied to dispatch timing, leaks on every loop wrap, and its unguarded latch emits positions during stop, switch and destroy. Its F4 layer needs a redesign before it is built, not tests. Take from B: the jump flag and positionDelta, and binding evaluation skipped when nothing moved. Leave the rest of F4 for a later spec where the binding lifetime is tied to the start and end events of each run of the action.

### Things to cut

- Plan B's level-checked lazy binding release ("action no longer active on an evaluated frame"). Replace it with release driven by the engine at the moment the action ends, keyed on a per-run generation, or cut F4 from this spec.
- Plan B's unguarded setPosition in stopTicking: guard it with state === 'suspended' as Plan A does.
- Mapping source 'start' and 'end' boundaries directly to 'loop' and 'complete'/'end' causes in both plans. Boundaries are also emitted by keyboard Home and End and by scroll edges while the source stays active, and RAF and video emit 'end' before a loop wrap.
- Plan B's opt-in 'timeline-frame' eventbus event. It interleaves across engines on a shared bus and adds a 60 Hz broadcast path with no timing benefit.

### Things missing

- A discontinuity hold that covers the whole seek, from seekStart (or the call to seek()) to seekComplete or supersession, not only `_seekDepth`. Alternatively, flag the first frame whose position departs from the interpolation anchor as a jump in the clock itself: compare against the expected position plus a tolerance. Neither plan handles async end operations delaying seekComplete (eligius-engine.ts:657-668).
- Classify 'complete' only when the source actually became inactive after an 'end' boundary: check the state in the next frame, and do not use the boundary event alone. Clear any completion state on every activation, on a 'start' boundary and on pause.
- A rule for the video natural end. `_handleEnded` never reports the duration (video-position-source.ts:695-705), so dispatch stops at the last timeupdate, and actions in (lastTimeupdate, duration] never start while frames report progress 1. Either report the duration before emitting 'end', or document the gap.
- Hidden-tab or late-tick detection: when the source position jumps more than one tick beyond the interpolated position, flag it as a discontinuity (a 'gap'), instead of only capping deltaTime.
- Tests for: pause after a loop wrap; pause after keyboard End followed by steps back; seek with async end operations while playing; a zero-length action in (lastTick, latch]; two seeks within one rAF across one action; an action spanning [0, duration) on a looping timeline.
- A test that the frame clock does not run against a deactivated source in the `_switchTimeline` window between deactivate and swap (eligius-engine.ts:835-846).

### Recommendations

- Build Plan A, and fix its `_completedAt` handling. Set it only when the frame after an 'end' boundary finds the source inactive, and clear it on activation, on 'start' boundaries, and when a frame finds the source active.
- Stop deriving causes from onBoundaryReached for scroll and keyboard sources (or for any source still active after the boundary). Use 'loop' only when the position decreases while the source stays active and no seek or switch is in progress.
- Hold frames from the moment seek() is queued until seekComplete or supersession: use a seek-pending counter on the position token, not `_seekDepth`. Alternatively, flag any frame whose position differs from the interpolation by more than one tick as a jump. Align the deltaTime rule (0 on every discontinuity frame) between the FrameClock spec and the table.
- Keep Plan A's pause path: guarded latch, then `_onTimeHandler(latch)`, then 'pause'. Document that start operations of actions in (lastTick, latch] now run at pause time, and clamp the latch below the duration, or emit the 'end' boundary when the latch reaches it.
- Adopt Plan B's `jump` and `positionDelta` fields in IFrameInfo, so hosts on scroll and keyboard sources can skip identical frames.
- When F4 is revisited, have the engine own binding lifetime per action RUN: register against a run token handed out by TimelineAction.start and release synchronously in end(), so a loop wrap or a fast scrub cannot leave orphaned bindings. Evaluate from pure progress at frame rate, independently of whether start operations have run, so short and sub-tick ramps are not lost.
- Fix or document the existing video natural-end gap (no setPosition(duration) before 'end') before frame positions make it visible.

## performance

**Lens**

PERFORMANCE AND MEMORY: per-frame allocation, number of rAF loops, cost when nothing subscribes, DOM writes and reflow, rendering while idle, off screen or paused, GPU and listener release, and memory growth in long-running (looping) presentations.

### Plan a

**Score:** 7

#### Major issues

- The RAF interpolation clamp (shared with B) makes the picture stutter at 10 Hz. getFramePosition clamps to min(duration, lastReported + tickInterval). animationInterval registers the tick's rAF from a setTimeout (animation-interval.ts:59-66) and passes the frame's start timestamp (`time`). The clock's rAF was registered during the previous frame, so in the frame where a tick is due the clock runs first with a timestamp that is already past the grid point. It sees the old lastReported and clamps to it. On roughly every tick, one frame therefore lags by 0 to about 16 ms plus setTimeout lateness, and the next frame catches up twice as far. Smooth camera paths will show a regular 10 Hz micro-judder. Session-anchored time is already exact (raf-position-source.ts:189-203 uses the same `start`), so the upper clamp should be duration and the loop-wrap point, not one tick past the last report. Progress is pure, so being up to one frame ahead of dispatch is harmless. Measure: record frame.position minus the previous position against deltaTime over 1000 frames. Smooth output gives a near-constant ratio; this design gives a spike every 6th frame.
- There is no way to ask for a redraw while paused. The clock idles after the 'pause' frame and delivers nothing more until a seek, switch or new subscriber. Setting canvas.width in a ResizeObserver callback (the recipe's resize()) clears the canvas, so a paused presentation goes blank when the window is resized, when devicePixelRatio changes, or on webglcontextrestored. The 'subscribe' cause only fires for a new subscriber, so the only workaround is to unsubscribe and resubscribe. Add `requestFrame(cause?)` / `invalidate()` on the engine and services, coalesced into the next rAF.
- A handler that keeps throwing is logged once and then called again every frame. A renderer that throws after context loss or a missing uniform then builds an Error with a stack trace 60 times a second for the rest of the presentation, which shows up as steady scripting time and GC churn in a profiler. Unsubscribe after N consecutive throws, or stop calling until the next discontinuity.
- Scroll, keyboard and custom sources get a frame on every rAF while 'playing', and the frame has no positionDelta or changed flag. A keyboard-driven presentation sits in 'playing' for its whole life, and every host canvas redraws identical frames at 60 Hz. That costs GPU and battery for hours of a kiosk run. The plan lists this as a risk and leaves it to the host. Add positionDelta (B has it), or let a subscriber ask for frames only on change.

#### Minor issues

- During a seek, readPosition returns undefined and the loop keeps requesting rAFs without calling handlers. A slow video seek of hundreds of ms burns empty rAFs. The cost is small, but stopping the loop and restarting it on seekComplete would be cleaner.
- frame.progress(name) costs two Map lookups by string per call, and duplicate names add a scan per call. With 50 bindings at 60 fps that is negligible. Document that hosts should cache the action lookup, or offer a handle API (getProgressHandle(name) -> () => number) so the string hashing is gone.
- pause() now also runs _onTimeHandler, which dispatches and emits 'time'. That adds one more ProgressbarController DOM write per pause. Harmless, but it is a behaviour change that should be listed with the others.
- The 10,000-frame performance spec counts index builds but does not check allocation. Add a spy check that no array or closure is created per frame, or at least an identity check on the frame object, which B has.
- The recipe's SceneController calls loseContext in detach. That is good, but nothing warns that attaching per timeline action creates a GL context, compiles shaders and uploads textures inside the tick, which blows the 16 ms budget and runs into the browser's limit of about 16 live contexts. The recipe should say: attach in init actions.

#### What is good

- Nothing runs while nothing subscribes: the FrameClock is created lazily on the first onFrame, so there is no rAF, no eventbus broadcast and no allocation. That is the right default for presentations that do not use frames.
- Each engine has exactly one rAF loop, which reuses a single IFrameInfo and a progress method bound once. Subscribers live in a copy-on-write array, so dispatch allocates nothing per frame.
- There is no eventbus frame event. That avoids three .slice() snapshots per broadcast (eventbus.ts:290-295), the includes() scan per handler, the args array, and the ActionRegistryEventbusListener lookup on every event (actionregistry-eventbus-listener.ts:33-44) at 60 Hz.
- The rAF is re-requested in a finally block, and destroy() is the first step of _destroy. Cancelling the pending frame and dropping the subscribers releases host closures even for controllers outside containerSelector, which are not detached at destroy (eligius-engine.ts:1237-1243).
- Progress is pure and there is no binding registry, so there is nothing to leak across loop wraps, scrubs or switches.
- The engine creates no GL resources, canvases or observers. Everything GPU-related is owned and released by host code in detach, which has one clear owner.
- The progress index is built once per timeline URI and is bounded.

### Plan b

**Score:** 4

#### Fatal flaws

- Parameter bindings pile up and duplicate in long-running presentations. TargetRegistry releases a binding only lazily: on an evaluated frame where `action.active === false`. If an action is ended and restarted with no evaluated frame in between, the old binding sees active === true and stays, and the restarted start operations run animateParameter again and add a second binding. The code paths that do this:
(1) Loop wrap. RafPositionSource reports `duration` and then `0` in one synchronous _onTick (raf-position-source.ts:207-221). The forward dispatch ends an action spanning [0, duration) (end event at duration). The backward dispatch restarts it (`!action.active && action.duration.start <= to`, eligius-engine.ts:1680-1686). _runEndsThenStarts gates the start behind Promise.all of the ends (:1712-1740), which is a microtask, so it finishes before the next rAF. TimelineAction.start and end flip `_active` synchronously (timeline-action.ts:56-75). The result is one extra binding per animateParameter per loop: a full-length 'background scene' action in a looping kiosk gains bindings without bound, and the per-frame work and the redundant setParameter writes grow with it.
(2) Scrubbing. Seeks queued while paused, or any video seek (frames are held while _seekDepth > 0), run their reconciles with no frame in between. Seeking out of a range and back into it duplicates the binding.
This breaks the CLAUDE.md rule 'long-running timelines must not accumulate memory'. Fix: release the binding from the engine when the action's end() is called (an action-end hook, or an activation generation stored in the binding and compared per frame), not from the next frame.

#### Major issues

- Same 10 Hz judder from the `[lastReported, lastReported + tickInterval]` clamp as plan A (see A's first major issue). B also stores the 'end' frame and depends on this clamp to never pass the duration. Clamp to duration and the wrap point only.
- The opt-in 'timeline-frame' eventbus event is a profiler hotspot by design. Each broadcast takes three slices (interceptors, listeners, handlers; eventbus.ts:290-295) and creates the args array [frame], calls `_getEventHandlers(...).includes(handler)` per handler, and runs ActionRegistryEventbusListener.handleEvent (a string Map lookup) per frame. It also pushes the reused, mutable IFrameInfo through interceptors and handlers that can keep it. Cut it. Controllers already have services.onFrame.
- CanvasController renders on every frame no matter what positionDelta is. Scroll and keyboard timelines stay 'playing' indefinitely, so a WebGL scene redraws identical frames at 60 Hz for the whole presentation. IntersectionObserver gating only helps when the canvas is off screen. Skip render when jump is false, positionDelta is 0 and the renderer has not asked for continuous frames (an `animating` flag on IRenderer).
- AssetStore keeps every ImageBitmap, Blob and ArrayBuffer for the engine's whole life. After setup() uploads textures and parses a .glb, the CPU copies stay referenced, so the presentation holds both a GPU copy and a JS-heap copy of every asset. Tens of MB of models and textures stay resident for hours. There is no release operation and no take-on-get semantics. Add `take(name)` (get and delete) or a releaseAssets operation, and document that renderers should take. Measure with a heap snapshot after init, compared with the asset byte total.
- EngineServices 'tracks the removers it handed out, so dispose() removes them'. The plan does not say whether entries are pruned when the caller unsubscribes. A CanvasController or PinnedElementController attached and detached per timeline action in a looping presentation would add a dead remover on every cycle until the engine is destroyed. Specify a Set with delete-on-unsubscribe, and test it with 1000 attach/detach cycles and a constant size.
- Making CanvasController the declarative pattern encourages attaching it inside timeline actions. Every attach creates a canvas and a GL context, runs renderer.setup (shader compile, texture upload) and creates a ResizeObserver, an IntersectionObserver and a matchMedia listener. Every detach loses the context. Context creation and program linking take tens of ms on the start-operation path, which blows the 16 ms budget. Browsers also cap live contexts (Chrome warns and drops the oldest at about 16), and contexts that were lost but not yet garbage-collected count against the cap. Neither the docs nor a lint warning steer hosts to init actions.
- Bindings run in registration order and 'the latest wins', so overlapping bindings each call setParameter on the same parameter every frame. Each call can be a uniform upload or a Lottie goToAndStop, the second of which re-renders SVG synchronously. Collapse to one write per (target, parameter) per frame.
- 'Target missing: log once per binding'. Bindings are created again on every action start, so a CanvasController whose async setup has not finished yet logs a new error each time a timeline action starts or loops. DevTools keeps every logged object alive, so logging the binding retains memory over a long run.
- PinnedElementController uses one frame subscription and one ResizeObserver per label, and builds a translate3d string every frame for each label whenever the camera moves. With 50 labels that is 3000 strings per second plus 50 style writes per frame (style recalc and composite, no layout). It is acceptable, but it should share one overlay subscription and one ResizeObserver across labels and batch the writes. It also needs a profiler check: in a Performance trace there must be no Layout entries inside rAF while the labels move.

#### Minor issues

- CanvasController keeps 'the last frame' to re-render on resize or visibility, but IFrameInfo is the clock's reused object. That works only because it is mutated in place, and it contradicts B's own 'do not retain' rule. Copy the few fields it needs.
- The frame clock handles hidden tabs only by clamping deltaTime. Returning from a hidden tab yields one huge catch-up tick (maxCatchUp is Infinity by default, eligius-engine.ts:487-493). In B that tick also mass-creates and mass-drops bindings and runs a renderer frame in the same task. Recommend a finite maxCatchUp default when frame features are in use.
- The FrameClock is created in every engine constructor, even when nothing subscribes. That is cheap (no rAF), but A's lazy creation is cleaner.
- Binding evaluation is skipped when jump is false and positionDelta is 0. The 'pause' frame has jump false and usually positionDelta 0, which contradicts the table's 'Bindings are evaluated once in the pause frame'.
- The scope of the fixture for the 'no per-frame allocation' identity test is good, but it does not cover the registry's per-binding `out` arrays or the PinnedElementController strings.

#### What is good

- One rAF loop per engine, idle with no subscribers, reused IFrameInfo, and the rAF re-requested in a finally block, the same as A.
- positionDelta and jump let consumers skip work. The registry already skips bindings when nothing moved.
- CanvasController gates rendering with an IntersectionObserver, loses only the contexts it created, releases idempotently in detach while collecting errors, and uses an attach-generation guard. These are the right GPU hygiene steps.
- PinnedElementController writes only transform and visibility, rounds to 0.5 px and skips unchanged writes, and reads layout only on attach and resize. That is reflow-safe by design.
- A throwing frame handler is unsubscribed instead of throwing at 60 Hz.
- Per-binding reused output arrays for array interpolation.

**Preferred**

Hybrid, built on A. A has no memory-growth path, costs nothing when unused, and puts no eventbus traffic on the frame path. B as written leaks and duplicates parameter bindings on every loop wrap of a full-length action and on every scrub that leaves and re-enters an action range (verified against eligius-engine.ts:1680-1686 and :1712-1740 and timeline-action.ts:56-75), and it adds a 60 Hz eventbus broadcast. Take from B: positionDelta and jump, unsubscribing a throwing handler, and the 'overlay' phase ordering if pinned labels ever ship. Then fix the clamp judder that both plans share.

### Things to cut

- The opt-in 'timeline-frame' eventbus event in B: 60 Hz broadcasts through three snapshot slices, the includes() scans and ActionRegistryEventbusListener, carrying a reused mutable payload.
- B's frame-lazy binding release (TargetRegistry releasing on `!action.active` at the next evaluated frame). Replace it with an engine-driven release on action end, or cut F4 bindings from this spec.
- B's AssetStore as a keep-forever cache. Either 'take' semantics or cut F5 entirely (A's host-operation recipe).
- The upper clamp `lastReported + tickInterval` in both plans' RafPositionSource.getFramePosition. Clamp to duration and the loop wrap only.
- Keeping a throwing handler subscribed (A's 'log once, keep calling').

### Things missing

- An `invalidate()` / `requestFrame()` API on the engine and services, so a paused or stopped scene can be redrawn after a resize, a DPR change or context restore. Neither A nor B (outside its own CanvasController) offers one, and setting canvas.width clears the canvas.
- A 'frames only on change' mode, or at least positionDelta (missing in A), so scroll and keyboard presentations do not redraw identical frames at 60 Hz for hours.
- Long-run memory tests: 1000 loop wraps and 1000 attach/detach cycles of a frame-subscribing controller, checking that subscriber, binding and remover counts stay constant. Neither plan has a loop-wrap leak test.
- A smoothness test: across stubbed frames whose timestamps straddle tick boundaries, positionDelta/deltaTime stays constant (it catches the clamp judder).
- Profiling acceptance criteria in a real browser, run manually once per phase. Chrome Performance trace over 60 s of playback: at most 2 'Animation Frame Fired' per frame while ticking, no Layout inside rAF callbacks, flat JS heap (no sawtooth growth beyond the minor-GC baseline), and no long tasks at action boundaries.
- Guidance or a lint warning against creating GL contexts or canvases in timeline-action start operations (context cap of about 16, and shader compilation inside the tick).
- A finite maxCatchUp recommendation for frame-driven presentations returning from a hidden tab, because the single catch-up tick then also runs a renderer frame.

### Recommendations

- Ship A's phases 1 and 2 with three changes: (a) RAF getFramePosition clamps only to [lastReported, duration] (plus the wrap point), not to lastReported + tickInterval; (b) add positionDelta and jump to IFrameInfo; (c) unsubscribe a handler after it throws, or after N consecutive throws.
- Add `engine.requestFrame()` / `services.requestFrame()` (coalesced, cause 'invalidate') and use it in the recipe's resize and contextrestored paths.
- If F4 is ever built, release bindings synchronously from the engine when TimelineAction.end() runs: store an activation generation on the action and compare it per frame, or keep a per-action binding list that the engine clears in _runActionMethod('end'). Never use a lazy check on the next frame. Collapse bindings to one write per (target, parameter) per frame.
- Never route frames through the eventbus. Keep onFrame on the engine and services only.
- If F5 is built, store assets with take-on-get semantics, or close and release them after the renderer's setup, and test with a heap snapshot that ArrayBuffers are gone after setup.
- Measure each phase in a real browser: rAF callbacks per frame (target 1 for the clock plus 1 for the tick), frame scripting time with 0, 1 and 50 subscribers, allocation sampling over 10 s (target: no per-frame allocations from Eligius code), steady JS heap after 1000 loop wraps, Layout entries in rAF with pinned labels (target 0), and live WebGL contexts after 100 attach/detach cycles.
- Document the 16 ms budget for subscribers, and that GL context creation and shader compilation belong in init actions, not timeline-action starts.

## api

**Lens**

API, maintainability and testing: public API shape and naming, whether F1/F2/F4 really serve the non-WebGL uses, export surface and entry boundaries, schema, metadata, linter and Eligian impact, documentation burden, jsdom testability, estimates and increment size.

### Plan a

**Score:** 6

#### Major issues

- It does not deliver what the owner's scope widening asked for. The brief says F1, F2 and F4 must serve canvas 2D, SVG morphing, audio and Lottie scrubbing 'just as well', and that F4 keeps 'configuration and the Eligian DSL declarative'. Plan A drops F4 entirely. Every frame-driven visual then needs host TypeScript: the only consumer, Eligian, gets nothing it can express in the DSL. Eligian's operation registry and controller metadata come only from eligius/metadata, and Plan A adds no operation, no controller and no metadata.
- The Lottie claim is overstated. `engine.onFrame(frame => anim.goToAndStop(...))` uses an `anim` the host never obtains. The lottie animation item is created inside LottieController.attach after a dynamic import (lottie-controller.ts:114 `animationItem`), so the host has to dig the controller out of the element's jQuery data and fight the controller's own `autoplay`/`loop` (lottie-controller.ts:58-59). That is not 'a host one-liner', and the plan writes no test for it.
- Progress is looked up by name only (`frame.progress('Reveal')`). Timeline action names are not unique: the duplicate check covers only `actions`/`eventActions` (configuration-resolver.ts:501-505). The plan's 'greatest start <= position' rule is surprising semantics baked into a public API. A typo returns `undefined` silently and nothing can lint it, because `progressAction` lives in generic addControllerToElement data that the linter never validates. There is no `services`-level way to ask 'does this action exist' at attach time.
- Changing pause() to call `_onTimeHandler` and emit 'time' before 'pause' changes the transport event order that adapters and specs observe (eligius-engine.ts:580-592 emits only 'pause' today). The plan lists no update to eligius-engine-transport.spec or the engine-eventbus-adapter specs for this ordering. Combined with the source latch, it is the riskiest change in the plan, yet it is buried inside increment 1.4.
- The canvas recipe (Phase 3) lives in `src/test/fixtures/example-frame-controllers.ts`. It is test code that the README quotes but that cannot be imported from the package. It will rot without anyone noticing, because nothing type-checks the README snippet against the fixture.
- IFrameInfo has no 'jump'/'positionDelta' flag. Hosts that redraw only on change, such as scroll or keyboard timelines, or that reset integrators, must enumerate nine cause strings. Adding a cause later is then a silent behaviour change for every `cause !== 'frame'` check.

#### Minor issues

- `IEligiusEngine.onFrame` is required, yet services.onFrame has a runtime 'engine has no onFrame' branch. Both ideas appear in the same design and contradict each other. Pick one (optional member or required member).
- Phase 1 at 3 days is tight: 6 increments, including a source-semantics change (pause latch) and 9 transition rows with deferred-seek, shared-source and autoplay-rejection tests. 4 to 5 days is realistic. Phases 2 and 3 are fine.
- The deltaTime cap is hardcoded at 0.1 s with no option, while the hidden-tab return is flagged 'frame', not a discontinuity. The plan's own risks section admits that integrators then see a large position jump with a small deltaTime.
- Placing FrameClock in src/util is fine, but util has no barrel and holds mostly exported helpers. A comment or a `src/util/frame-clock.ts` @internal tag is needed so TypeDoc does not pick it up if someone later adds it to index.ts.
- The 'subscribe' cause frame fires for a controller attached in an init action before start(). That is fine, but it is undocumented in the TypeDoc of onFrame.

#### What is good

- It verified the code before proposing. It lists exactly the test doubles that implement IEligiusEngine and will break: engine-input-adapter.spec.ts:97 `createMockEngine(): IEligiusEngine` and engine-eventbus-adapter.spec.ts:532 are typed literals that fail typecheck the moment a required member is added. Plan B forgot them.
- Pause is handled correctly end to end: after the latch, the engine dispatches up to the stored position and emits 'time'. Without that, engine.position (eligius-engine.ts:427 reads `source.getPosition()`) would show the latched value while the actions between the last tick and the pause stay unstarted until resume.
- Pull-model progress (`frame.progress(name)` inside the renderer's own handler) has no ordering problem between parameter writes and rendering, and no binding lifecycle that can leak.
- `isFramePositionSource` mirrors the existing `isSeekable` guard naming. `addFrameListener` reuses BaseController's `eventListeners`/`beginAttach`/`detach` (base-controller.ts:50-94) and base-controller.ts is already skipped by the metadata generator (ctrls-metadata-generator.ts:273), so there is zero metadata or DSL churn.
- No eventbus frame event. That avoids per-frame snapshots in Eventbus.broadcast and accidental 60 Hz event actions through ActionRegistryEventbusListener.
- The DOM-free entries, schema, linter and importers are untouched. The manual frame scheduler injected through `engineOptions` makes every increment deterministic under jsdom without global stubs.
- The names are fully generic: no WebGL in any F1 or F2 identifier.

### Plan b

**Score:** 4

#### Fatal flaws

- Bindings leak on every loop iteration, against the rule that long-running timelines must not accumulate memory. The registry releases a binding lazily, only when an evaluated frame sees `action.active === false`. On a RAF loop wrap the same synchronous animationInterval callback first ends the action that reaches the duration (forward dispatch to `duration`) and then restarts it (backward dispatch from duration to 0, raf-position-source.ts:207-225 via eligius-engine.ts `_dispatchActionsBetween`). TimelineAction.active is true again before any frame runs, so the old binding never observes inactivity. The restarted start operations call animateParameter, which binds a second one for the same action object. A looping presentation gains one binding per loop forever. The same happens whenever a seek-back and a seek-forward (or any end+restart) are coalesced into one frame, because notify() coalesces. The `bind()` API has no dedupe key and no per-run generation. The actions-and-dispatch dossier explicitly recommended that the engine release bindings when active flips; Plan B chose polling.
- PinnedElementController as specified breaks `npm run metadata`, and with it the build. Its data property `point: [number, number, number] | string` goes through the union branch of property-type.ts `toTypeEntry`. The tuple member's text `[number, number, number]` has no alias, does not start with Record/(, and does not end with `[]`, so `toParameterType` returns `{name: '[number, number, number]'}`. `assertParameterType` then throws, because that name is not in PARAMETER_TYPES (src/operation/metadata/parameter-types.ts:13-47). The plan lists this as a generic 'risk' but ships the exact signature in its API design and in increment 6.1.

#### Major issues

- Every rendered frame shows the previous frame's parameter values. The TargetRegistry subscribes to frames lazily on the first binding (3.1), which happens in timeline start operations. The CanvasController subscribed earlier, in an init action (the plan's own example). Both are in the 'render' phase and run in registration order, so renderer.render runs BEFORE the registry writes setParameter values in every frame. The two phases offered ('render', 'overlay') have no 'update' phase that runs first.
- Exact pause is broken at the engine level. Increment 1.3 says 'the engine needs no change', but `engine.position` reads the latched `source.getPosition()` immediately (eligius-engine.ts:427), while actions between the last tick and the latch are only reconciled on resume (`_reconcileNextPosition`, eligius-engine.ts:1593-1600). While paused, the frame, engine.position and ProgressbarController disagree with the set of started actions and bindings. An action starting at 1.02 s with a pause at 1.04 s shows no binding in the 'pause' frame.
- E340 keys on the property NAME `renderer` inside generic addControllerToElement data. The linter has no data flow from getControllerInstance to addControllerToElement. LottieController already declares a `renderer` property, typed `@type=ParameterType:string` in metadata (lottie-controller.ts:54-57), so a Lottie configuration with a string renderer is flagged as an unknown renderer whenever `customRenderers` is given. The same name-collision problem applies to `target` for E320 context collection.
- E320 produces false positives by design. Targets that host code registers through `services.getTargets().register('morph', ...)` (the plan's own 2D/SVG example) are invisible to the linter. As soon as a configuration declares any literal `target` (for example a CanvasController 'globe'), E320 'only fires when the configuration declares targets', and it flags `animateParameter {target: 'morph'}`.
- animateParameter needs the binding's timelineUri, but IEngineServices as specified exposes only onFrame, getTargets and getAssets. 'EngineServices exposes the current timeline URI through the engine pick' is not a member anywhere in the API design, so the release rule ('write only when the URI matches') cannot be implemented as written.
- The semantics table ships an unresolved design question inline. In the loop wrap row it reads: 'final values at progress 1 for completed actions (the frame position is still >= their end when the release is evaluated? no, 0) → progress 0 → from'. So an action that runs to the end of a looping timeline snaps to `from`, not `to`, on wrap, and nobody decided whether that is intended.
- The new `renderers` registration kind makes CanvasController unusable from Eligian until Eligian ships a grammar change (`renderer` in the `extensions` block). It also touches TRegisteredResourceKind, both importers, registration-shape, lint options and lint-importer. All that surface exists to avoid making the renderer a controller subclass, which registers today under `controllers` with no importer change.
- The test doubles that break are missing from the increments. Adding the required `onFrame` breaks typed literals in engine-input-adapter.spec.ts:97 and engine-eventbus-adapter.spec.ts:532, which 1.4 does not list. `TMockServices` is a mapped type where every member is a `vi.fn` (engine-services-factory.ts:17-20), so 'a real TargetRegistry' and an `emitFrame` helper do not fit the declared mock type without reshaping the fixture.
- The estimates are not credible. 13.5 days cover about 25 increments with 4 lint codes plus seeded corpus entries, a new importer kind, two new controllers with observers and context loss, a Lottie change, 2 new events, an asset store, a new `@frame` alias across tsconfig and tsdown, and a hand-off document. Phase 3 (registry, two operations, LottieController, three lint codes) at 2.5 days and Phase 4 (importer kind plus a full CanvasController) at 3 days are each about half of what they need. A realistic total is 20 to 25 days.
- The public surface is roughly 40 new exported names (frame types, easings, interpolateParameter, target, projector and renderer types, asset types, two controllers, three operations, two events, four lint codes, three new IEngineServices members, ITimelineAction.progressAt, IOperationScope.action). Each needs TypeDoc with @example, README sections, CLAUDE.md updates (structure, alias table, controllers, events, lint codes) and CHANGELOG entries. It all freezes DSL positional order before any real presentation has validated the shapes.

#### Minor issues

- The opt-in 'timeline-frame' event broadcasts a REUSED mutable IFrameInfo through interceptors and listeners. Its argument type then lands in the generated events metadata (the DOM-free eligius/metadata entry) for a payload nobody should retain.
- `hasFramePosition` breaks the established `isSeekable` naming of the capability guard (Plan A's `isFramePositionSource` matches it).
- getActionProgress lives in src/action but is exported through `@frame/index.ts`. The ownership is confusing, and the new `src/frame` top-level directory plus its alias adds maintenance (tsdown aliasPlugin at tsdown.config.ts:7-28 already has the @importer duplicate and lacks @adapters).
- LottieController 'target as LAST property' is ambiguous. The data interface is `ILottieControllerMetadata extends IInnerMetadata` with `url` declared on the outer interface (lottie-controller.ts:85-93), so 'last' depends on where the generator places inherited members. 'Registering pauses autoplay' silently overrides a configured `autoplay: true`.
- The `pause` frame has `jump:false` and often `positionDelta:0`, so by the registry's 'evaluate only on jump or positionDelta' rule it can skip the very frame that should settle bindings after the pause latch.
- preloadAssets duplicates part of loadJson ('json' type) and adds a per-engine store whose ImageBitmap `close()` on dispose can free textures that a renderer still holds during its own detach in the same destroy.
- IOperationScope.action is required for animateParameter, but the operation spec harness `createDefaultScope` sets no action, so every animateParameter spec has to hand-build scopes.

#### What is good

- It is the only plan that actually answers F4's declarative requirement. Its names are generic (setParameter/animateParameter/target, not 'scene'), and it proves F4 on a non-canvas, non-WebGL use case: LottieController as a parameter target.
- IOperationScope.action, with the `_pushScope` proxy addition (action.ts:113-130), is the correct, minimal way to let operations see their owning action. It belongs in any hybrid.
- The easing names are a literal union, so the existing E120 rule checks them through metadata with no new lint code.
- The CanvasController seams (createContext, getWindow), observer fixtures, the generation counter for pending setup, and an idempotent detach that releases everything and then rethrows are well thought out for jsdom testing.
- F7 is handled honestly as 'template: already works', with tests that lock the resolver and the lint behaviour.
- The services-owned frame removers are disposed with the engine, matching the EngineServices.dispose lifecycle (engine-factory.ts:304-313).

**Preferred**

Hybrid, built on Plan A. Take Plan A's F1 and F2 in full. They correctly dispatch on pause, add no eventbus event, use pull-model progress, follow the isFramePositionSource naming, and list the test doubles they break. Add a slimmed F4 from Plan B: IOperationScope.action, setParameter/animateParameter with generic names, and E120 on easing. Fix B's binding lifecycle as part of that: the engine releases a binding when the owning action's run ends, keyed by a per-run token, and bindings are evaluated in an 'update' phase that runs before render handlers. Drop B's renderers kind, PinnedElementController, preloadAssets, E320 to E340 and the timeline-frame event. Plan A alone does not meet the owner's declarative F4 requirement. Plan B alone has a loop-wrap binding leak, a metadata-generation break and a one-frame render lag.

### Things to cut

- Plan B: the 'renderers' importer kind. A host renderer can extend BaseController and register under `controllers` today (registration-shape.ts checks init/attach/detach), with no Eligian grammar change.
- Plan B: PinnedElementController (F6). Its `point` tuple type breaks metadata generation, and projection is renderer-specific host code that addFrameListener already makes trivial.
- Plan B: preloadAssets, AssetStore and the asset-load-* events (F5). A host custom operation in initActions plus the existing broadcastEvent covers it. Texture upload is renderer work anyway.
- Plan B: lint codes E320 and E340. Both match on property names in generic addControllerToElement data and give false positives: Lottie's `renderer` property, and host-registered targets.
- Plan B: the opt-in timeline-frame eventbus event, which broadcasts a reused mutable object through interceptors and event actions at 60 Hz.
- Plan B: the new src/frame top-level directory and @frame alias. src/util plus src/action suffice, and the alias adds sync burden in three config files.
- Plan A: the README canvas recipe that quotes test fixtures. Keep one small typed example under a docs/examples path that typecheck covers, or drop the quote.

### Things missing

- Both: a per-action-run identity (start generation) on TimelineAction or in the engine. Without it, nothing keyed by action, whether progress consumers or bindings, can tell 'ended and restarted in the same tick' from 'still running'. Loop wrap and coalesced seeks hit exactly this case.
- Both: an ordering contract between parameter updates and rendering within a frame (an 'update' phase before 'render'), with a test that asserts the write happens before the draw in the same frame.
- Plan A: any declarative F4 path for Eligian authors, or at least a documented decision with the owner that F4 is deferred, since the brief makes it a requirement.
- Plan A: a way for host controllers to validate a progress action name at attach time (for example a services lookup of timeline action names), since `frame.progress` silently returns undefined on typos.
- Plan B: engine-side dispatch on pause, so the latched engine.position and the set of started actions agree while paused.
- Plan B: a decision, not an inline question mark, on what a binding writes at loop wrap for actions that end at the duration.
- Both: an explicit spec update for eligius-engine-transport.spec covering the changed pause semantics (latched off-grid position, and in Plan A the extra 'time' event before 'pause').
- Both: a test that a hidden-tab return (large rAF gap) followed by a RAF catch-up jump past maxCatchUp produces a sane frame. Neither marks it as a discontinuity.
- Both: an Eligian impact note for the IEligiusEngine and IEngineServices interface additions. Eligian's own tests may hand-build engines or services, the same way Eligius's own specs do.

### Recommendations

- Start with Plan A Phase 1 and 2 as written, but split increment 1.4 so that the pause-ordering change (dispatch plus 'time' before 'pause') is its own increment with explicit transport-spec updates.
- Add a run token to TimelineAction (incremented in start()) and expose progress consumers and bindings keyed on (action, runToken). The engine, not a frame poll, should release bindings when end() is called for that run.
- If F4 ships, evaluate bindings in a FrameClock phase that always precedes subscriber handlers. Do not rely on registration order.
- Make the renderer a BaseController subclass contract (an abstract helper in src/controllers/helper or a types-only IRenderer used by a host controller). That avoids a new importer kind and an Eligian grammar change, keeps the metadata generator's 'first exported class' rule safe, and keeps the abstract helper out of src/controllers/*.ts.
- Before adding any controller data property, run `npm run ctrls-metadata` on a stub first. Tuples, `readonly` arrays and DOM types must map to PARAMETER_TYPES, or the build fails.
- Keep the linter scope to what is statically checkable without name-based data flow: E120 on easing literals and template name checks that already exist. Defer target and parameter codes until operations carry an explicit controller reference the linter can resolve.
- Re-estimate. The hybrid is about 8 to 10 days (Plan A at 5.5, plus roughly 3 for a correct F4 with lifecycle tests). Plan B as written is 20+ days, not 13.5.
- Update the typed IEligiusEngine doubles (engine-input-adapter.spec.ts:97, engine-eventbus-adapter.spec.ts:532) and the TMockServices mapped type in the same increment that adds the members, so every increment stays green.
