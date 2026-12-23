# 010 critiques

Written by three adversarial Opus critics on 2026-12-23 (gsap-integration workflow, design mode). Citations are file:line at commit 69fbf6be.

## Timing and lifecycle

### Lens

TIMING AND LIFECYCLE. I checked both semantics tables against src/eligius-engine.ts, src/util/parameter-registry.ts, src/util/frame-clock.ts and src/action/timeline-action.ts, and ran new probes. All probes are in C:\Users\scab\AppData\Local\Temp\claude\s\015306633786\scratchpad: gsap-scripts\crit1.mjs, crit2.mjs and crit3.mjs (real gsap 3.15.1 in jsdom), and crit\probe.mts (the real ParameterRegistry and a real EngineFactory engine). No repository file was changed. No browser was used, so ms figures are jsdom only.

### Plan a

#### Score

5

#### Fatal flaws

- The attach renders time 0, not the current position, and the correction waits for a frame the engine may hold back. attach ends with totalTime(0, true); the position-correct value comes only from the registry's next 'update' frame. The engine holds every frame while _pendingSeeks > 0 (src/eligius-engine.ts:988-990), and navigate() raises that counter at call time and lowers it only in .finally. That covers the source init of a route on another timeline (_prepareProvider in _switchTimeline) and the source.activate() of a video. MEASURED with a real engine (crit\probe.mts, probe B): navigate() to a timeline whose source needs 1.2 s to init. After 0.9 s the OLD timeline was still 'playing' at 1.1 s, an action that starts at 0.6 s was active, 0 frames had been delivered and its animateParameter had 0 writes. It never got one before the switch. With the plan's own fromVars {opacity: 0} example, that element is invisible for the whole wait. The same happens after a cross-timeline navigate to a video route: an entrance that finished long ago shows opacity 0 until play() resolves. The table rows 'Action start: start state at once, the value for the position in the next frame' and 'Seek into it: same as playback' are false in this window. The plan has no hook to fix it, because it forbids registry changes.
- The central claim 'a deep link gives the same picture as playback' is false for host timelines (I2). GSAP captures each child's start value when that child first renders, and totalTime(0) initialises only the children at time 0. MEASURED (crit1.mjs, probe 3): gsap.timeline().to(el, {opacity: 1, duration: 4}, 0).to(el, {opacity: 0, duration: 4}, 2), read at 3.5 s, gives 0.3125 after playback and 0.5469 after a direct seek. The plan's 60-step check covered eases, keyframes, repeat and yoyo, never overlapping children. Rendering once just after each child's start time during the build fixes it (0.3125 both ways). The plan does not have that step.

#### Major issues

- The release write lands on the NEXT action's controller. The plan says 'the release write finds no target and cannot undo the revert'. That holds only when the name is not reused. Released bindings look the target up by name and write after all active bindings (parameter-registry.ts, second loop of _runFrame), and 'progress' and 'time' are different slots of one playhead. MEASURED: action 1 drives title.progress, action 2 registers its own 'title' and drives title.time. After a seek to 5 s the log is 'B.time=1 B.progress=1', so tween B sits at its end. On a paused engine it stays wrong until the position moves.
- The flagship example shows the wrong picture. 'The title enters in 0.6 s, stays, and is restored at 7 s' with fromVars {opacity: 0} on [2, 7]. A from() tween ends at the authored value. MEASURED (probe 6): with authored opacity 1 the sequence before/start/end/after is 1, 0, 1, 1, so the title is fully visible from 0 to 2 s, blinks out at 2 s, fades in, and is still visible after 7 s. With authored opacity 0 it is 0, 0, 0, 0 and never appears. Hidden CSS plus toVars, or an element created in the start operations, is the pattern that works. Neither the table nor the README plan says so.
- The one-controller-per-element guard misses the overlaps that I2 creates. It looks only at the selected elements, while a host timeline tweens descendants ('.word', '.rule'). Two controllers can then animate one descendant undetected. MEASURED (probe 8): authored opacity 1, both rendered, A reverted first and then B, leaves 0.2 for good.
- When the guard does fire, the result depends on the path. Playback starts the earlier action first, so the later one fails. A seek into the overlap starts actions in configuration order (_reconcileActions iterates timelineActions unsorted, src/eligius-engine.ts:2795), so the other one can fail. After the first action ends, playback never shows the second tween, while a deep link to the same position does.
- I4 snapping lands before the route. ScrollTrigger rounds the snap target to whole pixels (Math.round(start + endValue * change)) and the recipe has no correction. For 12 s of 60 s over 4567 px the source rests at 11.9947 s, so the route is not current and its action has not started. Over a sample of scroll heights this happened in 41% of cases. The planned test only checks that snapTo returns the nearest route, not where the position ends up.
- I4 keeps a stale scroll range. The trigger is created in doInit, before the init actions and before any start operation adds or shows content, and `end` as a function is evaluated only on refresh. MEASURED (crit3.mjs): the content height doubled, scrolled to the middle, progress was 1, so 'end' and timelineComplete would fire halfway. The existing ScrollPositionSource reads scrollHeight on every update and does not have this fault. The recipe never calls refresh and does not mention it.
- I4 pins from init until destroy. The pin spacer therefore exists while the source is inactive and another timeline is on screen, and each scroll timeline has its own source, so two of them can pin the same element.
- captureFlip and playFlip run during plain seeks. They stand down only while a NAVIGATION capture is held. In a timeline action's start operations, every scrub that re-enters the action starts a wall-clock Flip, also while paused, so the layout moves while the position stands still.
- I5 misses jumps to the current route. The same-timeline capture hangs on routeChange, and _updateRoute returns early when the route object is unchanged. Navigating to 'chapter-2' while at 25 s inside chapter 2 rebuilds the screen without a morph.
- Nothing protects a tween built while a Flip runs. A Flip lasts about 0.5 s of wall-clock time, so an action starting just after a jump can build its tween on a half-moved element. MEASURED with opacity standing in for the transform (probe 7): the revert then restores the mid-flight value (0.4 instead of 1) permanently. The plan leaves this to a sentence in the documentation.

#### Minor issues

- While gsap loads, attach returns a promise, so the action's end operations queue behind it (timeline-action.ts _sequence). A seek out of that action delays seekComplete and holds all frames for the length of the download, CanvasController renderers included, and destroy() waits for the import too.
- The stop row 'pre-tween state' ignores slow end operations. stop() ends actions one after another (src/eligius-engine.ts:2422-2429) while the 'stop' frame is delivered at position 0, so actions still waiting show their start state.
- An element is at time 0 for up to one display frame even in ordinary playback, because the frame callback usually runs before the source tick of the same display frame.
- `to` repeats the action length by hand. For an open-ended action that is timeline duration minus start, which drifts when the timeline is edited.
- A superseding seek() inherits a navigation's Flip capture and morphs, although the table says that seeks do nothing.

#### What is good

- Removing the controller in the end operations is the one arrangement that survives today's lazy release write, and the plan found and explained it correctly.
- It refuses overlapping GSAP writers instead of arbitrating between them. The probes against plan B show that this is the right call.
- Rebuilding from the reverted element on every run, with lazy: false, overwrite: false, suppressEvents true and a dropped reference before revert, matches the spike measurements.
- switchStart is placed correctly: after the reachability check and before the old source is deactivated.
- Flip.from in the first overlay frame is right. At seekComplete the ramps have not written yet.
- Releasing in small steps, with I4 and I5 outside the engine until a browser has proven them.

### Plan b

#### Score

4

#### Fatal flaws

- The overlap algorithm makes elements jump in the middle of playback. When one member of a group ends, the rest is rebuilt from the authored state, so a tween that started from the first tween's value suddenly gets another start value. MEASURED with the plan's own algorithm (crit1.mjs, probe 1): authored opacity 0, A to 1 on [0, 4], B to 0.5 on [3, 8]. At 3.95 s opacity is 0.7025. At 4.00 s, after A ended and B was rebuilt, it is 0.1. The table says only 'the other is rebuilt from the authored state' and does not mention the jump. A hand-over from one tween to the next is the main reason to overlap two tweens at all.
- The headline goal 'same position, same picture' and the claim 'Start values therefore do not depend on the path taken' are false. Rendering at 1e-6 captures only children that start at time 0. Anything with a delay, and every later step of a choreography, captures its start value when it first renders, from whatever the group shows then. MEASURED (probe 2): A to 1 on [0, 10], B to 0 with delay 1 and duration 5 in an action at 2 s, read at 5 s. Playback gives 0.18, seek to 7.9 then 5 gives 0.474, a direct seek gives 0.3. A choreography with overlapping children on its own differs too: 0.3125 against 0.5469 (probe 3). Increment 1.9's property test would fail, and the fix it allows ('in the registry or the run cleanup') means redesigning the group logic.

#### Major issues

- The tie-break depends on the path. Order is action start, then creation. Seek back from 6 s to 3 s with A on [2, 5] and B on [2, 8]: B is still active and A is created after it, so A wins. A fresh engine creates A first, so B wins. MEASURED (probe 4): 0.2 against 1 at the same position. The configuration index is needed as the tie-break.
- FlipController will not morph the elements people want to morph. runFlip leaves out every element for which isAnimating is true, and a layer stays bound for the whole action. The plan also tells authors to 'let the action cover the whole period the effect is visible' and give the tween a short duration. A photo with a 0.6 s entrance tween in a 20 s action therefore counts as animating for 20 s, and every jump into that action snaps it.
- Manual handles break the guarantee again. The plan says a handle 'is rendered at its current time, since it has no start position' when a bound animation in its group is built. On playback the GsapController ramp has already moved, on a deep link its first parameter write comes a frame later, so the bound tween captures different start values. Increment 2.6's test 'the result equals a fresh engine at that position' contradicts increment 2.3's rule.
- Group rebuilds are quadratic and blow the tick budget. Every member that comes or goes rebuilds the whole group, and a seek or stop ends members one by one. MEASURED in jsdom (crit2.mjs), entering and leaving a group on 100 elements: 2 tweens need 6 builds and 15.9 ms, 4 tweens need 20 builds and 62.9 ms. destroy() and stop() also pay for rebuilding members that are ended a moment later. Nothing batches the work of one reconcile.
- 'Other code that writes the same property during the action loses' is false once the tween rests. A layer without group members is not forced, and GSAP skips a render whose clamped time did not change. MEASURED (probe 5): an outside opacity of 0.3 stayed for the rest of the action, then the revert threw it away. With the advised pattern of a short tween in a long action, resting is the normal state, so the result depends on whether the write came before or after the tween finished.
- The flagship example has the same fault as plan A's: from {autoAlpha: 0} on [2, 10] shows the title fully visible from 0 to 2 s, hides it at 2 s, fades it in, and leaves it visible after 10 s. No row of the table covers the time before the action.
- The row 'Every frame while playing: exact at display rate' ignores held frames. During a navigate() to a source that is still initialising, the old timeline plays on without any frame (measured: 0 frames in 0.9 s while the position advanced to 1.1 s). Tweens that are bound in that time are right at first and then frozen.
- The jump bracket can stay open for seconds. jumpEnd fires only when the depth counter is back at 0, and the counter rises when a command is CALLED. A finished seek followed by a queued switch to a video that is still loading keeps the bracket open during the load. captureFlipState then returns null, and the late Flip snaps elements back to a picture the user stopped seeing long ago.
- Unpinning on deactivate happens before the end operations. _switchTimeline deactivates the old source first and ends the actions afterwards (stop() and destroy() do the same). disable(true) removes the pin spacer, which shortens the page and lets the browser clamp the scroll offset, while end operations still measure or animate the old layout. stop() then start() can resume somewhere else.
- Content height changes are left out as an open decision, although Eligius operations add, remove and resize content all the time. MEASURED: after the content height doubled without a refresh, progress was 1 at half the scroll distance. The default end 'bottom bottom' has this problem; only a fixed '+=4000' avoids it.

#### Minor issues

- 'Reverted synchronously when the action ends' holds only when no start operation is still running. With an animateWithClass or wait in the same list, the end is queued (timeline-action.ts _sequence), so the tween stays on screen until that operation finishes.
- Without loadGsap in initActions the tween operation is asynchronous, so a seek out of the action waits for the download with all frames held, and destroy() waits as well.
- The stop row 'authored state' has the same gap as in plan A when an end operation is slow.
- A deep link at page load morphs from the raw layoutTemplate, because FlipController is attached in the init actions. The plan does not mention it.
- The viewport is the default scroller, so the browser's own scroll restoration on Back can arrive as a 'user scroll' after navigate(). ScrollTrigger also writes history.scrollRestoration for the whole page. Only a browser can settle this.
- One new tween on one flipping element finishes the whole Flip, so all other elements jump to their end.

#### What is good

- Building and rendering at engine.position inside bind() is the right answer to the time-0 flash of plan A. It is correct even while frames are held.
- addRunCleanup is the right lifetime primitive. The engine waits for the ends before it runs starts (src/eligius-engine.ts:2681-2714), so the next action always sees the reverted element, and no author can forget it.
- Timeline seconds since the action start as the clock, so delay, repeat and stagger behave and no `to` value has to repeat the action length.
- A tween that starts on a flipping element finishes the Flip before it reads start values. That prevents the permanent corruption measured in probe 7.
- captureFlipState returns null during any jump, so an operation pair never competes with a seek.
- One matched jumpStart and jumpEnd for superseding jumps keeps the first picture and never leaves a capture behind.
- I4 starts with a browser gate, has a pixel-to-route correction, keeps the trigger enabled only while active, and kills its smoothing tween synchronously.

### Preferred

"hybrid". Take the lifetime model from B and the restraint from A. From B: the `tween` operation with a clock in timeline seconds, a render at engine.position inside bind(), and addRunCleanup. That removes plan A's time-0 flash, the release write on a reused target name, and the forgotten end operation. From A: refuse two GSAP writers on one element instead of arbitrating, and keep ScrollTrigger and Flip outside the engine until a browser has proven them. B's overlap groups, forced writes and manual handles are the part that fails its own promise in every probe, and they are also the most expensive part to build and review. As written, neither plan delivers 'same position, same picture': A fails while frames are held and in host timelines, B fails in overlaps, delayed tweens and host timelines.

### Per idea

**I1, position-bound tweens: build as engine code, in a reduced form of plan B.**
- One `tween` operation, one small per-engine registry in the `update` phase, and `addRunCleanup`.
- Reject a second GSAP writer on the same element, checked against the real tween targets and not only the selected elements. Make the outcome independent of start order.
- No overlap groups, no forced writes, no `IScrubHandle`. Leave `GsapController` out of the first phase.
- Plan A's controller plus `animateParameter` should not be the main path. It starts at time 0 and waits for a frame that the engine may hold for seconds.

**I2, host timelines: build as engine code, thin, on the same registry.**
- It is only correct with a priming step in the build: render once just after each child's start time, then return to 0. Measured: this makes playback and a direct seek agree (0.3125 both).
- From a timing point of view a function in `functions` and a `choreographies` class work equally well.
- The duplicate-writer check must use the targets of all children.

**I4, ScrollTrigger source: ship as a documented recipe, and only after a browser gate.**
- Use plan B's rules for the recipe: enabled only while active, exact position within 1 px of a snap point, own smoothing tween killed by seek.
- Add what both plans miss: refresh when the content height changes, and unpin only after the end operations.
- The existing ScrollPositionSource plus CSS `position: sticky` already gives pinning with exact seeks and a live scroll range. If the gate fails on snapping, drop I4.

**I5, Flip: build the engine hook, ship the Flip part as a recipe first.**
- The hook is needed: nothing fires before a cross-timeline jump tears the DOM down. Prefer B's matched begin/end pair over A's single `switchStart`, because A also misses a navigation to the current route.
- Open the bracket when a command runs, and close it when that command settles, not when every queued command has.
- Decide the tween conflict per element state: a resting tween must not exclude an element for its whole action. The simple rule is to flip a wrapper and tween the child, with a warning when both hit one element.

### Things to cut

- Plan B increment 1.5 (overlap groups, unwind and rebuild, forced writes). It produces visible jumps and path-dependent values, and costs a quadratic number of builds.
- Plan B increment 2.3 (manual handles in the scrub registry) and, with it, GsapController from the first release.
- Plan A's rule that a tween needs four start operations and two end operations. A run cleanup replaces the end operations.
- Plan A's `progress` parameter next to `time`. Two slots for one playhead cause the cross-action release write.
- The `seeks` option of FlipController, until someone needs it.
- Built-in ScrollTriggerPositionSource, until the browser gate has passed.
- The claim 'exact' or 'same position, same picture' for host timelines, unless the priming step is built and tested.

### Things missing

- The state of an element BEFORE and AFTER its action. Neither semantics table has that row, and both flagship examples get it wrong: a from {opacity: 0} entrance is visible until the action starts.
- Held frames. Neither plan mentions that navigate() stops all frames while the target source initialises or a video starts, although the old timeline keeps playing.
- A priming step so later children of a timeline and delayed tweens capture their start values at the right moment.
- A test that compares playback, back-and-forth seeks and a direct seek for a timeline with overlapping children and for a tween with a delay.
- What happens when a tween is built while another wall-clock writer (Flip, jQuery animate, animateWithClass) is halfway on the same property. The revert then restores the halfway value for good.
- A rule for gsap still loading that does not block the engine. Today both plans make the end operations, seekComplete, all frames and destroy() wait for the download.
- Refresh of the ScrollTrigger range when Eligius operations change the content height, and the pin order against end operations.
- A tie-break by configuration order wherever start positions are equal.
- A budget for the work of one jump. Both plans measure frames, but the expensive moment is a seek that ends and starts many tweens at once.

### Recommendations

- Build I1 as a `tween` operation on addRunCleanup and a minimal registry: bind renders at engine.position at once, one writer per element, rejected with an error that names both actions.
- Make the duplicate-writer result the same for playback and deep links, for example by checking it in configuration order or by linting literal selectors with overlapping action ranges.
- Prime every built timeline: for each child, in order of start time, render just after its start, then go back to 0 before the position render. Add the playback-against-direct-seek test with overlapping children as an exit criterion.
- Replace both flagship examples. Use hidden CSS plus `to`, or fromTo with both ends, and add 'before the action' and 'after the action' rows to the semantics table.
- Do not return the gsap loading promise from the operation. Bind a pending layer, return at once, and build when gsap arrives if runId and active still match. Then a slow download never holds a seek or destroy().
- Raise the held-frame window as a separate engine question for the owner: hold frames only from the moment the old source is deactivated or the seek starts, not during _prepareProvider. It also freezes CanvasController renderers and animateParameter today.
- If plan A's controller is kept, give it only `time`, generate unique target names per action, and document that the release write goes to whichever target holds the name in the next frame.
- For I5, take B's matched jumpStart and jumpEnd with one bracket per superseded chain, but close it when the running command settles. Add B's 'finish the Flip before a tween reads its start values' rule to the recipe.
- Run the ScrollTrigger browser gate before writing any source code. Include: a content height change during playback, stop then start with a pin, a snap onto a route position at several heights, and Back with browser scroll restoration.
- Add a bench for one seek that ends and starts 4 tweens on 100 elements, with the 16 ms budget as the limit.

## API, tooling, packaging and project rules

### Lens

API, tooling, packaging and project rules. I checked the claims against the repository, the Eligian working tree (read only) and gsap 3.15.1 in the scratchpad (jsdom, plus esbuild 0.28.2 from Eligian). No repository file was modified. NOT checked: real browsers, webpack, Vite, and real plan code (neither plan has any). Commit-level behaviour of the generators was read from source, not run.

### Plan a

#### Score

5

#### Fatal flaws

- The vars check is a denylist, and it lets configuration call arbitrary DOM methods. GSAP calls a target property that is a function. With plan A's own build shape (paused timeline, lazy:false, overwrite:false, inside gsap.context) I ran two cases. `toVars: {"remove": 1}` took the element out of the document at totalTime(0.3), and context.revert() did not bring it back. `toVars: {"click": 1}` fired 62 click events in 60 scrubbed frames, on a tween that is meant to be inert. `replaceWith` also destroyed its element. None of these keys is in increment 1.3's refuse list. This breaks 'revert restores the element' and is effectively method invocation from configuration. Fixable only by swapping the denylist for plan B's allowlist, so increment 1.3 cannot be built as written.

#### Major issues

- E320 is reused for host timeline names, and Eligian throws E320 away. `LINT_RULES_CHECKED_BY_ELIGIAN = ['W111','E320','E330','W331']` (eligian packages/language/src/compiler/eligius-lint.ts:32) filters it because Eligian's validator checks renderers itself. The only consumer would therefore never see the diagnostic that plan A calls I2's name check. If Eligian stops filtering, it reports every renderer mistake twice. A new code is required (plan B's E321).
- I2 through `functions` breaks the 'mould of renderers' shape and gives wrong guidance. describeNonOperation (src/configuration/configuration-resolver.ts:648-673) would tell an author who misuses `heroIntro` to 'call it with the customFunction operation'. That then calls the factory with operation data instead of the timeline context. The linter accepts any custom function as a `timeline`, and run time finds the mistake only after running the wrong function with its side effects.
- 'Vars are not linted' (increment 1.7) contradicts H4 and the fail-fast rule. onComplete, innerHTML, __proto__-like `constructor` keys and scrollTrigger all pass `eligius/lint` and only fail when the action starts, without a JSON path.
- Bad eases and unknown keys are silent. I ran `{opactiy: 0, ease: 'nope'}`: only a console.warn from GSAP and no motion. `gsap.parseEase` returning undefined is a one-line check that plan B has and plan A lists as a risk instead.
- Property chains inside vars reach GSAP as text without an error. Measured: `x: '$operationdata.dx'` rendered translate3d(0px, 0px, 0px); `duration: '$operationdata.d'` gave a total duration of 0, so the tween jumps to its end. W150 is only a warning in the linter. Any parametrised Eligian action needs the workaround of a preceding setOperationData, and then `toVars` is not erased afterwards, because getErasableKeys (src/operation/add-controller-to-element.ts:68-91) counts only keys in configured operation data. It leaks to the next controller in the list.
- The preload advice does not work. Plan A tells hosts to write `import 'gsap'` so the first tween is not late. gsap's package.json has "sideEffects": false, and esbuild 0.28.2 dropped the line ('Ignoring this import because ... was marked as having no side effects', output is only the host's own code). Even when the import survives, getLoadedGsap() is undefined until loadGsap() has resolved once, so the first attach stays asynchronous. A real preload hook is missing.
- The I4 configuration example is wrong. `timelineProviderSettings.<type>` takes `container` (src/configuration/types.ts:441, read at src/engine-factory.ts:508); `containerProvider` is only the per-timeline override key (types.ts:541). As written no container provider is created. The plan's flagship I4 snippet was not checked against the types.
- The recipes cannot be obtained from the package. package.json `files` is ['dist','jsonschema'], and TypeDoc's only entry point is src/index.ts, so src/examples is in neither npm nor the docs site. A host must copy TypeScript from GitHub, rewrite `@/index.ts`, and gets no fixes. For the only consumer, which generates code, that means I4 and I5 are effectively not delivered.
- The I5 operations captureFlip and playFlip are host operations: the generated JSON schema rejects them (oneOf of built-ins), they carry no metadata, and the linter stops all data-flow checks after them. The I4 provider needs `customProviders` in the lint call. The plan does not say so, and Eligian does not pass that option, so its linter reports E001.
- The documented I1 pattern needs six operations per tween with the action length repeated by hand in `to`. Omitting removeControllerFromElement only fails on the second run ('already registered'). An API whose correctness rests on a README rule conflicts with 'invalid configuration fails fast'.

#### Minor issues

- configurationKeys is written `as const` without the project's required `satisfies readonly (keyof <data interface>)[]`.
- `toVars`/`fromVars` differ from the `from`/`to` of animateParameter for no stated reason, and the positional order puts `toVars` first while the plan's own main example uses only `fromVars`, so Eligian authors must write `null` first.
- 'null counts as absent' is a new rule for one controller. The interface and the generated types do not allow null.
- The refuse list contains `text`, which blocks TextPlugin entirely, while `textContent` passes.
- assertSafeAttribute refuses only on*, srcdoc and script URLs, so `attr: {src: 'https://...', style: '...'}` passes. I confirmed both are written, and the unfiltered `style` replaces the inline style that GSAP itself manages.
- The importer wrapper in the I4 example skips every uniqueness and shape check the real importers do (a name clash is silent).
- package.json version bumps are in the increments, but .github/dependabot.yml (which lists jquery and lottie-web for major bumps) is not extended for gsap.
- browser-check items 4 and 5 depend on an ad hoc esbuild transform of a recipe 'already installed through tsx'. esbuild is not a direct devDependency and has no bin in node_modules/.bin.
- The mirror spec checks one direction only; the lottie spec checks both.

#### What is good

- Correct packaging decision, argued from the generated metadata and from Eligian's runtime bundler. The optional peer, the regex external and the `.then(ok, fail)` loader form are right.
- Smallest Breaking surface: one new built-in name, no new importer kind, no new required member on IEngineServices or ITimelineAction (Eligian has hand-written IEngineServices doubles that plan B breaks).
- Data interface is flat and typed Record<string, unknown> with @type tags, so metadata generation and declarations stay clean. configurationKeys matches interface order.
- Found that detaching the controller in the end operations unregisters the target before the registry's release write, so no registry change is needed.
- Increment 1.1 puts throwing gsap mocks in all four DOM-free specs plus a published spec before any feature code.
- The hand-off, CHANGELOG and version bump are part of each releasing phase, so Eligian is never left behind a Breaking release.
- Licence text covers the visual-editor clause and standalone Eligian bundles.

### Plan b

#### Score

6

#### Fatal flaws

- None that stops the design. Two specified artefacts contradict the repository and fail their own exit criteria (captureFlipState metadata, and the missing-peer rows for init actions); both are listed as major because each has a small fix.

#### Major issues

- captureFlipState will not conform to the metadata rules, and the pair cannot lint clean. Outputs come only from properties tagged `@output` in the data interface (getOutputProperties, src/tools/code-generator/metadata-generator.ts), and ICaptureFlipStateOperationData has none for `flipState`. The linter then reports W110 on every correct captureFlipState/playFlip pair in a timeline or init action, because `flow.certain` is true and nothing provides `flipState` (src/lint/rules.ts, W110 block). That contradicts the exit criteria of 3.6 and 5.2. Adding `@output flipState: IFlipCapture` naively also fails: assertParameterType throws for a type name outside PARAMETER_TYPES, so it needs `@type=ParameterType:object` as well.
- The missing-peer semantics are false for init actions. `_initializeTimelineProvider` does `await action.start(...)` with no catch (src/eligius-engine.ts, init action loop), so a rejecting init action rejects engine.init(). Plan B recommends `loadGsap` in initActions and puts FlipController there, then promises 'the engine emits error and playback goes on' and 'jumps snap as today'. In reality a missing or unreachable gsap prevents the whole presentation from starting, for a decorative effect. `loadGsap` needs a non-fatal mode or the table and README must say it is fatal.
- Breaking surface: six operations, two controllers, one provider, one importer kind, a required ITimelineAction.addRunCleanup, three required IEngineServices members and two engine events. The services members break Eligian's hand-written doubles (its else-if.spec.ts and runtime-concatenation.spec.ts, named in specs/009-routing/eligian-handoff.md, which broke the same way in 4.5.0). W4 allows this, but every name is permanent, positional and reserved.
- The Eligian hand-off is only written in phase 5, while phases 1 to 4 are each declared releasable with Breaking entries. W4 makes the hand-off part of the delivery. Phases 1 to 4 also contain no package.json version bump: only 5.3 touches the version.
- The runtime allowlist depends on the browser: a key is allowed when `element.style[key]` is a string. A CSS property that one browser lacks throws there and rejects the start operation, so the rest of that operation list does not run, while it works in Chrome. An unsupported but well-formed CSS name should warn and be skipped; only method, HTML and handler names should throw. jsdom cannot catch this, since all 32 modern properties I probed exist there.
- Public API that has no caller outside the pack is typed into src/types.ts and IEngineServices: IScrubAnimation, IScrubBinding, IScrubHandle, IExternalWriter, IScrubRegistry. The project rule is that internals are not exported, and ParameterRegistry itself is internal behind a narrow interface. Exposing bind, add, addWriter and isAnimating freezes the overlap algorithm as public API.
- The fail-fast rule is only half met. An unknown CSS name or ease is a run-time error whose path is a vars path, not the JSON path; neither the resolver nor lint reports it. The error text needs action name and operation, and the ease check could at least cover GSAP's core ease names in lint.

#### Minor issues

- Parameter order `tween(to, from)` and GsapController `(target, to, from, ...)` is the reverse of the existing animateParameter `(target, parameter, from, to)`. Eligian calls are positional, so authors will swap them. Decide this before release, since it cannot be changed quietly.
- The allowlist accepts `drawSVG` and `morphSVG`, but loadGsap only knows Flip, ScrollTrigger and MotionPathPlugin. Without host registration GSAP only warns and does nothing. Check that the plugin is registered or refuse the key.
- `loadGsap` names both a public operation and an internal loader function.
- `IRevertTweensOperationData {}` is an empty interface. Biome 2 flags it with a fix; use TOperationData as other operations without data do.
- The operation list has no E-code for a `tween` outside a timeline action, which is certain from the list kind and easy to lint. The same holds for a missing `duration` in an open-ended action.
- .github/dependabot.yml is not extended for the new pinned peer.
- The guide text 'reverted tween with number counters' is missing: textContent, value and scrollTop are refused, so counting numbers needs a choreography. Say so in the README.
- Phase 4 leaves pin, touch, refresh and scroll restoration to the manual checklist. It says so honestly, but fakes that round offsets will pass while a browser fails.

#### What is good

- Allowlist for vars, justified by `{remove: 1}`. I confirmed that key really removes the element and that revert does not restore it. This is the only one of the two designs that meets 'never execute code from configuration'.
- Chains in `to`/`from` are resolved with resolvePropertyValues inside the operation file, matching the RESOLVING_FIELDS conformance test, and are checked after resolution, so values from `json:` and `$operationdata` are covered.
- The vars checker is DOM-free and shared with the linter (E341, E342), and E321 is a separate code that Eligian's filter does not swallow.
- `choreographies` has a checkable shape (class with a `build` method), its own name getter, a resolver rejection with a useful message, and never takes `override`: exactly the renderers model.
- The scrub registry is kept free of any gsap import, and the plan states that src/engine-services.ts is reachable from the linter.
- The configuration examples use the right `container` key, and `loadGsap` is a working preload, unlike plan A's bare import.
- The positional order of every name is written down as public API, and data interfaces are flat with no gsap types.
- The leak guards cover each specifier, including MotionPathPlugin, and dist is scanned for static imports.

### Preferred

"hybrid". Take plan B's I1 and I2 surface (the `tween` operation, the allowlist, the `choreographies` kind, codes E321, E341 and E342), because it is the only one that satisfies the security, lint and chain-resolution rules and it needs two operations where plan A needs six. Take plan A's restraint for the rest: one or two new names per release, version bump, CHANGELOG and hand-off in every phase, no public scrub registry types, and Flip and ScrollTrigger not frozen as built-in names before a browser has proven them. Both plans agree on the packaging question and both are right: built-in names in the core with GSAP loaded on demand. If only one plan could be built as written, B is better: its defects are local, while A's vars check is wrong in kind.

### Per idea

**I1: build as engine code.** Use B's `tween` operation with the allowlist, nested chain resolution, the ease check, and automatic revert. Plan A's controller-only pattern needs four start and two end operations and repeats the action length by hand. Its denylist lets `{"remove": 1}` and `{"click": 1}` through (measured). Add `GsapController` only when something must be driven by `setParameter`, and then with the same vars checker.

**I2: build as engine code, with its own importer kind.** Use B's `choreographies` with a class that has `build`. Reusing `functions` (plan A) gives a wrong resolver hint, no check that the function is a timeline factory, and a lint code (E320) that Eligian filters out. The cost is one new Eligian host kind, following the existing `renderer` kind.

**I4: ship as a documented recipe first, or drop it if the browser gate fails.** Nothing important here can be proven in jsdom: pinning, snapping after a programmatic scroll, touch, refresh. A built-in provider name is permanent. But a recipe must be obtainable: `src/examples` is not in the npm `files` list, so publish it or put the full source in the README. Correct plan A's `containerProvider` key to `container`, and name the `customProviders` lint option. Run plan B's gate (4.1) before writing any source.

**I5: build the engine hook, then the controller; drop the operation pair for now.** No existing event precedes a cross-timeline switch, so the hook must be engine code. B's matched bracket is the better public API, because a bare `switchStart` leaves every consumer to work out completion and failure. `FlipController` can follow as a built-in. `captureFlipState`/`playFlip` have broken metadata as specified, work only between synchronous operations, and add two permanent names for a case host code can cover.

### Things to cut

- Plan A: the denylist in src/util/gsap-vars.ts, replaced by an allowlist
- Plan A: E320 for GsapController timelines, replaced by a new code
- Plan A: the README advice to preload with a bare `import 'gsap'`
- Plan A: `functions` as the I2 registry
- Plan B: captureFlipState and playFlip in the first release
- Plan B: exporting IScrubBinding, IScrubHandle, IExternalWriter and IScrubRegistry as public types; keep them internal behind the services
- Plan B: `drawSVG` and `morphSVG` in the allowlist until the loader or a registration check covers them
- Plan B: the separate hand-off and release phase 5; fold it into each releasing phase
- Plan B: GsapController from the first release unless a concrete case needs setParameter-driven tweens

### Things missing

- Both: what happens when gsap is missing or unreachable in an init action. engine.init() rejects, so the presentation does not start
- Both: a lint rule for a tween (or the attach pattern) outside a timeline action's start operations
- Both: .github/dependabot.yml entry for gsap, and a statement on ^3.15.1 against the exact peer pins the repository uses (the dependabot comment says peers are pinned to match the supported range exactly)
- Both: the Eligian review rule that warns when gsap is not installed must cover every new name that loads it, not just one controller
- Both: a rule for `attr` URL values and CSS `url(...)` in vars, stated in the README security section next to the createElement and setElementAttributes rules
- Plan A: how a host obtains the recipes, since src/examples is in neither the npm package nor the TypeDoc site
- Plan A: how chains or Eligian action parameters reach a tween
- Plan B: `@output` and `@type` tags for flipState
- Plan B: version bump, README verdict and hand-off per phase
- Plan B: CLAUDE.md text for the rule that engine-services.ts must not reach the gsap loader, plus a spec that fails when it does (the mocked node-environment spec only catches static imports, not a reachable dynamic one)
- A decision, before release, on one from/to order across animateParameter, tween and GsapController

### Recommendations

- Start with increment 1.1 (peer, externals, throwing mocks, published spec). Both plans agree on it and it is correct as written; add the dependabot entry.
- Write the vars checker as an allowlist shared with lint. Refuse any key whose value on the element is a function, and test `remove`, `click`, `replaceWith`, `append`, `innerHTML`, `outerHTML` and `cssText` against the real gsap, not only against the checker.
- Split allowlist failures: unsafe names throw; a CSS property the current browser does not know warns and is skipped, so one browser does not lose the whole operation list.
- Use new lint codes only. Do not extend E320, E330, W111 or W331, because Eligian filters exactly those four.
- Order parameters `from`, `to` to match animateParameter, and freeze the order in configuration-keys and the hand-off before the first release.
- Make `loadGsap` report a missing peer through the engine `error` path without rejecting init, or document clearly that it is fatal, and add an integration test for either choice.
- Ship I1 alone as 4.7.0 with README, CHANGELOG, CLAUDE.md and hand-off, then I2, then the jump bracket with FlipController. Decide I4 only after the browser gate.
- Generate the metadata and run the linter on every README example as a fixture. That would have caught plan A's containerProvider key (through the types) and plan B's W110 on flipState.
- Keep both plans' licence text, and state in the hand-off that Eligian's bundler inlines gsap when it is installed.

## Value and scope

### Lens

VALUE AND SCOPE. I read the transport, action, resolver, lint and settings code. I also ran a new probe against gsap 3.15.1 under jsdom: C:\Users\scab\AppData\Local\Temp\claude\s\015306633786\scratchpad\critic\v.mjs. No repository file was changed.

### Plan a

#### Score

5.5

#### Fatal flaws

- The vars check in 1.3 is a denylist, and it is unsafe. GSAP calls a target property that is a function with the tweened value, so any DOM method name is an executable key. I ran keys that 1.3 does not refuse. `{remove: 1}` deletes the element from the document, and revert() does not bring it back. `{click: 1}` fired 4 click events while the tween was built, scrubbed and reverted. `{setHTMLUnsafe: '<img src=x onerror=alert(1)>'}` injected that markup (jsdom lacks the method, so I polyfilled it; browsers ship it). `{replaceChildren: 'gone'}` wiped the children, and revert() then wrote the text 'undefined'. Listing innerHTML, outerHTML, text and scrambleText does not close this class, and it breaks the project rule 'never execute code from configuration'. Only an allowlist works. The fix is cheap (take B's 1.6), but as written A must not ship.
- The I1 front end the owner read about, a shorthand `tween` operation, is dropped and moved to open_decisions. What remains is six operations for one fade-in (selectElement, getControllerInstance, addControllerToElement, animateParameter; then selectElement, removeControllerFromElement), plus a hand-copied action length in `to`. A wrong length is silent, as A's own risk list admits. Attaching in an init action is silently inexact. Forgetting the end operation fails only on the second run. All three are authoring traps that B's `tween` removes. This is the main value of I1, not polish.

#### Major issues

- The rule 'a second GsapController on one element throws' breaks rapid seeking. When a later seek supersedes a slow end, `_reconcileActions` no longer waits for it: the ending action already has active=false, so it is not in `ends`, and `_cancelPendingStarts` clears the ordering gate (src/eligius-engine.ts:1462, 2681-2714, 2788-2810). Case: seek into action 1 while GSAP is still loading, seek to adjacent action 2 on the same element, seek again inside action 2. Action 2 starts while action 1's controller is still on the element. The attach throws, action 2's remaining start operations are aborted, and the action stays active without its tween. Scrubbing during page load triggers it, and so does any end list that runs an asynchronous outro before the removal. No planned spec covers it.
- The one-controller-per-element ban is stricter than GSAP needs. I tweened opacity and x on one element with two contexts and reverted either first: the other kept its value and both ended clean. Only shared properties conflict, with transform counting as one. A fade in one action and a move in an overlapping action is ordinary authoring, and A forbids it.
- The I5 recipe misses navigations to the current route. It captures a same-timeline jump at `routeChange`, but `_updateRoute` returns early when the route object is unchanged (src/eligius-engine.ts:2562-2566). Clicking the current chapter in the menu to return to its start therefore snaps. The increment 2.2 tests do not catch this.
- Phase 3 gates too late. 3.1 to 3.3 build the whole ScrollTrigger recipe against a fake written from jsdom measurements, and only 3.4 finds out whether snap, scrub and pin work in a browser. B's gate-first order costs half a day and can cancel the rest.
- The I4 configuration example is wrong. Type-level settings use the key `container` (ITimelineProviderSettings in src/configuration/types.ts). `containerProvider` is only the per-timeline override. The example would leave the type without its container.
- Phase 3 (about 3 days) gives the only consumer nothing it can use. Per the dossier, Eligian hard-codes position source names, so a host provider needs new Eligian timeline syntax first. A mentions this only as a hand-off footnote.
- GSAP accepts an unknown `ease` or a non-numeric `duration` silently, and A leaves it that way and adds no lint for vars. This misses the constraint that invalid configuration fails fast. `gsap.parseEase` makes the ease check one line.

#### Minor issues

- Tiers. 2.1 is marked hard, but it emits one event at a line the plan already names plus one destroyed check: standard. 1.5 is marked standard, but it is the exactness proof across every transport command, with fixes included: hard.
- 1.8 is marked mechanical but bundles licence wording, a semantics section, a browser page with an import map and the Eligian hand-off. 3.4 is also mechanical, yet it lets the implementer remove `smooth` or `snap`. That is the owner's decision.
- Recipes in src/examples are not in the npm package (`files` is dist and jsonschema). They import `@/index.ts`, so they do not run as copied. They also count in coverage, because src/vitest.config.ts does not exclude the folder.
- Plain seeks can never flip, although the owner wrote 'a seek or route change'. A gives no option for it.
- `captureFlip` and `playFlip` get their own increment and spec, although they are a few lines around two Flip calls.

#### What is good

- It finds the smallest correct engine change for I5: one event before a switch tears down the old DOM. It uses the first delivered `overlay` frame as the 'after' signal, which works because frames are already held until navigate() settles (src/eligius-engine.ts:1161-1168).
- I2 reuses the existing `functions` map, whose names the resolver already refuses as operations (src/configuration/configuration-resolver.ts:648-673) and which already has a `customFunctions` lint option. That needs no new registration kind and no new Eligian extension kind.
- No changes to the parameter registry, the services interface or timeline actions.
- The Eligian hand-off ships with phase 1, so the only consumer can use I1 at once.
- 16 increments with 4 hard, against B's 36 with 15 hard.

### Plan b

#### Score

4.5

#### Fatal flaws

- The scope is far larger than the four ideas need. It adds 36 increments, 15 of them tiered hard. It also adds 6 operation names, 2 controllers, 1 provider, 1 registration kind and 3 lint codes. On top come 3 members on IEngineServices, 1 required method on ITimelineAction, 2 engine events and an internal scheduler with groups, handles and writers. About five of the hard increments (1.5, 2.3, 3.3 and parts of 1.4 and 3.4) exist only to arbitrate animations that write the same property of one element at once. No Eligius use case in either plan needs that. It must not be built as written.
- I1 is called 'usable after phase 1', but the Eligian hand-off is increment 5.1, after Flip and ScrollTrigger. Eligian is the only consumer. In practice the first usable value waits behind 33 increments, including the least proven one (I4).

#### Major issues

- The rebuild machinery of 1.5 reverts and rebuilds every animation that shares an element, even when the properties do not overlap. My probe shows GSAP already keeps independent properties apart: opacity and x in separate contexts survived each other's revert in both orders. Rebuilding is also the expensive path (about 6 ms per 100 elements in jsdom), and it runs when an action boundary is crossed, inside the 16 ms budget. Refusing or warning on a shared property gives the same safety for a fraction of the code.
- The claim 'cleanups always run before the next actions start' is false for superseded seeks. A later seek does not wait for an action that is already ending, and `_cancelPendingStarts` drops the ordering gate (src/eligius-engine.ts:2681-2714, 2788-2810). The overlap registry happens to repair this later, but the plan does not know it depends on that. The path-independence spec would hit it only with asynchronous end operations, which it does not mention.
- There are two mechanisms for one job. `tween` and `runChoreography` use the scrub registry. `GsapController` uses the parameter registry and then needs `add()` handles (2.3, hard) to coexist with the first. No concrete case is given for GsapController beyond 'a slider or several actions'.
- The I5 machinery repeats what the frame clock already does. Frames are held until a seek or navigation settles, so the first `overlay` frame is the end signal. The depth counter, serial, `completed` flag, `onJump`, `getCurrentJump` and `addWriter` are three increments (3.1 to 3.3, two of them hard) in or around the riskiest file, for a visual effect that jsdom cannot verify.
- The `choreographies` kind costs type changes, both importers, a shape check, the resolver, a lint option, a stub, E321 and an Eligian grammar and bundler change. What it adds over `functions` is telling a wrong name apart before it runs.
- I4 as a built-in brings an engine hook, provider registration, required settings, a schema change and 8 increments. In return it gives smoothing and snapping on top of ScrollPositionSource. The sole consumer cannot select the source until Eligian gets timeline syntax.
- `ITimelineAction.addRunCleanup` as a required member and three new required members on IEngineServices break every hand-written double. A small internal scrubber on the existing `services.onFrame` needs none of the services members.

#### Minor issues

- Tiers. 4.2 (a duck-typed setter called at two places) is standard, not hard. 3.7 and 4.7 are spec-only work against fakes: standard. 4.6 is barrel, list and schema edits: mechanical. 1.11, 3.8, 4.8 and 5.1 are marked mechanical but contain user-facing semantics and the hand-off design.
- `motionPath`, `drawSVG` and `morphSVG` are allowlisted, but the loader knows only MotionPathPlugin and loads it only when `loadGsap` lists it. Per the spike, an unregistered plugin key only warns and does nothing. Allowlisted input that silently does nothing defeats the allowlist.
- `revertTweens` exists only for an `animateWithClass` outro after a tween, a combination the plan itself advises against.
- MotionPathPlugin loading, `snapDuration`, `snapDelay`, `pinSpacing`, `fade`, `nested` and `scale` are options nobody asked for. Every one becomes positional public API for Eligian or a config key.
- The path-independence property and 'stable over 20 runs' are good tests, but they mainly test the overlap registry that should not exist.

#### What is good

- The `tween` operation is the right product: one operation, timeline seconds, automatic revert, and no way to forget the cleanup or mistype the action length.
- The run cleanup (1.3) fixes the real defect in the owner's sketch. The parameter registry's release write lands after the end operations and undoes a revert.
- The allowlist for vars is the correct security design. My probe confirms its `{remove: 1}` finding and that `cssText`, `className` and `textContent` also reach the element.
- The unknown-ease error, the var lint (E341) sharing one checker with run time, and the published guard against static gsap imports.
- The browser gate before any ScrollTrigger code, with explicit rules for dropping snap or pin.
- Its type-level settings example uses the correct `container` key.

### Preferred

Hybrid. Take A's scope, packaging and recipes for I2, I4 and I5. Replace A's I1 front end with a reduced form of B's `tween`.

**What to take**
- From A: 1.1, 1.2, the `functions` lookup for host timelines, the single engine event for I5, recipes for I4 and I5, and the hand-off in phase 1.
- From B: 1.3 (run cleanup), 1.6 (vars allowlist), 1.7 (`tween`), 1.10 (var lint) and 4.1 (browser gate).
- From neither: B's overlap registry, handles and writers, or A's controller-per-element pattern.

**Why not A alone.** Its denylist is unsafe, and its six-operation pattern keeps three silent authoring traps.

**Why not B alone.** Over half of its cost arbitrates conflicts that a one-line rule can refuse, and its only consumer waits until phase 5.

**Risk.** The hybrid touches the engine core in two places: the end of `TimelineAction._execute`, and one event emitted at two call sites. I expect about 10 increments for I1 plus I2 (two or three hard), 3 for I5 and 1 for the I4 gate. That is my own count from the two plans' increments, not a measurement.

**On the estimates.** Day counts here do not predict elapsed time. Spec 008 was planned on 2026-12-19 at 13.5 days, with phase 3 later re-planned from 3 to 7 days, and its merge commit is dated 2026-12-20. Spec 009 was planned on 2026-12-20 at 11 days, and its merge commit is dated 2026-12-21. The costs that do matter are the number of hard increments, review load, and the owner's manual time in three browsers. B asks for owner browser sessions after phases 1, 3 and 4, at the 4.1 gate and again in 5.3. Neither plan puts a number on that time.

### Per idea

**I1, position-bound tweens: build as engine code.**
- It clearly beats what exists. `animate` and `animateWithClass` run on the wall clock and ignore pause and seek. `animateParameter` writes only to registered targets, so today a DOM element needs host code to follow the position.
- Build one operation, `tween`, with automatic revert at the end of the action run.
- Do not ship GsapController in the first version. Its one extra use, one animation driven by several actions or a slider, has no user yet. The owner's sketch named both a controller and a shorthand, so put this choice to the owner explicitly.

**I2, host timelines and effects: build, but only as a thin addition to I1.**
- Add a `timeline` name and `options` to `tween`, looked up in the existing `functions` map, with E320 extended to `customFunctions`. That is about two increments.
- Drop the `choreographies` registration kind, its resolver and importer changes, E321 and the Eligian extension kind.
- The remaining weakness, a wrong function failing only at run time, is acceptable when the error says the function did not return a GSAP animation.

**I4, ScrollTrigger position source: browser gate first, then at most a documented recipe. Drop it if the gate fails.**
- ScrollPositionSource with CSS `position: sticky` already covers pinning with exact seeks. What is new is smoothing and snapping, the two parts that fight `seek()` and `navigate()`: in jsdom a snap moved a programmatic scroll from 350 to 300.
- It needs no engine change as a host class. The host can pass route positions through a closure.
- The only consumer cannot name a host provider yet, so nothing is lost by waiting.

**I5, Flip-animated jumps: ship as a documented recipe, plus one engine event.**
- The event is justified. Nothing fires before a cross-timeline jump tears the DOM down (src/eligius-engine.ts:1617-1635), so host code cannot do this today.
- Everything else (capture, `Flip.from` in the first `overlay` frame, cleanup) is host code of modest size.
- Promote it to a built-in FlipController only after the browser checklist passes and a real presentation uses it.
- The operation pair belongs in the same recipe file, not in the core.

### Things to cut

- B 1.5, 2.3 and 3.3: overlap groups, unwind and rebuild, manually driven handles, external writers
- B 1.8 `revertTweens`; keep only a preload path for GSAP, without a plugin list
- B 2.1 and 2.5: the `choreographies` registration kind and E321
- GsapController in the first version of either plan
- B 3.1 and 3.2: the jump bracket with depth, serial and `completed`, plus `onJump` and `getCurrentJump`
- B 3.5 and 3.6: built-in FlipController, `captureFlipState` and `playFlip`
- B 4.2 to 4.8: the built-in ScrollTriggerPositionSource with its engine hook and registration
- A 3.1 to 3.4 until a browser gate has passed
- MotionPathPlugin, drawSVG and morphSVG support; a host can register a plugin inside its own timeline function
- `getScrubRegistry` on IEngineServices; a module-private scrubber on `services.onFrame` is enough
- A's denylist in 1.3, replaced by the allowlist

### Things missing

- I1 alone: a rule for two tweens on one element. Compare the property names, with every transform alias counted as one. Allow disjoint sets; refuse or warn on a shared one. Neither plan does this.
- I1 alone: a spec for a superseded seek while the previous action on the same element is still ending or still loading GSAP. When the older layer's action is no longer active, the new tween should revert that layer at once and then build.
- I1 alone: preloading that an Eligian author can reach from configuration. A offers only a host `import 'gsap'`; B offers `loadGsap`. Without it, the first deep link shows the untweened element until GSAP arrives.
- I1 alone in B: the Eligian hand-off in the first phase
- I1 alone in A: an error for an unknown ease or an invalid duration, and lint for refused vars
- I5: a `jumpStart`-style event that also covers a same-timeline navigation to the current route, where no `routeChange` fires, and that carries the cause so a host can choose to flip plain seeks
- A side-by-side comparison for I4 with ScrollPositionSource plus CSS `position: sticky` and scroll snapping, so the owner can judge what ScrollTrigger adds
- An estimate of the owner's manual browser time. Both plans depend on three-browser checklists and budget none.
- A stop rule per phase. Only B's 4.1 has one.

### Recommendations

- Phase 1 (I1 and I2, one release). Peer wiring and guards; types and loader; run cleanup on TimelineAction (hard); vars allowlist shared by run time and lint; `tween` with `to`, `from`, `timeline` and `options`; property-conflict rule; engine integration including superseded seeks (hard); lint; documentation; Eligian hand-off.
- Use an allowlist for tween vars, and make `{remove: 1}`, `{click: 1}`, `{setHTMLUnsafe: ...}` and `{replaceChildren: ...}` named test cases. Refuse every key whose value on the element is a function.
- Keep the scrubber internal. Build the layer and render time 0 at once, subscribe through `services.onFrame` in phase `update`, call `services.requestFrame()` when binding late, and release through the run cleanup. No new IEngineServices member is needed.
- Phase 2 (I5). Add one engine event with a cause (`seek`, `navigate`, `switch`), emitted immediately before `seekStart` and before the old source is deactivated in `_switchTimeline`. Tier it standard. Then ship the Flip recipe using the first `overlay` frame as the end signal.
- Phase 3 (I4). Run B's standalone browser gate only. Decide afterwards between a recipe and nothing. Do not write the fake ScrollTrigger before the gate.
- If recipes ship, write their imports as `eligius` so they run as copied, and exclude the folder from coverage or test it deliberately.
- Ask the owner three questions before phase 1: is `tween` without a GsapController acceptable, is `functions` acceptable for host timelines, and is a recipe acceptable for I4 and I5.
- Retier. Hard: run cleanup and engine integration. Standard: engine event, vars allowlist, `tween`, hand-off document. Mechanical: peer wiring, CHANGELOG and README regeneration only.
- Report progress in increments and owner browser sessions, not days.
