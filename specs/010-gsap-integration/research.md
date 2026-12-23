# 010 research dossier

Written by three Sonnet code readers and one Sonnet GSAP spike on 2026-12-23 (gsap-integration workflow, design mode). Citations are file:line at commit 69fbf6be.

## Position-bound tweens: run-time plug-in points

### Area

Run-time plug-in points for position-bound tweens (I1) and host-registered timelines (I2): parameter registry, frame clock, action lifecycle, controllers, services, selector scoping

### Summary

The path that already makes a value an exact function of position is this. A timeline action's start operation calls `ParameterRegistry.bind` with (target name, parameter, from, to, easing, action, runId). The registry subscribes to the frame clock's `update` phase. In each frame it computes `getActionProgress`, applies the easing, interpolates and calls `target.setParameter`. Targets are registered by name, per engine, by controllers (`BaseController.addParameterTarget`) or host code. Bindings are released lazily, in the first frame after the run ends, and that release normally writes one last value. Frames are held while a seek or a switch is in flight, run in the order update, render, overlay, and are cancelled before anything else on destroy.

For I1 a controller in the mould of LottieController fits this contract directly. A shorthand tween operation does not fit as it stands. A binding needs a registered name, nothing auto-unregisters a target an operation registered, start and end operations share no per-run storage, and the release write lands after the end operations, so it re-applies a tween that a `revert()` in those end operations just removed. For I2 the model is CanvasController: `services.getImport(name)` via `lookupNamedEntry`, then `checkShape`, then construction, plus `getRendererNames` for the resolver and lint E320.

gsap is not installed in node_modules, so nothing about GSAP behaviour was verified here. I modified no files and ran no tests; everything below comes from reading source.

### Findings

#### When end operations run: all triggers

**Detail:** (a) Playback crossing: src/eligius-engine.ts:2502-2525 `_onTimeHandler` calls `_dispatchActionsBetween` (2592-2658), which collects ends and calls `_runEndsThenSteps(ends, steps)` (2681-2714). `time` is emitted synchronously afterwards (2523). (b) Forward jump larger than maxCatchUp (2605-2608), the first position after activation (2506-2514), and a seek or same-timeline navigate (`_seekSourceAndReconcile` 1446-1477) all go through `_reconcileActions` (2788-2810). It ends the active actions that do not cover the position; coverage is half-open [start,end) (381-383). (c) Natural end (RAF): raf-position-source.ts `_onTick` calls setPosition(duration), so actions ending at or before the duration are ended by normal dispatch, then emitBoundary('end'), then deactivate (video-position-source.ts:766-773 does the same). Actions with end > duration or end < 0 stay active. (d) Loop wrap: setPosition(duration), boundary end, setPosition(0), boundary start. The setPosition(0) is a backward dispatch (2632-2654). It ends active actions whose start is in (0,duration] and restarts those covering 0. An open-ended action starting at 0 is neither ended nor restarted: same runId. (e) stop(): 1098-1118. Deactivate, emit stop, route update, request the 'stop' frame, then a scheduled `_endActiveActionsReporting`, which awaits each action's end one after another, highest start first (2422-2429). (f) switchTimeline: 1624-1634. Frames held, previous source deactivated, ends awaited sequentially (or until the position token changes), then the new timeline is activated, seeked and reconciled (1691). (g) destroy: 2070-2161. The frame clock is destroyed first (2074), then active timeline actions and init actions are ended (2092-2098), then controllers are detached (2102-2109). (h) `request-timeline-cleanup` (2412-2415) ends all active actions. (i) pause() can end actions, because it dispatches up to the exact paused position (1081-1082).

**Implication:** A tween's cleanup must not rely on one path. An end operation covers (a) to (h). Actions still active after a natural end keep their tween until a seek, stop, switch or destroy. Destroy delivers no further frames, so anything only cleaned up by a release frame leaks there; it must be cleaned by end operations, controller detach, or a services-dispose hook (no such public hook exists).

#### What is awaited between end operations and the next start operations

**Detail:** `_runActionMethod` always returns a promise (`Promise.resolve(run).then`, eligius-engine.ts:2444-2452). So whenever a batch has at least one end and at least one start, the starts run in a `.then` after `Promise.all` of the ends (2700-2705), even if every end operation is synchronous: a microtask gap, so no animation frame in between. With asynchronous end operations the gap is real time. Later batches also queue behind `_startGate` (2689-2713). During a seek, frames are held until the starts have begun (1161-1168, 1178-1192, 988-990). During normal playback and loop wraps they are NOT held, so frames can render between the ends and the starts. Within one TimelineAction, start and end operations never interleave: the second call is queued while `_running` (timeline-action.ts:135-179). Start operations are never awaited by the engine; `seekComplete` fires once starts have begun, not once they have settled (1179, 2761).

**Implication:** A tween operation that returns a promise (for example the first dynamic import of gsap) delays that action's end operations, and therefore a revert, until it settles, and can bind after seekComplete and after the seek frame. Cache the loaded module synchronously and return synchronously once loaded: the lottie loader pattern (lottie-controller.ts:32-51, `await loadLottie()` at 288) always yields at least one microtask.

#### Release write happens after the end operations (defeats revert)

**Detail:** Bindings are not released when the action ends; they are released in the next delivered frame (parameter-registry.ts:345-350, 494-501). On release the registry writes the value for the frame position once (374-387) if: the frame timeline equals binding.uri, the target is still registered, no active binding claimed the same (target,parameter) slot, and (moved || !held). End operations run synchronously inside the dispatch or seek, always before that frame. So on natural crossing, forward or backward seek, stop ('stop' frame at position 0 writes `from`) and loop wrap, a still-registered target receives `to` or `from` AFTER the end operations. No write happens when the target was unregistered first (379), after a timeline switch (378), or on destroy (eligius-engine.ts:2074). `ParameterRegistry.set` or `find` cannot cancel a binding; only the remover returned by `bind` can (300), and `animateParameter` discards it (animate-parameter.ts:118-128).

**Implication:** If an end operation calls tween.revert() while the target stays registered (a GsapController attached in an init action, or a shorthand tween with a persistent target), the release write calls progress() again and re-applies the inline styles. Either the end operation must also unregister the target or remove the binding, or the target's setParameter must be a no-op after revert, or revert must not be used and the release write (the final or initial state) is the intended resting state. This is the central design constraint for H2.

#### Write order within a frame across different targets

**Detail:** The frame loop walks bindings from last registered to first and writes inline (parameter-registry.ts:339-367). Released bindings write after all active ones (369-387). The last-binding-wins rule is per (target,parameter) slot only (slot key at 273). Consequences for two different targets (two tweens) that touch the same CSS property of one element: (1) among active bindings, the EARLIEST registered writes last and wins on screen; (2) a released binding of tween A writes after active tween B and overwrites it. On a seek or paused frame it stays wrong until the position next moves. `progress` and `time` on one target are also two separate slots.

**Implication:** 'Two actions tween the same property of one element' is not handled by the registry. It needs either one shared target or slot per tween identity, a documented restriction (a lint rule is hard), or a tween-specific evaluator that orders writes by action start and performs releases before active writes.

#### Can an operation bind to its action's run without a named target

**Detail:** Not through the registry: `IParameterBindingInput.target` is a name (types.ts:367-400), `_write` resolves `_targets.get(binding.target)` (399-408), and a missing name makes the binding wait with a warning. `register` throws on a duplicate name (169-173) and returns the only remover; only `dispose()` on engine destroy drops targets otherwise (308-321). Alternative that exists today: the operation has `this.action`, `this.runId` (timeline-action.ts:189-196, carried into nested when/forEach scopes by action.ts:168-170) and `this.services.onFrame` / `requestFrame` (engine-services.ts:318-335), so it can subscribe itself and release when `!action.active || action.runId !== runId || frame.timelineUri !== action.timelineUri`, mirroring isReleased. Start and end runs each build a new scope stack and receive no shared operation data (action.ts:90, 118-129; `action.end()` is called with no data).

**Implication:** A shorthand tween operation has two options: (a) register an anonymous unique-named target plus bind, and keep the unregister function and tween in a store keyed by engine, action and element, which the end operation (or the release frame) consults; or (b) its own small per-engine tween registry in the update phase that owns create, scrub and revert with runId. Nobody unregisters automatically in either case. `animateParameter` requires `this.action` to be a timeline action (animate-parameter.ts:110-115, 137-149), so inside an action started by startAction it throws; a tween operation would behave the same.

#### Late start operations and runId

**Detail:** animateParameter passes `this.runId ?? action.runId` (animate-parameter.ts:125-127). `TimelineAction._executingRunId` stamps the scope with the run captured at start() time (timeline-action.ts:99-101, 151-171, 194). `runId` increments synchronously with `active` (99-101). A binding from a superseded run is released at the next frame. It is protected from overwriting the current run only if the current run bound the SAME (target,parameter) slot (parameter-registry.ts:380). A skipped range in forward playback runs start then end back to back (eligius-engine.ts:2620-2623, 2768-2774); the next frame releases and writes `to`.

**Implication:** A late tween operation must check `action.runId === this.runId && action.active` after any await before creating or binding a tween, otherwise it creates a tween the end operations have already passed. A skipped action with revert-on-end still ends in the `to` state because of the release write.

#### Per-frame cost baseline per binding

**Detail:** Skipped plain frame with no movement: removed check, isReleased (runId, active getter, uri string compare), stamp compare (parameter-registry.ts:339-367). Writing frame adds `_write` (398-442): one Map.get, `parameterNames.includes` (linear, 513), getActionProgress (a few comparisons, action-progress.ts:29-52), one easing call, interpolateValue (numbers: no allocation; arrays: reused buffer, easing.ts:113-118), a try and one setParameter. Keys and slots are resolved at bind time, the `released` array is reused, and a steady frame allocates nothing (documented 118). `set()` by contrast allocates a key string (233). Writes happen only when `changed` (cause != 'frame' or positionDelta != 0) or the binding is fresh (329, 361-364). The registry subscribes only while it has bindings (264-271, 475-477). The frame object is reused and handlers are plain loops over copy-on-write arrays (frame-clock.ts:398-473).

**Implication:** Registry overhead per binding is negligible next to GSAP's own progress() render, which is the unmeasured part of H1. A tween target's setParameter should add only one call plus a finite-number check. A throwing setParameter removes the binding permanently with console.error (parameter-registry.ts:433-441).

#### Frame clock delivery rules relevant to scrubbing

**Detail:** Frames are asynchronous (scheduler callback), never inside a transport call. readPosition returns undefined (hold) while `_pendingSeeks > 0 || _seekDepth > 0 || _switching` (eligius-engine.ts:879-883, 988-990). Positions are continuous between ticks via getFramePosition, capped at the duration; after a natural end the frame reads `_endedAt` = duration (884-896). Causes and jump: frame-clock.ts:378-444. A handler that throws is removed (463-471). Binding while paused requests a frame or gets a subscribe frame (parameter-registry.ts:264-299); a target registering late while paused requests one (175-184). Start latency: up to one dispatch interval of a ramp is skipped (README.md:1012).

**Implication:** A position-bound tween is applied on the next display frame after a seek or pause, not synchronously at seekStart or seekComplete (matters for I5: at the seekComplete emit, new-position tween values have not been written yet, since the 'seek' frame is requested at 1188 and delivered after the hold is released).

#### Value arriving while a library is loading

**Detail:** LottieController registers its target synchronously before `await loadLottie()` (lottie-controller.ts:279-288). `_setParameter` validates a finite number (throwing otherwise), and when no animation item exists keeps a single `_pendingParameter` {name,value}, last one wins across both parameter names (360-373). It is applied after creation (312-316) and dropped by detach (331). `_attachGeneration` (181, 266, 289, 330) makes a superseded attach give up; a failed attach self-detaches to free the target name (269-276). If instead the target is not registered yet, the binding waits and warns once per name (parameter-registry.ts:400-408). A released binding never waits (369-385). Because the operation chain awaits attach's promise (add-controller-to-element.ts:154-167), an attach in an init action blocks engine.init() (eligius-engine.ts:1811-1812).

**Implication:** Copy this structure for GsapController: register first, keep a pending value, use a generation guard, self-detach on failure. With `progress` and `time` as two parameters, the single pending slot must be an explicit decision.

#### animate and animateWithClass under pause and seek

**Detail:** src/operation/animate.ts:43-83 calls `selectedElement.animate(...)` and resolves in jQuery's complete callback; it reads no `this`, no services, eventbus or position, so nothing can stop it. src/operation/animate-with-class.ts:116-212 adds a CSS class and waits for `animationend` or a `setTimeout` fallback (204); again no engine reference. Both therefore keep playing on the wall clock when the engine pauses or seeks. Because they return a promise, the TimelineAction is `running`, so its end operations wait for the animation to finish (timeline-action.ts:135-144), and a seek that leaves the action waits for them with frames held, unless superseded (eligius-engine.ts:1179, 1502-1510). An infinite CSS animation has no fallback timer (animate-with-class.ts:203).

**Implication:** A tween operation must be synchronous (create a paused tween, bind, return) and must not wait for any GSAP completion promise or callback, which a paused scrubbed tween may never fire.

#### addControllerToElement and removal lifecycle

**Detail:** Order: getErasableKeys, init, attach (synchronous throw: detach then rethrow), register the controller on the element before the promise settles, then erase configurationKeys only on success, before merging the resolved value (add-controller-to-element.ts:133-171). A rejected attach unregisters and detaches (161-164). Erasure counts only keys present in the configured data of this or earlier operations (68-91). removeControllerFromElement finds the FIRST controller with `name` on the element, splices it and calls detach(eventbus); a missing one only warns (remove-controller-from-element.ts:26-50). clearElement, removeElement, setElementContent, a layout replacement and destroy detach controllers within (operation/helper/detach-controllers-within.ts). `beginAttach` only protects a second attach of the SAME instance (base-controller.ts:190-195); getControllerInstance creates a new instance every time (services.createInstance, engine-services.ts:309-312). detach runs the removers (frame subscriptions, targets, listeners) with no try/catch (203-207).

**Implication:** A GsapController added in a timeline action's start operations must be removed in its end operations, or the next run throws 'A parameter target named ... is already registered'. Removing it there also unregisters before the release frame, so revert in detach() sticks: this is the one arrangement where revert works today. Two GsapControllers on one element cannot be removed selectively by name. configurationKeys order is public for Eligian.

#### Selector scoping and nested configured data

**Detail:** selectElement resolves the selector chain and uses `this.services.getEngineRoot().find(selector)` (descendants only, not the root itself) or the current selectedElement with useSelectedElementAsRoot; an empty result only warns (select-element.ts:46-76). Configured operation data with nested objects is deep-copied on every run and any `__proto__` key at any depth throws (action.ts:369-434); `constructor` and `prototype` keys are not refused. Property chains are not resolved generically: only calc, createElement, math, setOperationData and setStyle call resolvePropertyValues, which walks plain objects and arrays (operation/helper/resolve-property-values.ts). Properties stay in the operation data unless the operation removes them (removeProperties).

**Implication:** Tween vars: resolve selector strings (trigger-like or plugin keys) against the engine root yourself, or refuse them; call resolvePropertyValues if chains in vars are wanted (and add the field to lint resolving-fields); add an explicit constructor/prototype check; erase the vars key; an empty selectedElement needs an explicit rule.

#### Model for I2: host renderer lookup

**Detail:** CanvasController createRenderer: `lookupNamedEntry('CanvasController', name, n => services.getImport(n), 'renderer')`, then `checkShape('renderer', cls)`, then `new cls(eventbus)` (canvas-controller.ts, createRenderer near the end of the file). checkShape for 'function' rejects classes (importer/registration-shape.ts:30-45). getImport returns any kind of entry registered under the name, so the run-time shape check is what separates kinds. Both importers expose getRendererNames (eligius-resource-importer.ts:120, create-importer.ts:133); override never applies to renderers (eligius-resource-importer.ts:202); configuration-resolver.ts:454 and 666 use the name list to reject a renderer used as a systemName; lint E320 is in lint/rules.ts:585-603, only when `customRenderers` is given, mirrored in lint-importer.ts:67. The controller drives the renderer from the 'render' phase, after registry writes in 'update'; it registers frame listener and target only after setup resolved (canvas-controller.ts:520-535) and forwards target writes with a generation guard (722-732).

**Implication:** I2 can be a new importer map (for example timelines/effects) with its own checkShape kind, getter for names, resolver rejection, lint option and code. A host factory is a plain function receiving the scoped element or root, options and the gsap instance. Note that canvas uses host.ownerDocument.defaultView for window-dependent objects (405-406), the pattern to follow for iframes.

### Hypothesis verdicts

H1: not decidable from this area. gsap is not installed, so U1 and U2 are unverified. The Eligius side supports it: a binding writes on every frame whose position changed and on every labelled frame (parameter-registry.ts:329, 361-366), with no allocation and a few operations per binding. The cost of GSAP's progress() is unmeasured.

H2: partly FALSE as stated.
- Holds: the lifetime is per run. runId increments synchronously (timeline-action.ts:99-101), superseded and late runs are released (parameter-registry.ts:494-501), and bindings do not pile up (spec frame-parameters.spec.ts:283).
- Fails for revert: release is lazy and writes `to` or `from` after the end operations (parameter-registry.ts:374-387). A revert() in end operations is overwritten whenever the target stays registered. It works only if the end operations also unregister the target (removeControllerFromElement), after a switch, or on destroy.
- Fails for two actions on one property through different targets: there is no cross-target arbitration, writes go in reverse registration order, and release writes come after active writes (339-387).
- Late starts: safe only with a runId check after any await and a shared slot.
- A jump that leaves the action runs the end operations in the reconcile (eligius-engine.ts:2788-2810), then the 'seek' frame performs the release write.

H3: the lottie precedent supports the loader (lottie-controller.ts:7-10 type-only import, 32-51 dynamic import with a failed load not cached). I did not check the declaration build or the DOM-free entries.

H4: partly supported. Nested `__proto__` is already refused (action.ts:369-401). `constructor` and `prototype` are not refused, nested property chains are not resolved unless the operation calls resolvePropertyValues, and selector strings in vars are not scoped by anything.

H5: supported on the Eligius side. The renderer registry path is reusable (name, getImport, checkShape, name list for resolver and lint). The claim about gsap.registerEffect being page-global rests on F4; not re-verified.

H7 (incidental): seekComplete fires when starts have begun, not settled (eligius-engine.ts:1122-1134, 1179), and position-bound values are written only in the frame after seekComplete (1186-1189). So a Flip.from started at seekComplete would be followed by tween writes on the next frame.

H9 (incidental): the frame scheduler and registry are per engine and the factory window's rAF is used (README.md:799); nothing here addresses GSAP globals.

### Hazards

- The release write re-applies a tween after the end operations reverted it (parameter-registry.ts:374-387), also on stop (writes `from` at position 0) and on every natural action end.
- Across different targets the earliest-registered active binding writes last, and a released binding writes after all active ones (parameter-registry.ts:339-387).
- A plain 'frame' with positionDelta 0 writes nothing for active bindings but can still perform a release write, so a resting scroll or keyboard timeline can keep a stale released value.
- An action with end > duration or end < 0 is still active after a natural end; an open-ended action starting at 0 keeps its runId across a loop wrap, so anything created once per run is not recreated.
- destroy() cancels the frame clock before running end operations (eligius-engine.ts:2074), so cleanup that depends on a release frame never runs.
- Asynchronous start operations delay that action's end operations (timeline-action.ts:135-144) and can bind after the seek frame; re-check action.active and runId after every await.
- stop() and switchTimeline end actions one at a time with awaits (eligius-engine.ts:2422-2429). With a slow end operation during stop, not-yet-ended actions are still active, so their bindings evaluate at position 0 in the 'stop' frame.
- animateParameter in a timeline action binds after addControllerToElement only if it is in the same or a later step; a controller added again without removal throws on the duplicate target name.
- set() on an animated parameter holds it until the position moves, and also suppresses the release write while held (parameter-registry.ts:381).
- removeControllerFromElement removes only the first controller of that name on the element.
- During normal playback and loop wraps frames are not held between end and start operations; with async end operations a reverted, un-retweened state can be visible.
- README.md:962 says Lottie progress is over the current segment; keep any GsapController definition of `progress` versus `time` (repeat, stagger, delay) explicit.

### Open questions

- U1/U2 are still open: gsap is not in node_modules, so it needs a devDependency install and a jsdom spike.
- Does a paused, never-killed GSAP tween stay referenced by GSAP's global timeline (a leak when no revert or kill runs)? Also, when does a to() tween capture its start values? If on first render, a tween created late or after a seek may capture another tween's output. Both need the spike; I did not verify them.
- Does calling progress() on a tween after revert() re-apply styles or do nothing? This decides whether the release write after revert is harmful or merely ignored for that target.
- Should a tween's resting state after its action be the final values (release write, matching animateParameter) or the reverted pre-tween state (I1's sketch)? The two conflict with today's registry, and the owner or planner must choose. If revert is wanted, the registry likely needs a release-without-write option (an optional flag on IParameterBindingInput or the target), which is a public API addition.
- Should the registry order releases before active writes, or arbitrate by element and property for tween targets? Changing the order affects existing animateParameter behaviour.
- Is there a need for a services-level dispose hook so operation-created tweens without controllers are killed on engine destroy? None is public today; EngineServices.dispose only runs frame removers and disposes the registry (engine-services.ts:280-294), though an operation could detect nothing from that.

## Registration, tooling and packaging

### Area

Registration, tooling and packaging (I2 and the open packaging question)

### Summary

There are two importers. `EligiusResourceImporter` serves every built-in operation, controller, provider and eventbus export, plus six registration maps (operations, functions, controllers, templates, json, renderers) with per-kind shape checks, one global name space and an `override` flag that never applies to renderers. `createImporter` serves only what it is given, plus engines and providers. Renderers are the only kind with their own name getter (`getRendererNames`, optional on `IResourceImporter`). The resolver uses it to reject a renderer named as an operation or provider, the linter has a matching `customRenderers` option and rule E320, and `CanvasController` re-checks the shape at run time.

The linter, the fluent API, the JSON schema and Eligian all know "built-in" names through generated metadata, built from `src/operation/*.ts` and `src/controllers/*.ts` only. Anything registered by a host is opaque: the lint rules skip it, data-flow checking stops after it, the JSON schema's `oneOf` rejects a custom operation, and controller settings get no positional metadata. lottie-web is the optional-peer precedent: loader with cache reset on failure, attach generation, structural types in `controllers/types.ts`, tsdown `external`, `peerDependenciesMeta.optional`, and `check:types` consumers that do not install it.

Recommendation from this area: use built-in names in the core, with GSAP loaded on demand (option A). A separate entry or package costs more files and loses lint, schema and Eligian support unless a second metadata channel is built. Eligian's bundler also imports every non-host name from `eligius/runtime`, so it would break on a separate entry. The GSAP-specific gap to close: no existing spec would catch a runtime static `import 'gsap'` in the DOM-free graph or in the main entry.

### Findings

#### How renderers are registered (model for I2)

**Detail:** REGISTRATION_KINDS maps map name to kind (src/importer/eligius-resource-importer.ts:25-38). `_register` (from :161) requires each map to be a plain object, runs `checkShape(kind, value)` per entry, throws on a name present in two maps (names are unique across ALL kinds), throws for a renderer under a built-in name even with override (:200), and for other kinds throws unless override. Errors name `registrations.<map>.<name>`. Unknown map keys are silently ignored, because only the listed maps are iterated (:169), so a misspelled map name registers nothing. `_listNames` drops built-ins replaced by another kind. `import()` returns `{[name]: value}`, the registered entry winning, and throws with did-you-mean. createImporter does the same with RESOURCE_KINDS (src/importer/create-importer.ts:15-27), plus engines and providers, and has no override. checkShape (src/importer/registration-shape.ts:22-80): operation/function = function and not class; controller = class with init/attach/detach on the prototype; renderer = class with setup/render/dispose on the prototype; provider/engine = any function.

**Implication:** A new kind needs: TRegisteredResourceKind and IEligiusResourceRegistrations (src/types.ts:1158-1261; IImporterResources inherits it through Omit at :1237), REGISTRATION_KINDS, RESOURCE_KINDS, a checkShape case, a `getXNames()` on both importers, optionally on IResourceImporter (types.ts:1054-1083), and a `_createUnknownNameMessage` path that already covers registered keys.

#### Resolver and runtime use of renderer names

**Detail:** describeNonOperation (src/configuration/configuration-resolver.ts:648-673) consults getOperationNames first, then controller, provider, function and renderer getters, then rejects classes. assertProviderOverride (:452-466) does the same for a renderer named as a provider. getImporterNames returns [] when a getter is absent. At run time CanvasController looks the name up with `services.getImport` and re-checks with `checkShape('renderer', ...)` (src/controllers/canvas-controller.ts:1172-1190), so a wrong kind fails with a clear message.

**Implication:** If I2 registers plain factory functions, the resolver would accept the factory as an operation systemName unless the new getter is added to describeNonOperation and assertProviderOverride (a function is not a class, so the isClass fallback does not catch it). At run time `getImport` cannot tell a factory function from a custom function or an operation. A class with a prototype method (e.g. `build`), or a branded object from a `defineX()` helper, gives a checkable shape like renderers.

#### Proposed I2 registry next to renderers

**Detail:** Names to avoid: `timelines` (configuration already has `timelines`), `effects` (gsap.effects), `animations` (timeline type 'animation'). A distinct name such as `choreographies` or `gsapTimelines` (kind 'choreography') works. Shape: class with a prototype `build(context)` (and optional `dispose`), or a factory, see above. Uniqueness: the existing global name space. Override: none needed, mirror renderers (builtIn && kind => throw at eligius-resource-importer.ts:200). Lint: `ILintOptions.customChoreographies?: readonly string[]` (src/lint/types.ts:46 is the customRenderers slot), a StubX and Set in lint-importer.ts (:39-101 pattern), context set in lint-configuration.ts:121-124, and a rule with a new code (e.g. E321) that runs only when the option is given and skips chain strings. If the name is operation data of a built-in operation, the rule is as simple as lintNavigateToRoute. If it is a controller setting, copy the 'last literal getControllerInstance' tracking (rules.ts:339-342, lintCanvasRenderer :582-605). Add a conformance test like the renderer pair in src/test/unit/lint/conformance.spec.ts.

**Implication:** Pass the loaded gsap instance into the build context. A host's own import could resolve to a second gsap copy (package exports give ESM for `import` and UMD for `require`), and Eligius's gsap.context would not collect its tweens. The context type must be structural or generic, never gsap's own types.

#### Linter knowledge of non-built-in names

**Detail:** Built-in names are Object.keys of the generated metadata (src/lint/built-in-names.ts); providers are a hand list (:20-29) that conformance.spec requires to equal `getProviderNames()` including order. getOperationMetadata only reads built-in metadata (src/lint/operation-metadata.ts). For a custom operation: no E111/E120/W110/W150 and flow becomes unknown, which silences data-flow warnings for the rest of that list (rules.ts:138-141, :176, :244, :295). Controller settings are never checked from metadata at all; only the CanvasController renderer is. E141 (`__proto__` key) and E140/W151 apply to all operations.

**Implication:** Option A: a built-in `tween` operation gets E111/E120/W110 automatically from metadata, and W150 for chains in any field not listed in RESOLVING_FIELDS. Option B or C needs `customOperations`/`customControllers` options (names only) or a new lint feature that accepts metadata. Vars validation (unsafe keys, forbidden GSAP keys) needs a new rule in either case.

#### Property chains in nested objects and arrays

**Detail:** Chains are resolved only by operations that call a helper on a field. resolvePropertyValues (src/operation/helper/resolve-property-values.ts) resolves `$operationdata./$globaldata./$scope.` strings at any depth in plain objects and arrays, copy-on-write, cycle safe, never walking class instances, jQuery or DOM nodes. When the second argument is separate from operationData it is deep-copied first. A `$globaldata` value is deep-copied, an `$operationdata` value is returned by reference. `animate` resolves nothing, so chains in `animationProperties` reach jQuery as text. RESOLVING_FIELDS (src/lint/resolving-fields.ts) is checked against call names found in top-level `src/operation/*.ts` files only (conformance.spec.ts `resolvingCalls`). Controllers resolve nothing: chains in controller settings pass as text and lint as W150 on addControllerToElement. Separately, `template:`, `json:` and `config:` placeholders are resolved by the resolver anywhere, including nested vars.

**Implication:** A tween operation should call resolvePropertyValues(operationData, this, operationData.vars) directly in its own file and add `tween: ['vars', ...]` to RESOLVING_FIELDS; delegating the call to a helper file would break the conformance test. A GsapController with chains in vars gets W150 and literal text unless it is designed otherwise. removeProperties must erase the configured keys.

#### Unsafe keys and values in vars

**Detail:** Action rejects a `__proto__` key at any depth in configured operation data, arrays included (src/action/action.ts:369-401, called from :415-422); lint reports E141. `constructor` and `prototype` OBJECT KEYS are not rejected anywhere (only chain segments are). Configured data containing objects is deep-copied per execution (action.ts:415-433), so GSAP cannot mutate the configuration, but values obtained through `$operationdata` chains and controller copies (shallow) stay shared. Per Context7 (/websites/gsap), GSAP interprets strings itself: relative `+=`/`-=` and `random(...)` / `random([...])`.

**Implication:** I1 must do its own recursive refusal of __proto__/constructor/prototype keys (including values arriving through chains or json:, which bypass assertNoProtoKeys) and add a lint mirror. `random()` strings and relative values are a determinism hazard for position-bound tweens: values are re-rolled or re-based whenever the tween is rebuilt. Keys that create side effects (scrollTrigger, callbacks) need a deny list; that is GSAP-behaviour research outside this area.

#### How free-form objects are typed in metadata and schema

**Detail:** `animationProperties: Record<string, unknown>` yields metadata `ParameterType:object` (src/operation/metadata/animate.ts) and schema `$ref` to a definition with `additionalProperties: {}` (jsonschema/operations/animate.json). property-type.ts maps Record*/unknown/any to object, checked before the `[]` suffix, so `Record<...>[]` becomes plain 'object'. `object | unknown[]` unions become `ParameterType:object|ParameterType:array`. A named alias (e.g. TTweenVars) throws in metadata generation unless it has an `@type=` tag with a value in PARAMETER_TYPES. Literal unions become value lists (lint E120). The controller generator ignores @erased and reads only an interface's own properties (inherited ones are dropped, the LottieController case). The schema of addControllerToElement is free-form (`properties: {}`).

**Implication:** Declare vars as Record<string, unknown> with @type=ParameterType:object. Never reference gsap types (gsap.TweenVars) in an operation or controller data interface: metadata files `import type` those interfaces, so the gsap types would reach dist/metadata.d.mts, lint.d.mts and configuration-api.d.mts. Keep data interfaces flat (no extends).

#### Public types pull controllers and operations into DOM-free declarations

**Detail:** src/configuration/types.ts:1-30 does `import type * as controllers from '@controllers/index.ts'` and the same for operations (TControllerName, TOperationName). So public member types of a new controller or operation can appear in lint and configuration-api declarations. lottie avoids this with structural types in src/controllers/types.ts, exported from index and runtime, and src/test/unit/controllers/lottie-structural-types.spec.ts, which checks them both ways against lottie-web in `npm run typecheck`. tsdown.config.ts gives DOM-free entries a structural JQuery banner only.

**Implication:** Public members (e.g. controller.tween, factory context) must use structural gsap types added to controllers/types.ts, with a mirror spec against the gsap devDependency.

#### What catches a gsap leak today

**Detail:** Types: `npm run check:types` (CI, .github/workflows/ci-build.yml:71-72) builds throwaway consumers holding only eligius plus the listed packages, with skipLibCheck false, for metadata, configuration-api, lint, main, runtime and all entries under NodeNext, Bundler and Node10. A gsap type import anywhere reachable fails them (TS2307) with no script change. Runtime: src/test/unit/lint/node-environment.spec.ts, src/test/published/lint-entry.spec.ts, src/test/unit/configuration/api/node-environment.spec.ts and src/test/unit/configuration-api.spec.ts mock only jquery and lottie-web to throw. Nothing asserts that the main or runtime entry avoids a static import of an optional peer.

**Implication:** Add `vi.mock` throwing factories for 'gsap', 'gsap/ScrollTrigger' and 'gsap/Flip' (each specifier separately) to those four specs. Add a new published spec that imports 'eligius', 'eligius/runtime' and 'eligius/metadata' with gsap mocked to throw. Do not rely on gsap itself throwing in Node (U3 unverified) and do not add a global gsap mock to src/test/setup.ts (H8 wants the real package).

#### Build externals and peer declaration

**Detail:** tsdown.config.ts:31 has `external: ['lottie-web','jquery']`. Per tsdown 0.23 docs (Context7 /rolldown/tsdown), dependencies, peerDependencies and optionalDependencies are externalized by default, devDependencies that are imported are BUNDLED, and `external` is superseded by `deps.neverBundle` (not both). package.json:110-121 has peerDependencies plus peerDependenciesMeta optional.

**Implication:** gsap must be in peerDependencies (with optional: true) as well as devDependencies; as a devDependency only it would be copied into dist, violating W1 and the licence concern. Also add it to the externals, including /^gsap\//, and grep dist after build.

#### Bundlers and a missing optional peer (tested)

**Detail:** With esbuild 0.28.2 (Eligian's copy, run in the scratchpad), bundling a bare `import('missing')` fails with 'Could not resolve'. `import('missing').then(ok, fail)` (the lottie loader's form, src/controllers/lottie-controller.ts loadLottie), `.catch()` and try/catch all build and leave the import in the output. When the package IS installed esbuild bundles it into the consumer's output. Eligian's `check` warns `lottie-web-not-installed` (packages/cli/src/check/review.ts:393-440) because the build succeeds and fails only at run time.

**Implication:** Write the gsap loader in the lottie form (`.then(mod => mod.default.default ?? mod.default, error => {reset cache; throw with npm install hint})`). That keeps builds working for hosts without gsap even when the loader sits in engine-reachable code (I5). webpack and Vite behaviour with a missing gsap was not tested.

#### gsap 3.15.1 package shape

**Detail:** cdn.jsdelivr.net/npm/gsap@3.15.1/package.json: exports '.' -> import ./index.js, require ./dist/gsap.js, types ./types/index.d.ts; './*' -> import ./*.js, require ./dist/*.js, types ./types/*.d.ts; no `"type": "module"`; sideEffects false; `types` is listed AFTER `import`/`require`. The type file for ScrollTrigger is types/scroll-trigger.d.ts, so the './*' pattern does not map 'gsap/ScrollTrigger' to it (types/ScrollTrigger.d.ts is not in the file list I filtered). gsap is not installed in this repository's node_modules.

**Implication:** The spike must verify that NodeNext typecheck resolves types for 'gsap', 'gsap/ScrollTrigger' and 'gsap/Flip' (for the loader and the mirror-type spec), and that Node, Vitest and jsdom load the ESM files without `type: module`.

#### Option A: built-in names in the core, loaded on demand (recommended)

**Detail:** Always: package.json (peer, meta, devDep), tsdown.config.ts externals, src/util loader, src/controllers/types.ts structural types, the node-environment and published specs, check-dist-types consumers (add a new member to mainConsumer/runtimeConsumer), README ('Extending Eligius' table if I2), CHANGELOG under Breaking, CLAUDE.md. Controller: src/controllers/gsap-controller.ts with static configurationKeys in interface order, src/controllers/index.ts, `npm run ctrls-metadata`, controllers README (configuration-keys and conformance specs adapt automatically). Operation: src/operation/<name>.ts, src/operation/index.ts, `npm run metadata` and `generate-schema`, operations README (operations-readme.spec fails otherwise), resolving-fields.ts if it resolves chains, rules.ts for new rules. Source (I4): src/timelineproviders/position-sources/, the barrel, builtInProviderNames in the same order, REQUIRED_PROVIDER_SETTINGS (configuration-resolver.ts:371-375) for required keys, IPositionSourceConfig docs (src/configuration/types.ts; the index signature already allows extra keys in the schema). I2: the registration list above. No change to package exports or typesVersions.

**Implication:** Linter, schema, fluent API, Eligian registry and Eligian bundler see the new names with no new mechanism. Every export of the operation, controller and provider barrels becomes a reserved built-in name (describeBuiltIn), so never export helpers from them. Each new name is a Breaking registration.

#### Option B: separate entry eligius/gsap exporting a resource pack

**Detail:** Adds: src/gsap.ts; it must join the FIRST tsdown build (entry array with index and runtime) to share BaseController and module singletons; package.json exports and typesVersions; check-dist-types missing-entry list (:409-415 of that file) and a new scenario; published specs. Pack code cannot live in the built-in barrels, so the metadata generators (they read ./src/operation/*.ts and ./src/controllers/*.ts), schema generator (src/operation/index.ts), README spec, configuration-keys spec and fluent API name checks do not cover it without new generator inputs and a separate metadata namespace (putting it in `metadata`/`ctrlmetadata` would break the conformance test that lint built-ins equal the runtime importer's names). Lint needs custom* names or a new metadata option. EligiusResourceImporter has no `providers` registration, so a ScrollTrigger source needs that added or a createImporter host. Custom operations fail the JSON schema, whose operation definition is a oneOf of built-ins with additionalProperties false. Helpers such as resolvePropertyValues stay internal, which is fine inside the package.

**Implication:** Benefit is small: the dynamic import already keeps gsap out of bundles. A static gsap import would be possible in this entry only, but W1 forbids it.

#### Option C: separate npm package

**Detail:** Everything in B, plus a new repository or workspace, a peer dependency on eligius, its own build, publish and metadata, and only the public API of eligius available (internal helpers, registration-shape and lookupNamedEntry are not exported from src/index.ts as far as the entry shows). I2's lint rule, resolver getter checks and any new registration kind, and I5's engine hook, would still have to land in eligius.

**Implication:** Most cost; does not avoid core changes.

#### Eligian consumption (read only, F:\projects\eligius\eligian exists, eligius 4.6.1)

**Detail:** Controller and operation knowledge is generated from 'eligius/metadata' (packages/language/src/completion/generate-metadata.ts:17); parameter order is the metadata property order, i.e. interface declaration order, @dependency excluded (extractParameters and convertControllerMetadata there). `addController(name, ...)` maps positional args to those parameters and emits getControllerInstance + addControllerToElement (compiler/transformers/operation-transformer.ts, about :250-285). Host resources come from an `extensions` import with four kinds (operation, controller, function, renderer), parameters typed only string/number/boolean/object/array (compiler/operations/host-operations.ts). The CLI bundler generates `import {names} from 'eligius/runtime'` for every non-host operation, controller and provider and passes createImporter maps (packages/cli/src/bundler/runtime-bundler.ts, generateEntryPoint); renderers come from the host module. compiler/eligius-lint.ts passes customOperations/Controllers/Functions/Renderers and templates to lintConfiguration and filters E320/E330/W111/W331. Position sources are hard-coded by name in config-builder.ts (about :651-684) and timeline-transformer.ts (:223-240). The bundler has a hidden-dependency rule for NavigationController -> LabelController.

**Implication:** Hand-off: regenerate metadata; a new host kind needs grammar, host-operations, bundler map() and lint option (plus filtering the new code if Eligian checks it at source); a ScrollTrigger source needs timeline syntax; add a gsap-not-installed check like the lottie one. Any operation or controller that creates another controller by name needs a bundler rule.

#### Position source construction (affects I4 packaging)

**Detail:** EngineFactory builds a source as `new Class({...settings without systemName, duration: timeline.duration})` (src/engine-factory.ts:476-493). No routes, window, eventbus or loader is passed. `init()` is the async point. ScrollPositionSource's required key is enforced by REQUIRED_PROVIDER_SETTINGS.

**Implication:** Snap-to-routes needs a new wiring hook in EngineFactory or the engine, whatever the packaging; a source from a separate entry could not get it without a public hook.

### Hypothesis verdicts

H3 (optional peer behind a dynamic import, nothing reachable from DOM-free entries, no gsap types in declarations): FEASIBLE, supported by the lottie precedent, with conditions not automatically enforced. (a) gsap listed as optional peerDependency, or tsdown bundles the devDependency into dist. (b) Structural types for every public member, and no gsap types in operation or controller data interfaces, because metadata and configuration types import them (src/configuration/types.ts imports the barrels' types). `check:types` in CI would catch a type leak with no change. (c) No existing spec would catch a runtime static gsap import; mocks must be added to the four node-environment specs and a new published spec written. Not yet proven: that gsap's types resolve under NodeNext for the subpaths.

H4 (JSON vars cover the surface and can be made safe): PARTLY, not free. Nested chain resolution already exists (resolvePropertyValues, any depth, plain objects and arrays), so an operation can resolve them; controllers resolve none, and lint W150 reports unresolved chains automatically. `__proto__` keys are already refused (action.ts:369-401, E141), but `constructor` and `prototype` keys are NOT, and values arriving through chains skip that check, so I1 needs its own sanitiser and lint rule. Nothing scopes selector strings inside vars. GSAP evaluates strings such as `random(...)` and `+=`, which breaks position determinism on rebuild. Plugin keys, ease names and callback keys were not verified here.

H5 (a named registry on the importer in the mould of renderers; registerEffect is wrong because page-global): SUPPORTED with one correction. The mechanism exists end to end (both importers, shape check, uniqueness, name getter, resolver rejection, lint option, E320). The GSAP docs confirm effects are reached through `gsap.effects` and `extendTimeline` adds Timeline methods, so two engines or hosts share one namespace, and the linter cannot know them. The correction: "in the mould of renderers" should include a checkable shape (class with a prototype method or a brand). A bare factory function cannot be told apart from a custom function or operation at run time. Overwrite behaviour of a duplicate registerEffect name was not verified.

H8 (packaging side only): the tooling allows real gsap as a devDependency (no global mock in src/test/setup.ts should be added); not executed here.

H9 (packaging side only): a second gsap copy (ESM versus UMD through the `import`/`require` export conditions) is an extra isolation risk; pass Eligius's loaded instance to host builders. H1, H2, H6, H7: no evidence from this area beyond the position source constructor limitation noted for H6.

Assumptions W1-W4: none overturned. W4's "order of configurationKeys is public API" is precisely the interface declaration order: Eligian reads metadata order, and configuration-keys.spec.ts requires configurationKeys to equal it.

### Hazards

- gsap only in devDependencies would be bundled into dist by tsdown (licence and W1 violation). Subpaths 'gsap/ScrollTrigger' and 'gsap/Flip' must be external too.
- A bare `await import('gsap')` with no rejection handler makes esbuild consumers without gsap fail to build; use the `.then(ok, fail)` form of the lottie loader.
- A new registration kind of plain functions is accepted by the resolver as an operation unless its name getter is added to describeNonOperation and assertProviderOverride.
- A misspelled registration map key (e.g. `choreography:` for `choreographies:`) is silently ignored by both importers.
- Exporting a helper from src/operation/index.ts, src/controllers/index.ts or src/timelineproviders/index.ts turns it into a built-in resource name (`isSeekable` is listed as a provider today).
- builtInProviderNames must match the barrel's export order, not only its contents (conformance.spec uses toEqual).
- The RESOLVING_FIELDS conformance test only sees resolving calls written in the operation file itself.
- A gsap type in a data interface or public member leaks into metadata, lint and configuration-api declarations.
- Controller metadata drops inherited interface properties; a shared base interface for tween settings would silently remove Eligian parameters and break the configurationKeys equality.
- Metadata generation fails for a named vars type alias without an @type tag.
- `constructor`/`prototype` keys in vars are not rejected by any existing check.
- vi.mock for 'gsap' does not cover 'gsap/ScrollTrigger' or 'gsap/Flip'; each specifier needs its own mock.
- Without new mocks, a static gsap import in the lint or resolver graph would pass every current spec, since gsap will be installed as a devDependency.
- Inserting a new setting before existing ones in a controller or operation data interface silently changes Eligian positional calls.

### Open questions

- Do gsap 3.15.1 types resolve under NodeNext and Bundler for 'gsap', 'gsap/ScrollTrigger' and 'gsap/Flip', given that `types` follows `import` in its exports and the type file is named scroll-trigger.d.ts?
- U3: does importing gsap and the plugins in plain Node throw? Not tested here; the guard specs should not depend on it.
- How do webpack 5 and Vite 8 treat a dynamic import of an uninstalled optional gsap (only esbuild 0.28.2 was tested)?
- I2 shape: class with `build()`, branded object, or plain function? It decides whether run-time and resolver checks can reject wrong kinds.
- Should lint get a general way to accept metadata for host operations and controllers? Not needed for option A.
- Should EligiusResourceImporter gain a `providers` registration? Only needed if I4 is not built in.
- Eligian's standalone bundle would inline gsap into the presentation (esbuild bundles an installed package). The owner should note this in the licence reading (F1) and the hand-off document.

## Jumps and scroll-driven position

### Area

Jumps (I5) and scroll-driven position (I4)

### Summary

All paths below are under F:\projects\eligius\eligius. A same-timeline jump (seek, navigate, deep link, Back/Forward, menu click) is one transport task. `seekStart` is emitted (src\eligius-engine.ts:1461), the source seeks (:1464), `routeChange` follows (:1471), then `_reconcileActions` ends the non-covering actions and, once those ends settle, calls the covering starts (:1788-1810). `_finishSeek` then emits `seekComplete`, requests a `'seek'` frame and emits `time` (:1184-1189). Starts are fired with `void` (:2761) and are not awaited. A cross-timeline jump goes through `_switchTimeline` (:1578-1702) and emits no `seekStart` or `seekComplete`, and nothing at all before the old actions are ended. Loop wraps, stop, scroll or keyboard jumps and maxCatchUp jumps emit no seek events either. So H7 is false as stated, and no single existing hook brackets all jumps.

A position source is constructed with only its config options plus `duration` (src\engine-factory.ts:481-492). It gets no routes, window, engine or eventbus. It gets optional capabilities by duck typing in `_wireSource` (src\eligius-engine.ts:1868-1950: `setEngineRoot`, `onTimelineChangeRequest`). A ScrollTrigger source can be written against `BasePositionSource`, but smoothing, snap, pin and the iframe case can only be proven in a real browser. `gsap` is not installed in node_modules, so every GSAP statement here comes from the Context7 /websites/gsap docs (current docs, not pinned to 3.15) or is marked unverified.

### Findings

#### Transport queue and when seekStart fires

**Detail:** `_schedule` (src\eligius-engine.ts:2196-2212) runs a task synchronously up to its first await when the queue is idle, so on an idle engine `seek()` emits `seekStart` inside the call. `navigate()` always awaits `resolved` first (:1338). Queued commands emit it when their task runs. `seek()` with a position that is non-finite, negative or beyond the duration returns without any event (:1148-1154). The position token is bumped and pending starts are cancelled at call time (:1156-1159, :1299-1302). `pause()` and the synchronous part of `stop()` are not queued (:1069-1114).

**Implication:** I5: `seekStart` is a reliable 'DOM not yet changed by this jump' point for same-timeline jumps only. It is not synchronous with `navigate()`.

#### Event order for a same-timeline jump

**Detail:** `seekStart(target,current,duration)` :1461, then `await _seekSource` :1464 (position updates suppressed by `_seekDepth`, :2489-2504), then `_lastPosition=target` :1470, `routeChange` :1471 (only if the route object changes), `_reconcileActions` :1472, then `_finishSeek` :1178-1191 emits `seekComplete(position,duration)`, requests the 'seek' frame and emits `time`. Locked by src\test\unit\eligius-engine-navigate.spec.ts:215-224. Eventbus names (src\adapters\engine-eventbus-adapter.ts): `timeline-seek` [target,current,duration] :81-86, `timeline-seeked` [position,duration] :88-93, `timeline-current-timeline-change` [uri] :95-97, `timeline-route-change` [name,previousName,cause] :112-118, `timeline-stop` :69, `timeline-complete` :99, `timeline-restart` :107. Broadcasts are synchronous.

**Implication:** I5: a controller can use `timeline-seek` and `timeline-seeked`, but these carry no engine identity (ambiguous on a shared eventbus) and `IEngineServices` exposes no engine events (src\engine-services.ts). Host code can use `engine.on`. `routeChange` is also pre-reconcile for same-timeline jumps, but not for switches, and it does not fire when the route is unchanged.

#### What is awaited in the reconcile (order)

**Detail:** `_reconcileActions` :2788-2810 computes the active non-covering actions (highest start first, :2397-2400) and the covering inactive ones, then `_runEndsThenSteps` :2681-2714. All ends are CALLED synchronously, not one after another. If there is anything to wait for, the starts run after `Promise.all(ends)`, so at least a few microtasks later even when everything is synchronous. `_runPendingSteps` :2741-2778 runs `void this._runActionMethod(action,'start')`. The returned promise settles when the starts have BEGUN (documented :1124-1126). Operations run synchronously up to the first promise-returning one (src\action\action.ts:194-287). If a TimelineAction still has operations running, its start or end queues behind them (src\action\timeline-action.ts `_sequence`/`_execute`).

**Implication:** I5/H7: at `seekComplete` every end operation of this reconcile has settled. Start operations after the first asynchronous one (animate, animateWithClass, wait, loadJson, addControllerToElement with a loading controller) have not run. A start queued behind the action's own unfinished run has not run at all. Jumping away from an action mid `animateWithClass` delays `seekComplete` by the rest of that animation, because the end waits for the start.

#### Where the DOM can paint mid-jump

**Detail:** With synchronous operations and a RAF, scroll or keyboard source, everything from `seekStart` to `seekComplete` happens in microtasks, so there is no paint in between. A video source awaits the `seeked` event (src\timelineproviders\position-sources\video-position-source.ts:308-368) before any action changes. An asynchronous END operation leaves a half-changed DOM on screen: ends are done or running, starts not yet run.

**Implication:** I5: with async end operations, `Flip.from` at `seekComplete` snaps already painted elements back to the old place (a visible flicker). This cannot be fixed from outside the engine.

#### Superseded and failed seeks leave seekStart without seekComplete

**Detail:** No `seekComplete` when: a later seek, navigate, stop or destroy bumps the token during `source.seek` (:1465, returns undefined, no routeChange either) or during the reconcile wait (:1179, :1185); a switch replaced the source (:1180-1183); `source.seek` rejects. A seek superseded before its task ran emits neither (:1452). The first seek's ends have already run when the second `seekStart` fires, so the second capture sees an intermediate DOM. `pause()` does not supersede. `seekStart`/`seekComplete` also fire when nothing changes (navigate to the current route).

**Implication:** I5: a capture must be replaceable by the next `seekStart` and discarded on `timeline-stop`, `timelineChange` and `destroyed`. It needs a release path so a Flip state (which holds element references) is never kept.

#### Route on another timeline and switchTimeline

**Detail:** `_switchTimeline`: `_prepareProvider` :1609, reachability check :1617, `_switching=true` and frame clock stopped :1624-1626, `previousSource.deactivate()` :1629, await end actions :1632-1635, source swap :1640-1645, optional source seek :1653/:1668, `timelineChange` :1677, request 'switch' frame :1678, `routeChange` :1690, `await _reconcileActions` :1691, maybe activate :1693-1701. No seek events, and no event before the old actions end. `timelineChange` and `routeChange` fire BEFORE the new timeline's starts.

**Implication:** I5: there is no existing 'before' or exact 'after' hook for cross-timeline jumps (deep link, Back/Forward, menu to another timeline). `timelineChange` sees a torn-down DOM. An engine change is required.

#### Jumps that emit no seek events

**Detail:** (1) Loop wrap: RAF does setPosition(duration), emitBoundary('end'), setPosition(0), emitBoundary('start') (raf-position-source.ts:292-308); video video-position-source.ts:755-793; scroll scroll-position-source.ts:199-210. The engine handles position 0 as a backward update in `_dispatchActionsBetween` :2592-2658. `timelineComplete` fires before it (also at a non-loop end) and `timelineRestart` after it but before the deferred starts. (2) `stop()` :1098-1118: emits stop and routeChange before the ends run. (3) Forward jumps over maxCatchUp :2605-2608. (4) KeyboardStepSource Home, End, marker jumps and wrap call setPosition directly, as do large scroll moves. (5) The first position after activation is reconciled (:2506-2514). (6) pause latch :1081-1082.

**Implication:** I5 must scope explicitly which jumps it animates. 'Seek or route change' covers seek, navigate and switch only. Keyboard marker navigation and scroll jumps would not morph.

#### Frames around a jump

**Detail:** Frames are held while `_pendingSeeks>0`, `_seekDepth>0` or `_switching` (:988-990). `_pendingSeeks` drops only in the finally of seek() (:1165-1168) or navigate() (:1313-1320), after activation for navigate. Causes 'seek', 'switch', 'stop', 'loop' and 'gap' are jumps (src\util\frame-clock.ts:74-93). Transport causes replace each other, last wins (:302-311), so a navigate that then activates can report 'start' (jump true) instead of 'seek'. Handlers run update, render, overlay in one rAF. `animateParameter` bindings created by the reconcile write in the next 'update' frame, not at bind time (src\util\parameter-registry.ts:289-299, 'fresh' flag), while `setParameter` writes immediately (:214-237).

**Implication:** I5 with I1: at `seekComplete` the newly started ramps and tweens have NOT written yet, so Flip measures a wrong end state and then the tween overwrites the transforms Flip animates. The correct 'after' for an idle or RAF engine is the first delivered frame after the jump, in the 'overlay' phase (after parameter writes, before paint). Do not key on cause==='seek'. For a video source that must still activate, frames stay held and a paint can happen first.

#### Proposed single hook (engine change)

**Detail:** Before: emit a new per-engine jump-begin at :1461 (seek, navigate, deep link, Back/Forward all pass `_seekSourceAndReconcile`), immediately before :1629 in `_switchTimeline`, and, if in scope, in the backward branch of `_dispatchActionsBetween` (loop wrap) and in stop(). After: in `_finishSeek` :1186 and after :1691 in the switch, with a matching jump-aborted for every superseded or failed begin, ideally delivered through the frame clock so it runs after parameter writes. Expose it to controllers through `IEngineServices` (per engine) and to hosts through `engine.on`. No such event exists today (EngineEvents, src\types.ts around :40-107).

**Implication:** I5: this is the only way to get one place for both controllers and host code. It is a new public API (minor bump). A matched begin/end pair avoids orphaned captures.

#### Listener ordering and error isolation

**Detail:** The factory connects EngineEventbusAdapter in createEngine (src\engine-factory.ts:323-329), so eventbus broadcasts run before host `engine.on` listeners. TypedEventEmitter and Eventbus isolate throwing handlers (src\util\typed-event-emitter.ts emit; src\eventbus\eventbus.ts _callHandlers). Event actions on `timeline-seek`/`timeline-seeked` run in the same broadcast, listeners before handlers. RouteHistoryAdapter writes history only and holds replace writes while a URL navigation is unsettled (src\adapters\route-history-adapter.ts:293-307, :438-467); replaces are coalesced to 250 ms (:22, :492-503).

**Implication:** I5: a failing Flip cannot break a seek. Flip and the URL adapter do not interact.

#### Operation pair inside one operation list

**Detail:** Operations of one list run synchronously until one returns a promise (action.ts:200-287). Timeline start operations run both during playback and during every reconcile, and `this.automatic` is true for both (timeline-action.ts `_isAutomaticByDefault`), so an operation cannot tell that it runs inside a jump.

**Implication:** I5: a capture/flip operation pair works only if every operation between them is synchronous. It will also animate during seeks and compete with a global jump Flip. A way to ask 'is a jump in progress' (services) or a documented exclusivity rule is needed.

#### Flip facts from the docs

**Detail:** Flip.getState remembers the specific element instances and their data-flip-id. Replaced elements animate only if `Flip.from` is given `targets` and matching data-flip-id values. `onEnter`/`onLeave` handle elements missing on one side; leaving elements stay visible only with `absolute: true`, and elements removed from the DOM are not re-inserted by anything documented. `nested: true` is for parent and child targets. (Context7 /websites/gsap, Plugins/Flip.)

**Implication:** I5: end operations that remove elements and start operations that create new ones need a configured target selector scoped to the engine root, queried again AFTER the jump, plus data-flip-id. Exit animations of removed elements should be out of scope.

#### Position source contract (rules for a ScrollTrigger source)

**Detail:** src\timelineproviders\types.ts: state is readonly (:50), loop (:52-61), init may reject (:63-75), destroy releases listeners and timers, no reuse (:77-83), activate rejects on failure and after destroy (:85-98), suspend keeps the position and never emits; it may move to the exact paused time (:100-114), and the engine reads getPosition() right after (engine :1081-1082), deactivate goes to inactive and resets the position (:116-122), onPosition/onBoundaryReached/onActivated return removers (:142-180), seek returns the actual possibly clamped position (:202-209). base-position-source.ts: destroy drops callbacks and calls stopTicking if active (:111-123); activate is a no-op when active and uses an activation token for async starts (:140-180); suspend only from active (:182-192); deactivate is idempotent and sets position 0 (:194-207); setPosition emits only while active (:291-298); in stopTicking, state is 'suspended' for a pause and still 'active' for deactivate/destroy (:345-358). Engine side: on activation the first reported position is reconciled like a seek (:1038-1040, :2506-2514), so report the current offset synchronously from startTicking; 'end' emits timelineComplete on any source (:1887-1890); `source.loop` is set by the engine (:1644, :1807); destroy() deactivates before the end operations (:2088-2089) and destroys sources before emptying the container (:2128, :2147); init() runs lazily at first switch and after the layout template exists (:1722, :1854-1863). CLAUDE.md: synchronous state transitions, idempotent seek.

**Implication:** I4: extend BasePositionSource, implement ISeekable, do NOT implement getFramePosition (it would turn page-edge boundaries into 'complete'/'loop' frames, :2006-2016). `seek` must call setPosition with the exact value synchronously, also while inactive or suspended.

#### ScrollPositionSource behaviour a replacement must keep

**Detail:** scroll-position-source.ts: init rejects 'Element not found' (:94-99); activation syncs with the current offset and resets boundary bookkeeping (:129-132); passive listener bound only while active (:121-124, :135-142); seek clamps, scrolls with behavior 'instant' (never smooth), sets the position synchronously and also works while inactive (:162-174, :228-242); it updates _lastPosition/_wasAtStart BEFORE scrolling (:234-235); it remembers {settled scrollTop, exact position} and reports the exact position while the offset is unchanged (:241, :249-258), which defeats pixel snapping and the echo scroll event; less than 1px from the bottom counts as duration (:280); no scrollable height gives 0 (:276); end/start boundaries only on crossing (:199, :214); loop: 'end', check still active, position 0, 'start', then instant scroll (:199-210). README.md:680 documents that without layout navigate keeps the route position until the user scrolls. Specs: src\test\unit\timelineproviders\position-sources\scroll-position-source.spec.ts (mocks jQuery, stubs scrollTop/scrollHeight/clientHeight and scrollTo).

**Implication:** I4: each item is a test case for the new source. ScrollTrigger progress must not be trusted to round-trip a seek: keep the exact-position memory.

#### How a source is built, shared and which window it uses

**Detail:** `createPositionSourceForTimeline` passes `{...options, duration}` (engine-factory.ts:481-492). The first representative timeline of a type reuses the type provider, other timelines get their own source; only sources implementing IContainerProvider are shared (:699-716, :723-749, :840-859). Override merge: timeline-provider-overrides.ts:31-48 (a different systemName replaces). ScrollPositionSource resolves its selector with the global `$` (:94), so the factory window is not used. Built-in sources come from src\timelineproviders\index.ts via EligiusResourceImporter (src\importer\eligius-resource-importer.ts `providers`), which has no providers option; createImporter({providers}) exists. New names: src\lint\built-in-names.ts lists providers, and required settings are in configuration-resolver.ts REQUIRED_PROVIDER_SETTINGS (about :372-376).

**Implication:** I4: one source per timeline, so several timelines can create triggers on the same scroller or pin target. Create or enable triggers only while active. A built-in export must load gsap with dynamic import() inside doInit (awaited before activate). A built-in name also needs lint/built-in-names and required-settings updates and a Breaking entry.

#### Getting route snap points to a source

**Detail:** `engine.routes` is frozen {name,timelineUri,position} available from construction (:693-695, :775). Per-timeline sorted positions exist privately in `_routeTables` (:2294-2319). `_wireSource` does not know the timeline uri (:1868). Positions are bounded by duration only for non-mediaplayer timelines (route-resolution.ts `assertWithinDuration`). Option A: an optional duck-typed method (like setEngineRoot), e.g. setSnapPoints(positions), called before each activation in _start, _navigate and _switchTimeline, and at initialization, where the uri is known; it works for shared sources and directly constructed engines. Option B: the factory adds the positions to the constructor config (factory only, changes the public createPositionSourceForTimeline path and can collide with a config key).

**Implication:** I4: prefer option A. Snap progress = position/duration. Always include 0 and 1 (or make it optional), otherwise snapping can make the end unreachable and timelineComplete never fires.

#### ScrollTrigger snap and scrub against seek and URL sync

**Detail:** Docs: snap accepts number, array, function or object {snapTo, delay, duration, ease, inertia, directional}; arrays are directional by default; snap is cancelled by user interaction; getTween() returns the scrub tween and getTween(true) the snap tween; disable(revert, allowAnimation) unpins when revert is true; scroll(px) sets the scroller position; start/end are pixel values recomputed on refresh or resize. NOT documented or verified: whether scroll(px) fires onUpdate synchronously, whether a programmatic scroll arms snap, and rounding.

**Implication:** I4: seek must scroll instantly and kill or complete both the scrub and snap tweens. Otherwise smoothing sweeps through intermediate positions after `_seekDepth` drops, starting and ending every action on the way and replacing the just navigated history entry with intermediate routes. A late snap after `seek()` to a non-route position (progress bar) would move the engine elsewhere. Smoothing should be the source's own proxy tween or computation that seek can reset (scrub: number needs an animation, F6). Snap must be off while the source is suspended or inactive.

#### Test fixtures and what only a browser can prove

**Detail:** createManualPositionSource (src\test\fixtures\position-source-factory.ts) is seekable but its onBoundaryReached is a no-op stub, so loop tests need another fake. createManualFrameScheduler/createFrameRecorder drive the post-jump frame. observer-factory stubs ResizeObserver/IntersectionObserver/matchMedia. The manual checklist model is specs\009-routing\browser-checklist.md with browser-check\index.html (variant=scroll, iframe, engines=2; items 22, 25, 26, 27). specs\position-source-ideas.md contains nothing on ScrollTrigger. Browser only: pin and pin-spacer layout inside or around the engine root and its removal on destroy; scrub feel and tab-hidden lag; snap after programmatic scroll, Back/Forward, scroll restoration, iOS momentum and URL bar resize; refresh with several triggers; iframe behaviour (U4); Flip geometry, flicker, and nested or absolute layouts.

**Implication:** I4/I5: fake ScrollTrigger and Flip in unit tests and write a 010 checklist. Engine jump-hook ordering is fully testable in jsdom.

### Hypothesis verdicts

**H7: FALSE as stated.** It holds only for same-timeline jumps where every end and start operation is synchronous.
- At `seekComplete` the ends have settled (src\eligius-engine.ts:2685-2704), but starts are fire-and-forget (:2761, :1124-1126). Asynchronous start chains and starts queued behind a running action are not done.
- Frame-written values (animateParameter, and any I1 tween driven from frames) are not applied yet (parameter-registry.ts 'fresh' write in the next frame).
- Superseded seeks give `seekStart` without `seekComplete` (:1465, :1179-1185).
- A route on another timeline emits neither, has no 'before' event, and `timelineChange` precedes the starts (:1629-1691).
- Loop wraps, stop, keyboard and scroll jumps and maxCatchUp emit no seek events.
- Replaced elements need data-flip-id plus explicit targets.
- Recommendation: add a matched per-engine jump begin/end/abort hook at :1461/:1186 and :1628/:1691, run the Flip in the next 'overlay' frame, and document that it is exact only with synchronous operations.

**H6: PLAUSIBLE for the contract, UNPROVEN for snap, smoothing and pin.**
- State transitions, exact idempotent seek and clean destroy are achievable by extending BasePositionSource, doing setPosition in seek and keeping the exact-position memory.
- Route snap points need a new engine or factory channel, because sources receive only options and duration (engine-factory.ts:481-492).
- Smoothing and snap do fight navigate(), seek and RouteHistoryAdapter unless seek kills both tweens and snap is disabled while not active. Only a browser can prove this.

**H9 (partial).** The existing ScrollPositionSource already resolves its selector through the global `$` (scroll-position-source.ts:94), and sources get no window. An iframe ScrollTrigger source has no window channel today, and GSAP's global binding is unverified (U4). Several engines can put triggers on the same scroller or pin element.

**H8 (partial).** Engine jump ordering is testable with createManualPositionSource and the manual frame scheduler. ScrollTrigger and Flip need fakes plus a checklist.

**H2 (side evidence).** Ramps write only in frames, and frames are held during jumps.

H1 and H3-H5 were not examined in this area.

### Hazards

- `seekComplete` does not mean 'the DOM is final': start operations are not awaited (eligius-engine.ts:2761).
- A navigate to another timeline emits no seekStart/seekComplete; the first event (timelineChange) comes after the old DOM was torn down and before the new starts.
- A capture taken at seekStart is orphaned by stop, destroy, a switch, a rejected source seek or a superseding seek. It holds element references and must be released.
- A second jump while end operations are slow captures a half-reconciled DOM. A jump during an active Flip captures mid-flight positions, and start operations measure layout while Flip transforms are applied.
- The frame cause after a navigate that activates can be 'start' rather than 'seek' (last transport cause wins).
- Frames stay held until navigate()'s activation resolves (video play()), so a frame-based Flip can run after a paint.
- Flip and position-bound tweens or animateParameter write the same transforms; Flip measures before the ramp's first write.
- jQuery animate and animateWithClass in start operations re-run on every jump on the wall clock and are still running when Flip measures.
- A scrub-smoothing tween that survives seek() emits intermediate positions after _seekDepth is back to 0: actions fire in passing and routeChange replace overwrites the history entry.
- A ScrollTrigger snap can move the scroller after a programmatic seek, or while the engine is paused.
- Snap points without progress 0 and 1 can make the timeline end unreachable.
- Killing or reverting a pinning trigger in deactivate() removes the pin-spacer before the end operations run (deactivate precedes the ends at :1629 and :2089) and shifts layout and scroll offset.
- engine.stop() does not move a scroll source's scroll offset, so a later start() resumes from the offset although stop reported route position 0.
- Eventbus timeline-seek/timeline-seeked have no engine identity on a shared eventbus.

### Open questions

- Which jumps must I5 animate? Recommended: seek, navigate and switch. Loop wrap, stop and keyboard or scroll jumps left out and documented.
- Should a progress bar scrub (a stream of seek() calls) flip at all? Each input event would capture and restart a Flip. An opt-in by cause (navigate only) may be needed; neither seekStart nor the engine today says whether a seek came from navigate.
- Should Flip wait for asynchronous start operations? The engine has no 'starts finished' promise today; adding one would require collecting the void-ed start promises and every queued run.
- Does ScrollTrigger.scroll(px) update and fire onUpdate synchronously, and does a programmatic scroll arm snap? Needs the research spike in a real browser.
- Should the ScrollTrigger source pin at all, given the engine owns the container and replaces its layout HTML at init (:1777)? Which element is the pin target and which the scroller?
- Context7 has no 3.15-pinned docs; Flip and ScrollTrigger behaviour here should be rechecked against the installed 3.15.1 type declarations once gsap is added as a devDependency.

## GSAP 3.15.1 spike and API facts

### Area

GSAP 3.15.1 itself: spike results, documented API facts, types, hazards

### Environment

Node v24.23.0, gsap 3.15.1, jsdom 31.3.0 (same as the repo), TypeScript 5.9.3 for the type check; Windows 11. All runs are Node or jsdom, no real browser.
Spike directory: C:\Users\scab\AppData\Local\Temp\claude\s\015306633786\scratchpad\gsap-install (packages), ...\scratchpad\gsap-scripts (env.mjs, u3, u12, lazy, p3, p4, p5, sleep, u4, late, late2, st, st3, flip, flip2, p6, cost), ...\scratchpad\gsap-types (check.ts). No repository file was changed.
jsdom setup needed: GSAP reads the GLOBALS window, document AND getComputedStyle. All three must be set before gsap is used.

### Measurements

#### U1: is progress()/time() on a paused tween or timeline exact and synchronous, without the ticker?

**Method:** u12.mjs: o={x:0}; tw=gsap.to(o,{x:100,duration:2,ease,paused:true}); progress .4,.2,1,0,.4. Timeline .to(x:100).to(x:300).from(y:50 at 1.5), random time() sequence, each compared with a fresh forward run. Run with and without a jsdom window.

**Result:** none: 40,20,100,0,40. power2.out: 78.4,48.8,100,0,78.4. These equal 100*parseEase(ease)(p). ticker.frame stayed 0. All random-access time() values matched the fresh forward run for x and y (the one differing row, t=0, was a reference loop that never rendered). Identical output with and without window. Elements: x, opacity, autoAlpha, width, color and CSS variables are written inside the progress() call.

**Conclusion:** U1 holds for explicit progress()/time()/totalTime() calls. It does NOT hold for tween CREATION (lazy render, next row), and a call with an unchanged value writes nothing (row after).

#### When does a from()/immediateRender tween write at creation?

**Method:** lazy.mjs: gsap.from({y:0},{y:50,paused:true}), read at once, after a microtask and after 60 ms; then lazy:false; then create+kill and create+revert. p4.mjs: the same on an element.

**Result:** First creation: y=0 synchronously and after a microtask, y=50 after 60 ms (ticker flush). On elements the opacity was not written at creation (only translate/rotate/scale: none for transform vars). Any later progress()/time() on ANY tween flushes all pending lazy renders. lazy:false writes synchronously. create+kill: the write still lands later (opacity: 0 80 ms after kill()). create+revert: nothing is written. In lazy.mjs a second creation in the same process did show y=50 at once, so timing depends on the ticker frame (gsap-core.js:455).

**Conclusion:** Lazy rendering makes creation timing nondeterministic. Call progress() right after creating (flushes), or pass lazy:false, and release with revert(), never kill().

#### Does a same-value call, or a first render, re-read or re-write?

**Method:** progress(.4); o.x=999; progress(.4). Fresh to(): change the start value before first render; invalidate().

**Result:** Second progress(.4) leaves 999; progress(.41) writes 41. The start value is captured at the first real render, not at creation, and kept; progress(0) restores it. invalidate() re-captures from the current value (p(.5) became 60 from start 20). progress(-1) clamps to 0 and progress(2) to 1. progress(NaN) writes NaN into the target.

**Conclusion:** A scrubbed tween does not re-assert its value after another writer. Guard against NaN.

#### Repeat, yoyo, stagger, relative and random values under progress()

**Method:** tween repeat:2,yoyo:true; repeat:-1; stagger 0.5 over 3 objects; x:'+=100'; x:'random(0,1000)'.

**Result:** progress() covers ONE iteration (duration 1, totalDuration 3; progress(1) gives totalProgress .333). repeat:-1 has totalDuration 1e10. Stagger: progress() spans the whole staggered duration (p=.5 gave [100,50,0]). '+=100' rebuilt without revert gives 110 then 210. 'random(0,1000)' differs at every creation; string random() is evaluated per target.

**Conclusion:** Drive totalProgress (or refuse repeat:-1). Relative and random values break 'same position, same picture' when a tween is rebuilt.

#### U2: which callbacks fire while scrubbing?

**Method:** Timeline with tween callbacks, .call() at 1.0 and timeline callbacks; t=0.5,1.5,2,1.5,0.5,0,0.5 through progress/time/seek/totalTime with suppressEvents true, false and omitted; a bare tween too.

**Result:** true: nothing fires, .call() included. false: onStart fires again on every re-entry from 0; onUpdate every change; onComplete at the end; onReverseComplete on reaching 0; .call() fires when crossed in BOTH directions (0.5->1.5 and 1.5->0.5, not 2->1.5). Omitted: progress, time and totalTime behave like false; seek behaves like true. A zero-duration set() inside a timeline is reversed correctly on backward scrubs.

**Conclusion:** U2 settled. Pass suppressEvents explicitly. Host timelines that rely on .call() get bidirectional, repeatable calls (false) or none (true).

#### Which inline styles does a scrubbed tween write, and does revert() restore?

**Method:** p3.mjs: element tweens at creation, p=.5, 1, 0, then revert(); repeated with pre-existing inline styles; attr and className.

**Result:** Transforms add 'translate: none; rotate: none; scale: none; transform: translate3d(..)'; p=0 leaves 'transform: translate(0px)'. autoAlpha writes opacity plus visibility inherit/hidden. With no prior style, revert leaves style="" (the attribute stays). A pre-existing color/opacity/visibility is restored exactly. With a pre-existing transform, revert left the extra 'translate: none; rotate: none; scale: none;'. revert of attr left data-n="" on an element that had no data-n. {className:'+=zz'} set class literally to '+=zz' (revert restored 'a'). External write after first render: opacity was not rewritten at the same progress; an external transform was overwritten by GSAP's cached values. The element keeps an _gsap cache object after revert; plain object targets get a circular _gsap property too.

**Conclusion:** revert() restores values well, but not the style attribute byte for byte. CSSPlugin caches transforms per element, so other writers of transform lose.

#### Use after revert()/kill(), tween versus timeline

**Method:** p6.mjs: progress(.5); revert() or kill(); then progress .3,.7,1.

**Result:** Tween: after revert every later call writes nothing; after kill the last style stays and later calls write nothing. TIMELINE: after revert() AND after kill(), progress() still renders (opacity .7, .3, 0 again); getChildren() still has 1. revert of a never-rendered tween leaves external edits alone; after a render it restores the recorded opacity, discarding a later external opacity and keeping an unrelated color.

**Conclusion:** A released timeline must be dropped by reference. A later registry or frame write would re-dirty a reverted element.

#### gsap.context scoping and revert

**Method:** gsap.context(fn, root), ctx.add, selector text inside and outside root, a timeline created in add() and filled afterwards, ctx.revert/kill.

**Result:** Selector text inside fn/add is scoped to root (1 target, outside element untouched); ctx.revert restored it and emptied ctx.data. A .to('.t') added to a context-made timeline AFTER add() returned matched 2 elements (unscoped). A killed tween stays in ctx.data until revert/kill. ctx.kill() without argument drops animations but leaves the styles. A function returned by the context callback runs on revert. ctx.add after revert works again. A from() created in a context and reverted before the first tick writes nothing.

**Conclusion:** Scoping applies only while the context function is on the stack. gsap.utils.selector(root) is the explicit alternative.

#### Two paused tweens on one property; the overwrite var

**Method:** a: x->100, b: x->-50 on one object, alternate progress(); overwrite false, 'auto', true. p5.mjs overwrite detail.

**Result:** Each tween captures its own start at its first render; whichever last CHANGED its progress wins; re-sending the same progress does not reclaim the property. 'auto' with paused tweens: no effect. overwrite:true permanently kills an earlier tween that had ALREADY rendered (it then writes nothing) but not one that had not rendered. With false/'auto' both keep writing.

**Conclusion:** Force overwrite:false. 'true' is order dependent and irreversible. Last writer wins, and only when its value changes.

#### Two tweens on one element: revert interactions (H2)

**Method:** p4.mjs: A opacity 1->0.2 rendered, then B ->0.6; revert in both orders. A x and B y on one element.

**Result:** B created after A rendered starts from 0.2. A.revert() puts opacity back to 1 while B is alive; B at the same progress writes nothing; a changed progress writes from B's stale start (0.5). B.revert() then 'restores' 0.2, A's animated value. Reverse order ends at 1. x/y: reverting A wipes the whole transform including B's y; reverting B afterwards brings back translate3d(50px, 0, 0), A's dead x. A tween built late takes the current value as its start (125 instead of 100).

**Conclusion:** H2's 'revert restores the element' is FALSE when two actions touch one element (transform counts as one property). Start values depend on creation order and creation time, so a deep link and normal playback can differ.

#### U3: importing gsap, gsap/ScrollTrigger, gsap/Flip in plain Node

**Method:** u3.mjs: ESM import and require of dist/*.js, registerPlugin, then use.

**Result:** All imports (ESM and UMD) and registerPlugin (also twice) succeed. Object tweens work. ScrollTrigger.create throws 'TypeError: _context is not a function' (after printing 'Please gsap.registerPlugin(ScrollTrigger)'); Flip.getState throws '_toArray is not a function'; context/revert works. late.mjs: gsap imported BEFORE window exists, globals set afterwards: element styles silently not applied ('Invalid property opacity... Missing plugin?'); calling gsap.registerPlugin(CSSPlugin) again fixes it.

**Conclusion:** U3: import does not throw; DOM features are unusable without window. In tests, create the DOM globals before the first dynamic import.

#### U4: elements of another window

**Method:** u4.mjs: jsdom windows A (globals) and B; tween on B's element with Proxy spies; selector text; context with B scope.

**Result:** The B element was tweened and reverted correctly; getComputedStyle from global A was called 5 times. Import read window.document and window.gsapVersions. Unscoped '.t' resolved in A; with a context scoped to B's body it resolved in B. The ticker uses the global requestAnimationFrame. Rendering still worked after A.window.close(). Source: CSSPlugin.js:220-222 and :821, gsap-core.js:1327-1337, ScrollTrigger.js:2017-2018, Observer.js:218-219 capture the global window/document; utils/matrix.js:23,33-40 takes ownerDocument for the document but the global window.

**Conclusion:** Core tweens work on same-origin foreign elements in jsdom, with all selectors needing an explicit scope. ScrollTrigger is bound to the global window (from source). Real iframe behaviour is untested.

#### Ticker and retention

**Method:** sleep.mjs, p4.mjs: count ticker frames; globalTimeline.getChildren after create/complete/kill/revert; cost.mjs with --expose-gc.

**Result:** After a tween exists the ticker ran about 30 frames in the next second and then slept (autoSleep 120); with a ticker.add listener it never sleeps (233 frames in 3.5 s). A paused tween stays in globalTimeline after progress(1) until kill() or revert(). 6000 create/revert cycles (10 targets): heap flat 46.2 to 46.1 MB, 0 children. 2000 unkilled paused tweens: +24 MB, 2000 children.

**Conclusion:** Every tween must be reverted or killed; a paused one is never collected by itself.

#### Cost of progress() per call (jsdom; order of magnitude only, NOT browser timings)

**Method:** cost.mjs: 10000 calls (2000 for the two heaviest) with changing values after warm-up.

**Result:** ms/call: plain objects 1/10/100: 0.0004/0.0003/0.0015. Elements opacity 1/10/100: 0.0042/0.026/0.246. Elements x: 0.0072/0.027/0.29. 100 elements x+y+rotation+opacity: 0.69. Stagger 1/10/100: 0.005/0.068/0.33. Timeline of 200 sequential tweens: 0.009. Create + first render + revert, 1/10/100 elements: 0.10/0.71/6.3 ms per cycle.

**Conclusion:** Per-frame scrubbing is far inside 16 ms; layout and paint are not included. Rebuilding tweens for many elements on every jump is the expensive part (about 6 ms per 100 elements).

#### H4: what do JSON vars do (safety and mutation)?

**Method:** p4/p5.mjs: JSON.parse vars with __proto__ and constructor keys at several depths; innerHTML, attr.onclick, string callbacks, unknown ease/duration; deep-frozen vars.

**Result:** No Object.prototype pollution observed for __proto__ in top level, keyframes, stagger, attr, defaults or constructor.prototype (not exhaustive). {innerHTML:'<img src=x onerror=alert(1)>'} on progress(1) injected that markup. {attr:{onclick:'alert(1)'}} set the handler attribute. textContent is written as text. onComplete/onUpdate/modifiers given as strings are accepted at creation and throw 'callback.call is not a function' at render. ease:'nope' and duration:'abc' are silently accepted. GSAP MUTATES vars: it adds duration, overwrite, delay, ease (parent, immediateRender, runBackwards, startAt) to the top object and writes parent/ease/duration into each keyframes[] item; deep-frozen vars throw 'Cannot add property'. Unknown plugin keys (motionPath, scrollTo, scrollTrigger unregistered) only console.warn and do nothing.

**Conclusion:** JSON vars are NOT safe as is: an allowlist or denylist is required (innerHTML, attr on*, src/href, on*, modifiers), and vars must be deep copied for every tween.

#### Vars for other surfaces work under scrubbing?

**Method:** keyframes array, percent object, per-property arrays, back.out, steps(4), expo.inOut, stagger{amount,from}.

**Result:** All scrubbed forwards and backwards with stable values (keyframes [x10,x30]: 5,10,20,30,10,0). stagger amount:1 gave total duration 2.

**Conclusion:** String ease names and the keyframe forms are usable from JSON.

#### ScrollTrigger on a scroller element (jsdom with stubbed scrollTop/scrollHeight/clientHeight)

**Method:** st.mjs, st3.mjs: create({scroller,start:0,end:1000}); scroll(n); scroll events; pin; snap; scrub with a proxy tween; kill; context.

**Result:** scroll(250) sets scrollTop at once but progress stays 0 until update() or a scroll event; a dispatched scroll event updates synchronously. scroll(1234.5) set 1235, scroll(333.333) set 333. kill() leaves the scroll position, reports progress 0, removes the pin-spacer but leaves 'translate/rotate/scale: none' on the pinned element. refresh() re-evaluated a functional end and did not move scrollTop. SNAP PULLS PROGRAMMATIC SCROLLS: with snapTo [0,0.3,1], scroll(350) ended at 300 and scroll(650) at 1000. scrub:0.3 took the proxy 0.83 at 70 ms, 1 at about 280 ms; kill() detached the proxy tween. gsap.context collects and reverts triggers. Duplicate ids are both kept (getById returned the latest). After all triggers were killed, global window/document listeners remained, about 77 rAF calls/s were still observed in the following second, and scroll/resize/wheel listeners were still on the scroller element. ScrollTrigger.disable(true,true) is page-global.

**Conclusion:** A programmatic seek into a snapping trigger is not exact unless snap is suppressed or the target is a snap point. Page-level listeners outlive every instance; how long the rAF loop continues was not established.

#### Flip behaviour in jsdom (geometry is stubbed and degenerate: widths measured 0)

**Method:** flip.mjs, flip2.mjs: getState, replace node with the same data-flip-id, from() with options, complete, killFlipsOf, overlapping scrub tween (computed transform polyfilled).

**Result:** getState writes data-flip-id ('auto-N' when absent) and it stays on the element. A removed element's bounds are kept in the state. from(state) WITHOUT targets animates the old, detached node and leaves the new node untouched; with targets:'[data-flip-id]' the new node is correlated. A target with no match goes to onEnter; an element display:none at capture and shown later also goes to onEnter; a removed state element not listed in targets did not reach onLeave. Completed flips (vars {}, absolute, scale, simple) left the original inline style; a simple x-only flip left 'transform: translate(40px)' when the element already had a GSAP transform. killFlipsOf on a playing flip jumped to progress 1 and fired onInterrupt and onComplete; on a PAUSED flip it did nothing. getState during a playing flip completed that flip (onInterrupt). Overlap with a scrub tween on x: both write one transform, the last writer of each frame wins; after the flip ended a scrub at unchanged progress did not rewrite, so the flip's end value stayed (40) until progress changed (32).

**Conclusion:** H7: Flip and position-bound transforms on one element conflict. Replaced DOM needs explicit targets. Capture must happen while the old nodes are still measurable.

#### Can structural types replace gsap types?

**Method:** gsap-types/check.ts: hand-written IGsapCore, IGsapAnimation, IGsapContext, IScrollTriggerStatic/Instance, IFlip assigned from the real typeof gsap, ScrollTrigger and Flip; tsc --strict, skipLibCheck false; plus a deliberate error.

**Result:** Exit 0; the negative file failed with the two expected errors, so the check is effective.

**Conclusion:** H3 (types): the structural copies below are assignable from the real 3.15.1 types.

### Doc facts

#### Flip correlation

**Fact:** Flip matches start and end elements by data-flip-id and assigns auto-N when missing. When two elements share an id it works out which one is leaving (typically display:none) and swaps; fade:true cross-fades, and absolute:true is advised for swaps.

**Source:** https://gsap.com/docs/v3/Plugins/Flip/ ; Flip.js:312-314

#### Flip.from vars

**Fact:** absolute (true, selector, elements) positions targets absolutely during the flip; scale animates scaleX/Y instead of width/height; simple skips rotation/scale/skew maths; nested prevents compounded movement; targets defaults to the state's targets, and targets not in the state go to onEnter and are not flipped; onLeave receives targets in the state but not in the end state or out of flow (absoluteOnLeave/absolute keeps them visible); also prune, spin, toggleClass, zIndex, fade, props. Animations returned by onEnter/onLeave join the flip timeline.

**Source:** https://gsap.com/docs/v3/Plugins/Flip/static.from()/

#### Flip and removed elements

**Fact:** A FlipState stores per-element bounds, matrix, display, parent and opacity in ElementState objects and holds element references, so measurements survive removal. FlipState.update() measures first and only then interrupts in-progress flips, so getState during a flip records the mid-flight geometry and then forces the old flip to its end.

**Source:** gsap/Flip.js:912-941 and :1160-1190

#### Flip cleanup

**Fact:** The flip timeline ends by restoring the recorded inline styles (_setFinalStates). Its revert() is overridden to complete and clear, not rewind. _killFlip acts only when progress < 1 and the timeline is not paused (or forced). Flip.killFlipsOf(targets, complete=true); Flip.isFlipping is true only while the flip isActive().

**Source:** gsap/Flip.js:178, :841-848, :870-896, :1509-1518

#### ScrollTrigger scroller

**Fact:** Vars: scroller (element or window, default viewport), trigger, start, end (string, number or function), pin, pinSpacing (true by default as padding, false, or 'margin'; false by default when the parent is display:flex), animation, scrub (boolean or seconds), snap, invalidateOnRefresh, id, onUpdate/onRefresh/onSnapComplete/onScrubComplete.

**Source:** https://gsap.com/docs/v3/Plugins/ScrollTrigger/ ; types/scroll-trigger.d.ts:707-765

#### ScrollTrigger smoothing

**Fact:** scrub: <seconds> smooths an ANIMATION's progress. A standalone trigger is smoothed by giving it a paused proxy tween (p 0..1) as animation and reading the proxy. getTween() returns the scrub tween, getTween(true) the snap tween.

**Source:** https://gsap.com/docs/v3/Plugins/ScrollTrigger/ (.getTween); verified in st.mjs

#### ScrollTrigger snap

**Fact:** snap takes a number, progress array, function, 'labels', 'labelsDirectional' or {snapTo, delay, duration ({min,max}), ease (default power3), directional (default true), inertia (false to disable), onStart, onInterrupt, onComplete}. An array snaps to the closest value in the direction of the last scroll unless directional:false.

**Source:** https://gsap.com/docs/v3/Plugins/ScrollTrigger/ (snap)

#### ScrollTrigger instance

**Fact:** scroll(position?) gets or sets the scroller position; refresh() recalculates start/end; disable(revert, allowAnimation) / enable(reset); kill(revert, allowAnimation) unpins, restores pin DOM changes and removes that instance's listeners. Per-scroller resize/scroll listeners are removed only when no other trigger uses the scroller and the scroller is not the viewport.

**Source:** https://gsap.com/docs/v3/Plugins/ScrollTrigger/ ; gsap/ScrollTrigger.js:1876-1888

#### ScrollTrigger page globals

**Fact:** One trigger registry (getAll, killAll, getById), static defaults() and config({limitCallbacks, syncInterval, ignoreMobileResize, autoRefreshEvents}), disable/enable, scrollerProxy, normalizeScroll and refresh() are all page-wide; window/document listeners are removed only by the static disable().

**Source:** gsap/ScrollTrigger.js:1974, :1984-2005, :2180-2200, :2226, :2672

#### gsap.context

**Fact:** Collects animations and ScrollTriggers made while its function runs; the scope argument (element or selector) scopes selector text; ctx.add(fn) adds more later; revert() reverts all, kill(revert?) drops them; add(name, fn) registers context-safe methods.

**Source:** https://gsap.com/docs/v3/GSAP/gsap.context()/ ; types/gsap-core.d.ts:55-67

#### registerPlugin with dynamic import

**Fact:** gsap/ScrollTrigger and gsap/Flip resolve to ESM files with named and default exports; gsap/index.js already registers CSSPlugin on the named export gsap. registerPlugin after a dynamic import works and calling it twice is harmless. The package has sideEffects:false and its root .js files are ESM without "type":"module".

**Source:** gsap/package.json exports; gsap/index.js:1-6; u3.mjs

#### Callbacks and control defaults

**Fact:** progress(value, suppressEvents) on tweens and timelines, time and totalTime default to firing events; seek() suppresses by default. A totalTime render flushes lazy tweens before and after.

**Source:** gsap/gsap-core.js:193-197; types/animation.d.ts:238-262; observed in u12.mjs

#### Types shape

**Fact:** gsap types are ambient: a global 'declare namespace gsap' plus 'declare module "gsap"' / "gsap/Flip", loaded through reference paths in types/index.d.ts. Importing them into a published declaration would pull the whole set.

**Source:** gsap/types/index.d.ts:9-75; types/Flip.d.ts:455-515

#### Dist sizes on disk

**Fact:** gsap.min.js 73357, ScrollTrigger.min.js 44683, Flip.min.js 25596 bytes unminified-gzip (consistent with the F2 gzip figures).

**Source:** wc -c in the installed package dist/

### Types needed

These are the structural copies verified assignable from the real types (scratchpad gsap-types\check.ts; tsc 5.9.3 strict, skipLibCheck false). None imports gsap.

```ts
export interface IGsapAnimation {          // covers Tween and Timeline
  progress(value: number, suppressEvents?: boolean): unknown;
  totalProgress(value: number, suppressEvents?: boolean): unknown;
  time(value: number, suppressEvents?: boolean): unknown;
  duration(): number;
  totalDuration(): number;
  pause(): unknown;
  revert(): unknown;
  kill(): unknown;
}
export type TGsapTweenVars = Record<string, unknown>;
export interface IGsapContext {
  add<T extends (...args: any[]) => any>(func: T): ReturnType<T>;
  revert(): void;
  kill(revert?: boolean): void;
}
export interface IGsapCore {
  to(targets: Element | Element[] | object, vars: TGsapTweenVars): IGsapAnimation;
  from(targets: Element | Element[] | object, vars: TGsapTweenVars): IGsapAnimation;
  fromTo(targets: Element | Element[] | object, from: TGsapTweenVars, to: TGsapTweenVars): IGsapAnimation;
  timeline(vars?: TGsapTweenVars): IGsapAnimation;
  context(func: () => void, scope?: Element): IGsapContext;
  registerPlugin(...plugins: object[]): unknown;
}
export interface IScrollTriggerInstance {
  readonly progress: number; readonly start: number; readonly end: number;
  readonly direction: number; readonly isActive: boolean;
  scroll(): number; scroll(position: number): void;
  refresh(): void; update(): void; getVelocity(): number;
  kill(revert?: boolean, allowAnimation?: boolean): void;
}
export interface IScrollTriggerStatic { create(vars: Record<string, unknown>): IScrollTriggerInstance }
export interface IFlipState { readonly targets: Element[] }   // treat as opaque
export interface IFlip {
  getState(targets: Element[] | string, vars?: {props?: string; simple?: boolean}): IFlipState;
  from(state: IFlipState, vars: Record<string, unknown>): IGsapAnimation;
  killFlipsOf(targets: Element[] | string, complete?: boolean): void;
  isFlipping(target: Element): boolean;
}
```

Notes:
- A host timeline factory (I2) needs IGsapAnimation as its return type. A host that writes `gsap.timeline()` gets a real Timeline, which is assignable.
- Real TweenVars is open (index signature), so Record<string, unknown> suffices.
- A structural type that lets hosts keep their own full gsap types inside a factory would need the factory parameter to be generic or `unknown`. That was not checked.
- Module shapes for the dynamic import: `(await import('gsap')).gsap` (or default), `(await import('gsap/ScrollTrigger')).ScrollTrigger`, `(await import('gsap/Flip')).Flip`.

### Hypothesis verdicts

U1: SETTLED YES for explicit progress()/time() on paused tweens and timelines (exact, synchronous, ticker not needed, forwards and backwards). Qualifications: creation-time renders (from, fromTo, immediateRender) are lazy and may land a tick later; a call with an unchanged value writes nothing.
U2: SETTLED. suppressEvents true: nothing. false: onStart/onUpdate/onComplete/onReverseComplete and .call() fire, .call() in both directions. Defaults: progress, time, totalTime fire; seek does not.
U3: SETTLED. Plain Node import of gsap, ScrollTrigger and Flip does not throw, nor does registerPlugin; ScrollTrigger.create and Flip.getState throw without a window. Importing before the DOM globals exist leaves CSSPlugin inactive until registered again.
U4: PARTLY SETTLED (jsdom only). Tweens on another window's element render, using the global window's getComputedStyle and rAF; unscoped selectors resolve in the global document. ScrollTrigger captures the global window (source). Real iframe not tested.
H1: FOR, with conditions. U1/U2 hold and per-frame cost is far inside 16 ms (100 elements, 4 properties: 0.69 ms in jsdom). Conditions: flush after creation, explicit suppressEvents, totalProgress for repeats, no NaN, no relative or random values if rebuilt.
H3: FOR on types (structural copies verified). Imports are side-effect safe in Node. Build and externalization were not tested (other researchers' area).
H4: AGAINST 'can be passed through'. Wide surface works (keyframes, stagger, eases), but innerHTML and attr:{onclick} are injection paths, string callbacks throw at render, vars are mutated (frozen config throws), bad ease/duration are silent, selectors are only scoped while the context function runs. No prototype pollution observed. 'Can be made safe' requires key filtering at every depth plus a deep copy.
H8: FOR for tween and timeline scrubbing with real gsap under jsdom. Limits: jsdom's computed transform is not a matrix, so a new tween on an element that already has an inline transform silently does nothing (or throws at CSSPlugin.js:703 for translate3d); layout values such as width 'auto' are wrong; getComputedStyle must be a global. ScrollTrigger is exercisable to a limited degree with stubbed scroll metrics (snap, scrub and pin ran); Flip only structurally (all geometry is zero). Fakes plus a browser checklist are needed for both.
H9: LIMITS FOUND. Page-global: ticker, globalTimeline, registerEffect (re-registering a name silently replaces it, which also supports H5), ScrollTrigger registry, config and listeners, Flip ids and batches. Tweens themselves are instance-local. ScrollTrigger in an iframe window is very unlikely to work (source), untested.
H2 (not asked but measured): the run-binding lifetime is workable, but 'revert() restores the element' is FALSE for two tweens on one element (either order can leave another tween's value), a reverted TIMELINE still renders when driven, and start values depend on creation time and order.
H7 (partial): captures at seekStart work only if the old nodes are captured before removal and Flip.from gets explicit targets for new nodes; Flip and scrubbed transforms on one element conflict; a superseded capture force-completes the running flip after measuring.

### Hazards

- Lazy render: a from()/fromTo() tween may not have written its start state when creation returns, and kill() does not cancel the pending write (the style lands later). Flush with progress() or use lazy:false; release with revert().
- A reverted or killed TIMELINE (host timelines, I2) still renders on progress(). The registry's release write after an end-operation revert would re-dirty the element. Null the reference before or with revert.
- revert() restores what the tween saw at ITS first render. With two tweens on one element it can wipe the other's value or resurrect a finished one. transform is shared between x, y, scale and rotation.
- Start values are captured at first render, so deep link, seek and playback can produce different pictures for to() tweens. fromTo with both ends, or one long-lived timeline per element, avoids this.
- Same-value progress() writes nothing: after Flip, another tween or host code touches the property, the scrubbed value is not re-asserted until the position changes.
- CSSPlugin caches transforms on element._gsap: external writes to style.transform (jQuery animate, CSS changes, PinnedLabelController-style code) are overwritten on the next render.
- Security: tween vars can write innerHTML and event-handler attributes. Treat vars from configuration with an allowlist; filter nested objects (attr, keyframes, startAt, css, stagger).
- GSAP mutates vars objects (top level and keyframes items). Deep copy configuration vars for every tween; frozen objects throw.
- GSAP adds a circular _gsap property to plain object targets and elements; JSON.stringify or deep copy of such an object fails or recurses.
- Selector text inside vars or host timelines resolves in the global document unless evaluated inside a context function; tweens added later to a context-made timeline are not scoped.
- overwrite:true permanently kills earlier tweens depending on render order. Force overwrite:false.
- repeat:-1 gives totalDuration 1e10; progress() covers one iteration only.
- Every paused tween stays in the global timeline until reverted or killed (about 12 kB per 10-target tween in jsdom).
- A ticker.add listener keeps GSAP's rAF loop awake forever; do not add one.
- ScrollTrigger snap moves programmatic scrolls away from the requested position (350 became 300, 650 became 1000), which breaks exact seek, navigate and deep links.
- ScrollTrigger.scroll(n) does not update progress synchronously and rounds to whole pixels (in the source's scroll setter): an 'exact' seek must report its own target position instead of reading it back from the trigger.
- ScrollTrigger keeps page-wide window/document listeners after all instances are killed; only the page-global disable() removes them, which a library must not call.
- Flip.from without targets animates the OLD detached nodes after a DOM replacement. data-flip-id auto attributes remain in the DOM. killFlipsOf ignores paused flips.
- Importing gsap before window/document exist leaves CSS tweening silently inactive.
- jsdom: a new tween on an element with an existing inline transform is silently ignored, which can make tests pass or fail for the wrong reason.

### Not tested

- All layout and paint: jsdom has no layout, so Flip geometry, absolute/scale/nested flips, width/height 'auto', and percentage transforms need a browser.
- Browser timing: every ms figure is jsdom. Style recalculation, layout and compositing costs are unmeasured.
- Real iframe behaviour (getComputedStyle across documents, Firefox display:none iframes, ticker throttling when the parent tab or frame is hidden, ScrollTrigger on an iframe scroller).
- ScrollTrigger on real scrolling: inertia and directional snapping, smooth/momentum scrolling and touch, pin in flex layouts, refresh on resize, scroll anchoring, interplay with Back/Forward scroll restoration and with RouteHistoryAdapter.
- How long ScrollTrigger's rAF activity continues after all instances are killed (only one second was sampled), and whether scroller listeners remain in a real browser.
- Flip with real visibility states: onLeave with display:none under absolute, fade swaps, spin, Flip.batch, svg elements.
- MotionPathPlugin, CustomEase and other plugins beyond ScrollTrigger and Flip; gsap.matchMedia and effects with extendTimeline under scrubbing.
- Running gsap inside Vitest's vmThreads pool, and tsdown externalization/code splitting of a dynamic import('gsap/...') (not this area).
- Prototype pollution was probed with a handful of shapes only; plugin-specific parsers were not audited.
