# Change Log

## 4.18.1 (2027-01-02)

### Fixed

- The action of an event action has the `id` of the configuration. It was empty, so that developer tools could not find its place in the source.

- The metadata of `createElement` says that its `template` is a jQuery object.

## 4.18.0 (2027-01-02)

### Added

- **Richer expressions.** A condition of `when` can calculate and join texts: `$globaldata.points + 1 > $globaldata.best`. The operators are `+`, `-`, `*`, `/`, `%`, `**` and `~` (joins texts), with a space on both sides, since those characters can also be in a property chain. A text can also be written as in JSON, `"a' b"`, so that any text can be in an expression. A condition that worked before means the same.

- The operation `evaluate` puts the values of expressions in the operation data: `{"expressions": {"next": "$globaldata.points + 1"}}`. `eligius/lint` checks them as it checks those of `when`.

- `eligius/metadata` exports the parser of these expressions, for tools that check or write a configuration: `parseExpression` gives the tree, in which every operand has its `position`, and `findExpressionChains` the property chains in it. An expression that does not parse throws an `ExpressionError`, which has the `code` (`operand` or `syntax`), the `problem` without the name of the operation, and the `position`.

- `eligius/metadata` exports `findForbiddenProperty`: the name in a property chain that the engine refuses to read.

### Fixed

- The metadata of `setElementText` says that the text can be a number or a boolean, as the operation does.

- `eligius/lint`: a condition that does not parse and that has the words "unknown operand" in a text is `E130`, not `E131`.

## 4.17.0 (2027-01-02)

### Added

- The metadata of operations and controllers says more about numbers and elements, for tools that check a configuration. `number`: the unit of every number (`milliseconds`, `seconds`, `pixels`, `timestamp` or `none`), its limits, and what Eligius does outside them. `element`: the kind of element that is needed, as a selector, such as `form` for `getFormData`, and whether another one throws or does nothing.

## 4.16.0 (2027-01-01)

### Added

- The metadata of an operation or controller says what is in an object or a list, when Eligius knows it: `shape`, for tools that check a configuration. `getElementDimensions` leaves `{width, height}`, a rule of `validateForm` has `required`, `minLength`, `maxLength`, `pattern` and `email`, and the vars of a `tween` have timing settings of a certain type next to any property to animate.

- `eligius/metadata` exports `findTweenProblems`: what a `tween` refuses in its `from` and `to`, as `eligius/lint` reports it. And `findDataTargetProblem`: whether `setData` can write a target.

## 4.15.0 (2027-01-01)

### Changed

- `validateForm`: a field that is left empty only has to pass `required`, as in HTML. Before, the other rules also applied to it, so an email address could not be optional. An empty choice in a `<select multiple>` counts as empty too. Fields that a browser does not validate (disabled, read-only and hidden ones) are skipped. **A form that relied on `minLength`, `email` or `pattern` to refuse an empty field needs `required: true`.**

- `setFormValue` with a value that is not a boolean chooses by value among radio buttons and checkboxes: the ones with that `value` are checked and the others are not. Before, it overwrote the `value` of every button.

- `eligius/lint`: a `setData` write to the run context (`$scope.action`, `rootAction`, `automatic`, `bySeek`, `runId`, `services`) is the error `E161`, since the operation refuses it. It was the warning `W160`.

- An entry of `timelines`, `actions`, `initActions`, `eventActions`, `timelineActions` or a list of operations that is not an object is refused with its path (`Invalid configuration at timelines[0]: expected an object, got null.`) instead of a `TypeError`.

### Added

- When a browser pauses the media of a timeline by itself (the controls of the system, a headset, another app), the engine pauses too. When the media fails to play on, the engine pauses and reports it through the event `error`, with the `actionId` `playback`. A position source of your own can do the same with the optional `onInterrupted`.

- `eligius/metadata` exports `findClosestNames`, `RESOLVING_FIELDS` (the fields in which an operation resolves a property chain), `isPropertyChain`, `splitShortcuts` and `findInvalidKeyName`, for tools that check a configuration by the rules of the engine.

### Fixed

- Leaving a timeline while its actions are still starting or ending: the end operations run once, the actions of a position that is no longer current do not start, a seek during a slow switch is kept, and a navigation during a switch keeps playing.

- `ProgressbarController` follows the position when playback is paused, sought or stopped, and shows the full width at the end.

- `LottieController` with `freeze` plays all frames up to the frozen one.

- A `CanvasController` that is detached while it loads its renderer is not reported as an error.

- The amounts of `getElementDimensions` may have decimals: `*0.5` was read as `*0`.

- `createElement` writes the text 0.

- The addresses of `routeHistory` are right on a page with a `<base>` element.

- `eligius/lint` applies no rule of a built-in operation to a name in `customOperations`, and gives the whole path of an error under a key such as `data-src`.

- `ConfigurationFactory.getConfiguration(callback)` returns the configuration with the changes of the callback, and accepts a callback that returns nothing.

## 4.14.0 (2026-12-31)

### Added

- `services.messageObserver` lets a developer tool watch the messages between presentations: `messageSent` for one that goes out, and `messageDropped`, with the reason, for one that does not go out or that arrives and does not fit. Eligius DevTools uses it. See *Developer tools* in the README.

- An event action on `message` gets the sender after the arguments of the message: an anonymous text that is the same for every message of one engine. A server that passes messages on can put its own in the `from` of the envelope.

- `eligius/messages`, for a server that passes messages on: `readMessageEnvelope` compares what arrives with the declarations, by the rules of the engine and without a DOM.

## 4.13.0 (2026-12-31)

### Added

- Presentations can exchange messages. The configuration names a channel and declares the messages (`messages`), the operation `sendMessage` sends one, and an event action on the event `message`, with the name of the message as its topic, runs when one arrives in another window, tab or frame of the same browser. A message declared as `kept` also reaches a presentation that opens later. `EngineFactory` has the option `messages` for another transport (`IMessageTransport`), such as a server that connects several devices, or `false` for no channel. Controllers and operations of your own send with `services.sendMessage`. See *Messages between presentations* in the README.

- The operation `setElementText` replaces the content of an element by a plain text. HTML in it is shown as it is written, so use it for a text that comes from outside, such as a form field or a message.

- `eligius/lint` checks messages: a name that is not declared (`E350`), arguments that do not fit (`E351`), and an event action that no message starts (`W352`).

## 4.12.0 (2026-12-30)

### Changed

- `destroy()` no longer waits for start operations that are still running, such as a long `wait` or `animate`. It runs the end operations at once, and the operations after the one that was running never run, also not in an action that was started from there. An `init()` that waits for an init action then always rejects because the engine was destroyed, not with the error of the operation that was cut short.

## 4.11.0 (2026-12-30)

### Changed

- `createElement` leaves out an attribute only when its value is `undefined` or `null`. An empty text and 0 are written: `alt=""`, `tabindex="0"`. `false` removes a boolean attribute such as `disabled`, and is written as `false` for `aria-*`.

- A date without a time (`2024-01-05`) is midnight on the clock of the visitor, in `formatDate` and `compareDate`, like a date with a time already was. West of UTC it was shown as the day before.

- `switchTimeline(uri, 0)` goes to 0. Before, a position of 0 was the same as none, and a scroll timeline stayed where its element was scrolled to. Leave the position out for that. A navigation to a route at 0 also scrolls back now.

- `clearStorage` throws for a `storageType` that is not `local` or `session`, like `saveToStorage` and `loadFromStorage`. Before, it cleared local storage.

- A video that seeks from an `end` callback plays on from there.

- `SubtitleImporter` counts the frames of a timecode (`HH:MM:SS:FF`), at 25 frames a second. Give another frame rate to its constructor.

### Fixed

- A callback that seeks, pauses or restarts a `raf` or `video` timeline at its end is no longer undone by the end of the timeline or by its loop.

- `pause()` and `stop()` cancel a `start()` that still waits for `init()`.

- A controller that is added to several elements: each element keeps a list of its own, a second controller no longer overwrites or duplicates the lists, `removeControllerFromElement` takes the controller away from all of them, and it is detached once, when its last element goes.

- `setData` takes an index at the end of a target (`$scope.variables.items[0]`).

- `animateWithClass` waits for the longest of several animations. With `includeDescendants` it no longer waits forever when nothing animates, or when an animation is cut short.

- `eligius/lint` no longer compares a `json:`, `config:` or `template:` placeholder with the names and values that are allowed, and reports nothing about a `json:` value it does not know. It used to reject `actions: 'json:shared'` without the `json` option.

- A locale file that is itself a `$ref` is followed.

- The schema says that `modifier` of `getElementDimensions` is a text.

### Added

- `eligius/metadata` exports `PARAMETER_JSON_TYPES` (the JSON type of each parameter type), `findFlowControlProblems`, and `findLanguage`, which finds the available language for `en` or `en-GB`.

## 4.10.1 (2026-12-30)

### Fixed

- Captions that are shown from the start (`showCaptions`) show in one language only. With more than one entry in `tracks`, Chrome turned them all on when the video loaded.

## 4.10.0 (2026-12-30)

### Breaking

- `IEngineServices` has a new required member, `prefersReducedMotion()`. Hand-written services objects (test doubles, scopes built by hand) must implement it; `createUnavailableServices()` and `createDefaultScope()` supply one that answers `false`. The operation `animate` now needs the services on its scope.

- `CaptionsToggleController` is a new built-in controller name. `EligiusResourceImporter` rejects everything registered under it unless `override: true` is passed, which makes the built-in controller unavailable. `createImporter` has no built-ins and is not affected.

### Changed

- `setFocus` leaves the focus where it is when a seek starts or ends the action it is in, so a visitor who drags a scrubber keeps the focus on it. Playback, a navigation to a route, a timeline change and user input move the focus, as before. It also logs a warning when the element does not take the focus.

### Added

- The `EngineFactory` option `motion` (`'system'`, `'full'` or `'reduced'`) says what happens for a visitor who asked their system for reduced motion. The default is `'full'`: nothing changes for a presentation that does not set it. With reduced motion `animate` shows its end state at once, and in a `tween` or a choreography every step that moves, grows or turns something jumps to its end when it starts. Delays, keyframes and staggers keep their times, and fades and colours play as usual. README "Reduced motion" has the rules.

- `keepMotion` on `tween` and `runChoreography` plays the motion for everyone, for motion that is the content.

- `services.prefersReducedMotion()` lets controllers, renderers and custom operations follow the option, and `reducedMotion` in the context of a choreography's `build` lets it return a calmer animation.

- Captions for videos: `tracks` in the settings of `VideoPositionSource` names WebVTT files, one per language. The file for the engine's language is used, also after `language-change`. They are hidden until switched on, or shown from the start with `showCaptions`.

- `CaptionsToggleController` makes a button switch the captions on and off. The events behind it are `captions-toggle-request`, `captions-change` and the request `captions-state-request`; a position source of your own takes part through `ICaptionSource`.

- `preventScroll` on `setFocus` keeps the page where it is.

- `bySeek` on the operation scope (and on `IActionRunContext`) tells an operation that a seek started the run.

## 4.9.1 (2026-12-28)

### Fixed

- Key bindings work while an `<input type="range">` in the engine root has the focus, for example after dragging the slider of a `ScrubberController`. Space plays and pauses, and the keys of a `KeyboardController` run their actions; both used to do nothing until the user clicked somewhere else. The slider keeps the keys that move it, with or without a modifier: the arrow keys, Home, End, Page Up and Page Down. All other form fields keep every key, as before.

- `KeyboardStepSource` no longer takes the arrow keys, Home and End from a focused `<input type="range">` that has no `ScrubberController`. They move the slider and do not step the timeline.

## 4.9.0 (2026-12-28)

Built-in controls for a player, so programs no longer need to bring their own. README "Player controls" has the rules.

### Breaking

- `PlayToggleController`, `ScrubberController`, `PositionTextController`, `CssParameterController` and `LanguageController` are new built-in controller names. `EligiusResourceImporter` rejects everything registered under one of them (`operations`, `functions`, `controllers`, `templates`, `json`) unless `override: true` is passed, which makes the built-in controller unavailable. A renderer or choreography with one of these names must be renamed. `createImporter` has no built-ins and is not affected.

### Added

- `PlayToggleController` (`playTranslationKey`, `pauseTranslationKey`, `replayTranslationKey`, all optional) makes one or more buttons play and pause. It shows `playing`, `paused` or `ended` in `data-state`, and what a click does in `aria-label`, which follows `language-change`. At the end a click plays from the start. A program that binds the space key as well toggles once per press.

- `ScrubberController` (`translationKey`, `step`, `pageStep`, all optional) makes an `<input type="range">` show the position and seek, by dragging, touch and keys. A playing timeline pauses during a drag and goes on afterwards. While one seek runs only the newest position waits, and a seek that fails or is overtaken does not block the slider. It sets `aria-valuetext` and the CSS variable `--progress` (0 to 1).

- `PositionTextController` (`format`, `translationKey`, both optional) writes the position, and the duration if you like, as text: `1:05`, `65.3 s`, `1:05 / 2:30`.

- `CssParameterController` (`target`) registers its element as a parameter target, so `setParameter` and `animateParameter` write CSS variables on it: the parameter `hare` becomes `--hare`.

- `LanguageController` (no settings) makes the buttons in its element choose the language: `<button value="nl-NL">`. The button of the current language has `aria-current="true"`.

- The `EngineFactory` option `languagePreference` (`true`, or `{parameter, storageKey}`, default off) starts the engine in the language of the address (`?lang=nl`), else in the stored one, else in the configured one, and writes every later choice back. The first labels are already in that language. It sets no `lang` attribute; that of the page stays with the host. README "The visitor's language" has the rules.

- `ILocaleManagerOptions.locale` lets a `LocaleManager` start in another language than its fallback `defaultLocale`.

- The eventbus request `timeline-play-state-request` answers `'playing'`, `'paused'`, `'stopped'` or `'ended'`, so a control that is attached during playback can show the right state.

## 4.8.0

### Added

- `services.operationObserver` lets a developer tool watch every operation of an engine: `beforeOperation`, `afterOperation` and `operationFailed` get the action, the phase, the operation with its index, and the live operation data. `run.caller` links the operations of a called action to the `startAction` or `endAction` that started them. It is `undefined` by default, and then nothing is reported or copied. An error in an observer is logged and does not stop the presentation.

- `EngineFactory.createEngine` hands every new engine, with its eventbus, services, locale manager and configuration, to `window.__ELIGIUS_DEVTOOLS_HOOK__` when a developer tool put a hook there. This happens before `engine.init()`. Without a hook nothing is registered.

- `eligius` and `eligius/runtime` export the types `IDevtoolsHook`, `IDevtoolsEngine`, `IOperationObserver`, `IOperationExecution`, `IOperationRun` and `IOperationRunCaller`.

## 4.7.1

### Fixed

- A `setParameter` in an action that starts where an `animateParameter` of the same parameter ends keeps its value. One display frame later the ended ramp used to write its final value over it, during playback and after a seek out of the ramp in either direction. A `setParameter` in the end operations of the ramp's own action keeps its value too. A value set while the ramp still runs is replaced as before: the ramp's final value is written when it ends.

- `KeyboardStepSource` reports its position when it starts, like the other position sources. The actions at the start of a keyboard timeline now start with `engine.start()`, also after a `stop()`, and no longer wait for the first key press. Resuming after a pause starts or ends nothing again. The first key press after a start is now a step like every other: actions that start and end inside it run, where they used to be skipped. A host that seeks to `engine.position` on `start` to work around this can keep doing so: no action starts twice.

## 4.7.0

### Breaking

- `ITimelineAction` has a new required member, `addRunCleanup(runId, cleanup)`. Hand-written timeline actions (test doubles) must implement it; `TimelineAction` does.
- `IEngineServices` has two new required members, `getPosition()` and `onDispose(callback)`. Hand-written services objects (test doubles, scopes built by hand) must implement them; `createUnavailableServices()` and `createDefaultScope()` supply throwing ones.
- `tween`, `loadGsap` and `runChoreography` are new built-in operation names. `EligiusResourceImporter` rejects everything registered under one of them (`operations`, `functions`, `controllers`, `templates`, `json`) unless `override: true` is passed, which makes the built-in operation unavailable. A renderer with one of these names must be renamed. `createImporter` has no built-ins and is not affected.

### Added

- The operation `tween` animates the selected elements with GSAP, driven by the timeline position, so pausing, seeking in either direction and looping show the right picture. It works in the start operations of a timeline action. `from`, `to` or both hold GSAP vars as plain data; without a `duration` the tween fills its action. The elements get their own style back when the action ends, before its end operations. Only one tween at a time writes a property of an element: the one whose action starts first is shown and the conflict is reported. GSAP is imported on first use, and the operation never waits for it.

- The operation `loadGsap` imports GSAP and waits for it. In an init action it makes sure that the tweens of a deep link are there as soon as their actions start. When GSAP cannot be loaded, the error is reported and the operation still completes, so `engine.init()` succeeds and the presentation plays without its tweens.

- `eligius/lint` checks the `tween` operation: `E340` for a `tween` outside the start operations of a timeline action, `E341` for each GSAP var in `from` or `to` that is certainly refused (a callback, `paused`, a random value, a negative duration, a timing key in `from` next to a `to`, a missing `duration` in an action without an end), with the path down to the key, and `E342` for a `tween` with neither `from` nor `to`. A property chain is never checked.

- `TimelineAction.addRunCleanup(runId, cleanup)` registers a function that undoes what one run of a timeline action set up. It is called once, synchronously, inside `end()`: right after `active` becomes false and before the end operations, so it has run when `end()` returns, also when the end operations are asynchronous or wait for start operations that are still running. The cleanups of a run are called in reverse registration order. A cleanup for a run that is already over (another `runId`, or an action that is not active) runs at once, so a start operation that waited for something can register with the `runId` of its scope without checking. The returned function removes a cleanup that has not run. A cleanup that throws is logged with `console.error`; the others and the end operations still run.

- `services.getPosition()` returns the engine's position at the moment of the call, so an operation or controller can draw its first picture without waiting for a frame.

- `services.onDispose(callback)` registers a function that is called once when the engine's services are disposed (after the engine was destroyed, or when creating it failed), and returns a function that removes it. The callbacks run in registration order, before the parameter registry is disposed. One that throws is logged with `console.error`, and the others still run.

- Operation `runChoreography` (`choreography`, `options`) for the start operations of a timeline action: it builds the GSAP animation of a registered choreography for the selected elements and shows it at the timeline position, with the same timing, lifetime and loading behaviour as `tween`. Property chains in `options` are resolved, and `build` gets a frozen copy. Callbacks never fire, and `clearProps`, `repeatRefresh` and `.addPause()` have no effect. A tween or timeline that `build` creates but leaves out of the animation it returns is an error, because it would run on GSAP's own clock. When the action ends, or when `build` throws, the elements get exactly the inline styles and attributes back that the animation changed. While a choreography is shown, no `tween` or other choreography writes the selected elements or anything inside them: the one of the action with the earlier start goes first, and the conflict is reported.

- GSAP timelines written in host code can be registered by name: `new EligiusResourceImporter({choreographies: {ChartIntro}})` or `createImporter({choreographies: {ChartIntro}})`. A choreography is a class with a `build(context)` method that returns a GSAP tween or timeline. Names are unique across all registration maps, and `override` never applies: a choreography cannot replace a built-in. `getChoreographyNames()` on both importers (optional on `IResourceImporter`) lists them, and a choreography named as an operation or timeline provider `systemName` is rejected with a message that says where it belongs. `eligius` and `eligius/runtime` export the types `IChoreography`, `IChoreographyContext`, `TChoreographyClass`, `IGsapAnimation`, `IGsapTimeline`, `IGsapContext`, `IGsapCore`, `TGsapVars`, `TGsapTarget`, `TGsapPosition` and `TGsapTimelineChild`; none of them needs the `gsap` package.

- `eligius/lint` checks `runChoreography`. With the new option `customChoreographies`, the names the host registers under `choreographies`, a literal `choreography` outside that list is `E321`, with the closest name as a suggestion; without the option the names are not checked. A declared choreography named as an operation or timeline provider `systemName` gets the runtime's message as `E001`. `E340` now also reports a `runChoreography` outside the start operations of a timeline action.

- After a `language-change`, every `tween` and choreography that is shown is built again in the next display frame, when the labels have their new text. So a width measured from a text, and an animated element inside a translated text, are right again at once, also while the engine is paused.

- Engine events `jumpStart(jump)` and `jumpEnd(jump, completed)` bracket every `seek()`, every `navigate()` and every timeline switch. Every `jumpStart` is followed by exactly one `jumpEnd` with the same frozen `IJump` (`id`, `kind` `'seek' | 'navigate' | 'switch'`, `fromTimelineUri`, `fromPosition`, `toTimelineUri`, `toPosition`, `routeName`), unless the engine is destroyed first. Playback, `pause()`, `stop()` and loop wraps are not jumps. The events are not forwarded to the eventbus.
  - On the current timeline (a seek, a navigation to one of its routes, also to the current route, which emits no `routeChange`): `jumpStart` comes directly before `seekStart`, when no action has been ended or started yet, so host code can record the layout there. `jumpEnd` comes after `time` with `completed` `true`, or with `false` when the jump was superseded, stopped, cut off by a timeline switch, or its source failed to seek.
  - To another timeline (`switchTimeline()`, `request-timeline-uri`, a keyboard timeline switch: kind `'switch'`; a navigation to a route on another timeline: kind `'navigate'` with the route name): `jumpStart` comes once the new timeline's source has initialised and the route is known to be reachable, directly before the current timeline's source is deactivated and its actions are ended. `jumpEnd` comes with `true` after `timelineChange` and `routeChange`, when the new timeline's actions have been started and before its source is activated. It comes with `false` when the new source failed to seek, or when a `seek()`, `navigate()` or `stop()` was called while the old timeline's end operations were still running. A switch to the current timeline, and one that fails before it leaves the current timeline, emit neither event.
  - A jump does not wait for end operations that a superseded jump left running, so its `jumpEnd` can come before they have finished.

- The package now contains recipes: source files to copy into a project, in `src/recipes`. The first one is `src/recipes/gsap/flip-jumps.ts`, which morphs the layout across navigations with GSAP's Flip plugin. `createFlipJumps({Flip, selector, kinds, vars}).connect(engine)` records the elements marked with `data-flip-id` inside the engine root at `jumpStart` and starts `Flip.from` in the first display frame after `jumpEnd`, so a menu click, a deep link, Back, Forward and a timeline switch move and resize those elements instead of snapping. `kinds` defaults to `['navigate', 'switch']`; add `'seek'` to morph plain seeks too. Quick clicks give one flip from the first picture to the last layout, a jump that does not complete gives none, and the function `connect` returns (also run when the engine is destroyed) finishes a running flip and removes every listener. The file imports nothing: Flip is passed in, so GSAP stays optional.
  - After a flip, also one that is finished early, the elements have the inline styles they would have without it. Flip by itself loses `!important`, turns a `translate`, `rotate` or `scale` (also from a class) into an inline `transform` that stays, and puts back the opacity a tween has changed meanwhile.
  - `createFlipJumps(...).finish()` finishes the flips that run at that moment. Call it on `language-change` when tweens or choreographies measure flipped elements: they are built again in the next frame, and would measure a half-animated size.
  - In a flex or grid layout pass `absolute: true` or `scale: true` in `vars`, or the elements push each other away while their sizes animate.
  - `createFlipJumps(...).operations` holds two host operations for the `operations` of the resource importer. `captureFlipState` (`selector`, default `[data-flip-id]`, inside `selectedElement`) and `playFlip` (`duration`, `ease`) morph what the synchronous operations between them change. During a jump of a connected engine they do nothing, so an action that a seek enters again snaps. They are not built-in operations: declare them as `customOperations` for the fluent API and the linter.

- [GSAP](https://gsap.com) (`gsap` `^3.15.1`) is an optional peer dependency. It is never bundled, and no entry imports it when it is loaded. GSAP has its own licence, which is not an open source licence: https://gsap.com/standard-license.

- Position sources can have an optional method `setRoutePositions(positions)` (`IPositionSource`). The engine calls it with the positions of the timeline's routes, each time a timeline becomes the current one. Existing sources need no change.

### Fixed

- Display frames (`engine.onFrame`, `services.onFrame`) no longer freeze while a navigation waits. Frames used to be held from the call of `seek()` or `navigate()` until the command had settled. So while a route's video loaded, or its `play()` had not resolved, `animateParameter`, `CanvasController` and every other frame subscriber stopped, although the old timeline still played. Frames are now held only while the position moves: from `seekStart` until the seek has settled, and from the deactivation of the old timeline until `timelineChange`. A command that waits in the transport queue, a source that initialises and a source that activates hold nothing. The `'seek'` and `'switch'` frames are delivered before a slow activation resolves, and `'start'` follows. After a natural end, frames requested while a navigation waits keep showing the duration.

Still held on purpose: a seek whose source needs time (a video until `seeked`) or whose end operations are slow, a switch once the old timeline is deactivated, and the time after a seek was superseded when its source had already moved, until the command that superseded it commits a position, stops the timeline or settles. No engine event changed its order, and `navigationPending` and `pushNavigationPending` count as before. README "Frame clock and action progress" has the table.

- A webpack build no longer fails when lottie-web is not installed. The import is inside a `try` block now, which webpack takes for an optional dependency (it gives a warning). The import of GSAP is written in the same way.

- A `seek()` whose end operations are still running when a timeline switch starts no longer holds the display frames of the new timeline until those operations have finished.

- `eligius/lint` no longer reports a missing property (`E111`, `W111`, `W110`) for an operation whose whole `operationData` is a `json:` or `config:` placeholder.

- A `seek()` that a timeline switch cuts off no longer emits `seekComplete` and `time` for the reset position. That happened when the end operations of the seek finished while the switch was still waiting for other end operations, or after a second switch had come back to the timeline.

- `stop()` also goes back to 0 when the timeline is not playing. After a `seek()` or `navigate()` on a timeline that had never played, or had ended, `stop()` ended the actions but left the position where it was, and the next `start()` played from there. `BasePositionSource.deactivate()` now resets the position of an inactive source too, and `VideoPositionSource` also rewinds the video. The same reset applies when a switch leaves such a timeline.

- `ScrollPositionSource` reports exactly the position of a route when the scroller rests within one pixel of it. Browsers round the offset of a CSS scroll snap to whole pixels, so a snap to a route could end just before it (2.1986 s for a route at 2.2 s): the route was not the current one, and an action that starts there had not started.

## 4.6.1

### Fixed

- A forward jump over a whole action and into a later one on the same element (add a class on start, remove it on end, at 10-30 and again at 53-62, jumped from 2 to 56) no longer leaves the later action undone. With asynchronous operations, which includes every `startAction` and `endAction`, the end of the skipped action ran after the start of the later one. The starts and ends that one update skips now run in position order, and a start waits until the end operations before it have finished.

### Changed

- When a forward jump skips an action that overlaps a later one, its end now runs after the start of that later action, as in normal playback; it used to run right after its own start.
- A skipped action whose start or end operations take time holds up the later starts of that jump, if it has end operations. `IEligiusEngineOptions.maxCatchUp` still skips such actions altogether.

### Added

- `ITimelineAction.running` (optional; `TimelineAction` implements it): whether start or end operations of the action are still running.

## 4.6.0

A navigation can start playback, and a route menu can use your own markup. README "Routes and deep links" and "Route menu" have the rules. Nothing needs to be migrated.

### Added

- `INavigateOptions.play` (default `false`), for `engine.navigate(name, {play: true})` and `services.navigateToRoute(name, {play: true})`: the engine plays from the route whatever the play state was (stopped, paused or ended), on the same or another timeline. It emits `start` (eventbus `timeline-play`) when the engine was not playing. A `pause()` or `stop()` called after `navigate()` still wins, a blocked activation (`NotAllowedError`) rejects after the route was reached, and deep links, Back and Forward never pass it.
- `navigateToRoute` operation: optional `play`.
- `NavigationController`: optional `play`, `itemTemplate` and `currentClass` (default `current-menu-item`), in that order in the metadata and in `configurationKeys`.
- `NavigationController` uses existing markup: when the selected element has descendants with `data-route="<route name>"`, it renders nothing and makes those elements the menu items, with the text in their `data-route-label` slots. Detach restores them.
- `NavigationController` `itemTemplate`: the HTML of one menu item, copied per menu route, with `data-route-link`, `data-route-label` and `data-route-index`.

### Changed

- A `NavigationController` whose selected element already contained elements with a `data-route` attribute used to append its list next to them; it now uses those elements, and an unknown route name in one fails the attach. Without that attribute the menu is what it was.
- `addControllerToElement` with a `NavigationController`, and `navigateToRoute`, now read and erase the operation data keys listed above.

## 4.5.0

This minor release breaks the public API on purpose: Eligian is its only consumer. It adds routes: named places in a linear presentation, deep links (`page.html#/chapter-2`) and browser Back and Forward between them. README "Routes and deep links" has the rules, and `specs/009-routing/` the design.

### Breaking

- `IEligiusEngine` has five new required members, `routes`, `currentRoute`, `navigationPending`, `pushNavigationPending` and `navigate(name, options?)`, and `EngineEvents` a new `routeChange` event. A custom engine class registered through `createImporter({engines})` or an importer, and hand-written engine test doubles, must implement them; `EligiusEngine` does.
- `IEngineServices` has four new required members, `getRoutes()`, `getCurrentRoute()`, `getRouteHref(name)` and `navigateToRoute(name, options?)`. Hand-written services objects (test doubles, scopes built by hand) must implement them; `createUnavailableServices()` and `createDefaultScope()` supply throwing ones.
- `navigateToRoute` is a new built-in operation name. A host operation registered under that name through `EligiusResourceImporter` is now rejected; rename it, or register it with `override: true`.
- `timelineFlow` (in `IEngineConfiguration` and `IResolvedEngineConfiguration`) and the `ITimelineFlow` type are removed. They were an empty placeholder that nothing read. Delete the property: the JSON schema now rejects the key, and `ConfigurationResolver` ignores it.
- The `command` argument of the `engine-command-error` eventbus event can now be `'navigate'`: the engine services broadcast it when a navigation started by `services.navigateToRoute` (and so by the `navigateToRoute` operation) rejects. A listener that switches over `command` must handle the new value.
- `IResolvedRoute` has a new required member `menu` (see Added, route menu fields). Hand-written resolved routes (engine and services test doubles) must set it; `ConfigurationResolver` does.
- `NavigationController` renders its menu from the engine's routes (`services.getRoutes()`, every route whose `menu` is not `false`, in route order) instead of a navigation json. Its operation data is only `selectedElement`; the `json` input, `autoNext` and its `configurationKeys` entry `json` are removed. Each anchor has the href `services.getRouteHref(name)` (the `routeHistory` prefix plus the name, `#/<route name>` by default) and the route's `label` or name as text (a `translationKey` is translated through an internal `LabelController` instead); the anchor of the current route has `aria-current="page"` and the class `current-menu-item`, read from `services.getCurrentRoute()` again on every `timeline-route-change` (the event's route name is ignored, so a stale event or another engine's on a shared eventbus cannot move it); a plain primary click calls `services.navigateToRoute(name)` (history `push`), a click with Ctrl, Cmd, Shift, Alt or another button is left to the browser (open in a new tab), and a navigation that throws is reported through `eventbus.reportError` (source `'NavigationController'`). It no longer reads the global `window.location` hash, no longer listens to `navigate-to-video-url`, `highlight-navigation`, `request-current-navigation`, `video-complete`, `timeline-complete` or `timeline-current-timeline-change`, and no longer broadcasts `request-timeline-uri`, `request-video-url`, `request-video-cleanup` or `push-history-state`. Anchors no longer get an `id` (`nav_<videoUrlIndex>`), and the public `navigation`, `navLookup`, `navVidIdLookup`, `ctrlLookup`, `activeNavigationPoint`, `labelControllers`, `eventbus`, `services` and `container` properties are gone.
- `RoutingController` and `IRoutingControllerOperationData` are removed, and `RoutingController` is no longer a built-in controller name: a `getControllerInstance` with `systemName: 'RoutingController'` now throws that no controller is registered under that name (and the name is gone from the editor hints of its `systemName`), and `EligiusResourceImporter` now accepts a host controller registered under that name without `override`. Routes, `IEngineFactoryOptions.routeHistory` (`RouteHistoryAdapter`) and `NavigationController` replace it.
- `RequestVideoUriInterceptor` (exported from `eligius` and `eligius/runtime`) is removed, and `EngineFactory` no longer registers it on `request-timeline-uri`. With it the `before-request-timeline-uri` eventbus event and its `BeforeRequestTimelineUriEvent` type are removed: nothing broadcasts it any more, and it is gone from `EventMap`, `EventName` and the generated event metadata. `request-timeline-uri` itself is unchanged.
- Nine legacy eventbus events are removed, with their event types: `request-video-url` (`RequestVideoUrlEvent`), `before-request-video-url` (`BeforeRequestVideoUrlEvent`), `navigate-to-video-url` (`NavigateToVideoUrlEvent`), `video-complete` (`VideoCompleteEvent`), `request-video-cleanup` (`RequestVideoCleanupEvent`), `request-current-video-position` (`RequestCurrentVideoPositionEvent`), `push-history-state` (`PushHistoryStateEvent`), `request-current-navigation` (`RequestCurrentNavigationEvent`) and `highlight-navigation` (`HighlightNavigationEvent`). The first six were deprecated, and since `RoutingController` and the navigation json of `NavigationController` are gone nothing in eligius broadcasts or listens to any of them. They are gone from `EventMap`, `EventName` and the generated event metadata, so an event action, `on`, `broadcast` or `request` that names one no longer type-checks.
- `setData` refuses to write the run context of the scope: a `$scope.action`, `$scope.rootAction`, `$scope.automatic`, `$scope.runId` or `$scope.services` target throws `setData: cannot write '<target>': the run context (...) is read-only. Use $scope.variables.<name> for your own value.` (Before, the outer scope took the value, so a configuration could turn a playback navigation into a push, and a `when` or `forEach` block failed with a getter-only `TypeError`.) `eligius/lint` reports these targets as `W160`, like the other scope fields the engine needs.

### Migration

| Change | Affected | Migration |
|---|---|---|
| `timelineFlow` and `ITimelineFlow` removed | configurations and generators that write `timelineFlow` (also `timelineFlow: undefined` in a typed `IEngineConfiguration` literal) | Delete the property. |
| `IEligiusEngine` gains `routes`, `currentRoute`, `navigationPending`, `pushNavigationPending` and `navigate`; `EngineEvents` gains `routeChange` | custom engine classes and hand-written engine doubles | Implement them; `EligiusEngine` does. A double can use `routes: []`, `currentRoute: undefined`, `navigationPending: false`, `pushNavigationPending: false` and a `navigate` that resolves. |
| `IEngineServices` gains `getRoutes`, `getCurrentRoute`, `getRouteHref` and `navigateToRoute` | hand-written services objects (test doubles, scopes built by hand) | Add them; `createUnavailableServices()` and `createDefaultScope()` supply throwing ones. |
| New built-in operation name `navigateToRoute` | a host operation registered under that name with `EligiusResourceImporter` | Rename it, or register it with `override: true`. |
| `setData` refuses `$scope.action`, `$scope.rootAction`, `$scope.automatic`, `$scope.runId` and `$scope.services` | configurations that write one of them with `setData` | Write your own value to `$scope.variables.<name>` instead. |
| `engine-command-error` `command` may be `'navigate'` | listeners that switch over `command` | Handle the new value. |
| `IResolvedRoute` gains a required `menu` | hand-written `IResolvedRoute` objects (test doubles for `engine.routes` or `services.getRoutes()`) | Add `menu: true`. |
| `RoutingController` removed | configurations that attach a `RoutingController`; code that imports it or `IRoutingControllerOperationData` | Declare `routes` and create the engine with `routeHistory: true` (URLs become `#/<route name>`, without seconds); drop the controller and the navigation json that fed it. |
| `RequestVideoUriInterceptor` and `before-request-timeline-uri` removed | listeners and event actions on `before-request-timeline-uri`; code that registers the interceptor | Listen to `timeline-current-timeline-change` (after a switch) or `timeline-route-change` instead. A host that needs a hook before a switch can register its own interceptor on `request-timeline-uri` with `eventbus.registerInterceptor`. |
| `NavigationController` builds its menu from routes; `json` and `autoNext` removed | configurations that attach a `NavigationController` with navigation json | Declare a route per menu entry in `routes` (`label` or `translationKey` for its text, `menu: false` to hide it) and drop the `json` (and the `loadJson` that only fed it). `autoNext` has no replacement: drop it. |
| Legacy video-url and navigation events removed (`request-video-url`, `before-request-video-url`, `navigate-to-video-url`, `video-complete`, `request-video-cleanup`, `request-current-video-position`, `push-history-state`, `request-current-navigation`, `highlight-navigation`) | event actions, listeners, broadcasts and requests that name them; code that imports their event types | Drop them. For a place in the presentation, declare `routes` and use `navigateToRoute` or `engine.navigate`; to react to it, listen to `timeline-route-change`; to switch timelines, `request-timeline-uri`; for history, `routeHistory: true`. |

Unchanged on purpose: `seek()`, `switchTimeline()` and `request-timeline-uri` behave as before (they now also report a `routeChange` when the route changes).

### Added

- `routes` in `IEngineConfiguration`: named places in a linear presentation. A route has a `name` and a `timelineUri`, and either an `action` (it lies at the start of the timeline action with that name on that timeline, recommended) or a `position` in seconds (fallback). `ConfigurationResolver` resolves them into `IResolvedEngineConfiguration.routes`, frozen `IResolvedRoute` objects (`name`, `timelineUri`, absolute `position`) in declaration order, and an empty array without routes. Types `IRouteConfigurationBase`, `IActionRouteConfiguration`, `IPositionRouteConfiguration`, `TRouteConfiguration` and `IResolvedRoute` are exported from `eligius`, `eligius/runtime`, `eligius/lint` and `eligius/configuration-api`. The routes are in the generated JSON schema.
- Route validation. `ConfigurationResolver` (and so `createEngine` and `lintConfiguration`, as `E001` with the JSON path) rejects, before placeholders are resolved: a `routes` value that is not an array (the list cannot be a `json:` or `config:` placeholder), a route that is not an object, and a route name that does not match `/^[A-Za-z0-9][A-Za-z0-9._~-]*$/` (so it can stand in a URL hash). After placeholders it rejects: a duplicate route name, an unknown `timelineUri` (with a did-you-mean), a route with both or neither of `action` and `position`, an `action` that names no timeline action on that timeline (did-you-mean), more than one, or a zero-length one (a seek to its start never starts it), a `position` that is not a finite number >= 0, a route past the `duration` of a non-`mediaplayer` timeline, and two routes at one position on one timeline.
- Route menu fields. A route may set `label` (menu text), `translationKey` (a dot-notation locale key for the menu text) and `menu` (`false` keeps it out of a menu built from the routes; its URL and `navigate()` still work). `IResolvedRoute` keeps `label` and `translationKey` when configured and always has `menu` (default `true`). `ConfigurationResolver` (and `lintConfiguration`, as `E001`) rejects a `label` or `translationKey` that is not a string and a `menu` that is not a boolean, at `routes[<n>].label`, `.translationKey` or `.menu`. The fields are in the generated JSON schema.
- Engine route tracking. `engine.routes` lists every resolved route in declaration order (frozen, available before `init()`). `engine.currentRoute` is the route of the current timeline with the greatest position at or before the committed position (undefined before its first route and on a timeline without routes; a natural end keeps it). The engine event `routeChange(route, previous, cause, history)` fires only when that route changes: with cause `'init'` and history `'none'` before `initialized`, with `'playback'` and `'replace'` after the `time` event of a position update (also a loop wrap, and the exact paused position of `pause()`, before `pause`), with `'stop'` and `'replace'` after `stop`, with `'seek'` and `'replace'` once `seek()` has moved the source to its target (before the actions are reconciled, so after `seekStart` and before `seekComplete`; a superseded seek that did not reach its target emits none), and with `'switch'` and `'replace'` after the `timelineChange` of `switchTimeline()` (the new timeline's route at the start position, undefined when it has none there). New types `TRouteChangeCause` and `TRouteHistoryMode`. Tracking a route costs a bracket check per position update and allocates nothing while the route stays the same.
- `engine.navigate(name, {history})` navigates to a route: one transport task that never starts the engine; the play state taken when it is called decides (a stopped engine stays stopped; a paused engine stays paused on the same timeline, but a navigation to a route on another timeline leaves it `'stopped'`, because the new timeline's source is not activated; a playing one, or one whose `start()` is still queued, keeps playing). A route on the current timeline is a seek to the route's position. Its `routeChange` has cause `'navigate'` and the history mode of the options (default `'push'`; `'none'` for navigations that follow the URL), committed before the actions are reconciled, so the events are `seekStart`, `routeChange`, `seekComplete`, `time`. It supersedes earlier seeks and navigations and is superseded by later ones (then it resolves without effect). Navigating to the current route rewinds to its start without a `routeChange` and without restarting an active action that covers it. It rejects before `init()`, for an unknown name (with a did-you-mean and the known names), for a route beyond the source duration or on a source that cannot seek (both checked when the task runs, leaving the engine unchanged). A route on another timeline is a timeline switch: the target source is initialised and checked first (a failed check leaves the current timeline running), then the current timeline is deactivated and its actions ended, the target source is seeked to the route (also back to 0 when it was left elsewhere), `timelineChange` and `routeChange` follow, the covering actions start, and the target source is activated only when the engine was playing; a blocked activation (`NotAllowedError`) rejects after the route has been reached and announced. A switch that has started completes before a later navigation runs, with its own `routeChange`. `switchTimeline()` and `request-timeline-uri` are unchanged and still always activate. It resolves without effect after `destroy()`. The task never runs inside the call, so a navigate called while playing from the end callbacks of a RAF or video source that then ends on its own (`timelineComplete`, an action at the end) plays on from the route, also on the current timeline. `engine.navigationPending` is true while a `navigate()` call has not settled, `engine.pushNavigationPending` while one with history `'push'` (the default, user input) has not. Never await it from an operation or init action (transport queue deadlock). New type `INavigateOptions`.
- `RouteHistoryAdapter` (exported from `eligius` and `eligius/runtime`) and `IRouteHistoryOptions`: keeps the URL hash of a window in step with an engine's current route, `#/<route name>` by default (`prefix` must start with `#`; the read-only `prefix` property returns it). It writes what each `routeChange` asks for: `push` adds a history entry, `replace` replaces the current one (keeping `history.state`; coalesced to at most one write per 250 ms, the latest hash wins), and `none` or a change to no route writes nothing. A change whose route is no longer `engine.currentRoute` when the adapter hears of it is ignored: a listener that ran first (an event action on `timeline-route-change` that stops or seeks the engine) moved the engine on, and the adapter already wrote that newer route. Nothing is written when the hash already shows the route, a push first writes a pending trailing replace to the entry it leaves (so Back returns where the user was), and any other change that is not a replace drops it. Replace writes are held while a navigation that follows the URL has not settled (an old timeline playing on while a video timeline loads cannot overwrite the entry the browser moved to); once it settles, a held replace puts the URL on the current route. A history call the browser refuses is logged once and ignored. On the engine's `initialized` event it reads the hash (so a hash set between `createEngine()` and `init()` counts): while a navigation with history `'push'` started during init is pending (`engine.pushNavigationPending`, a click while init actions load), the hash is not followed and is replaced by the current route's (an automatic navigation with history `'replace'`, from an init action or an event action on the engine's own `'init'` route change, does not stop the deep link: it is followed after it); otherwise a known route name navigates there with history `none` (the deep link); an unknown name is warned once (with a did-you-mean and the known routes), replaced by the home route (the first route) and navigated there; an empty hash is replaced by the current route's hash so the first history entry names a route; a hash without the prefix (a page anchor) is left alone. After `initialized` it follows Back, Forward, edited hashes and clicked anchors (`popstate` and `hashchange` on its window) with history `none`: a known route name navigates there (also the current route, which rewinds to its start), an empty hash navigates to the home route, an unknown name is warned once and the URL is put back on the current route, and a page anchor is left alone. Each such event drops a pending trailing replace, and the `hashchange` that follows a handled `popstate` for the same hash is ignored, so one traversal navigates once whether a browser fires one event or both. A navigation the adapter started that rejects is logged, and once none it started is pending, the URL is replaced by the current route's hash. One adapter per window owns its URL: a second one on the same window warns once and stays inert, and the owner releases the window on `disconnect()`. The adapter only uses the window it is given; an engine without routes leaves it inert and claims nothing, and `disconnect()` is final and leaves the URL alone.
- `IEngineFactoryOptions.routeHistory` (`true` or an `IRouteHistoryOptions`, default off): `EngineFactory.createEngine` gives each engine a `RouteHistoryAdapter` on the factory window. It is connected when the engine is created, so it already listens to Back and Forward and owns the window's URL before `init()`, and it is disconnected when the engine is destroyed, through the returned `destroy()` or `engine.destroy()`. With it, `#/chapter-2` in the URL is a deep link: after `await engine.init()` the engine navigates there as its next transport command (paused, after the init actions), so a `start()` called then plays from the route. Only the first engine with the option on a window syncs its URL; a second one warns once.
- `services.getRoutes()`, `services.getCurrentRoute()`, `services.getRouteHref(name)` and `services.navigateToRoute(name, options?)` on `IEngineServices`, so operations and controllers reach the routes of their own engine. `getCurrentRoute` returns `engine.currentRoute` at the moment of the call; on `timeline-route-change`, call it again instead of trusting the event's route name (stale when an earlier listener stopped or moved the engine, another engine's on a shared eventbus). `getRouteHref` returns the route's URL hash for a link: the `RouteHistoryAdapter` prefix (`EngineServices.setRouteHashPrefix`, called by `EngineFactory` with `routeHistory`) plus the name, `#/<name>` otherwise; it throws for an unknown name like `navigateToRoute`. `navigateToRoute` throws synchronously for an unknown route name (with a did-you-mean and the known names); otherwise it starts `engine.navigate(name, options)` and returns `undefined`, never the promise, so an init action cannot deadlock the transport queue by awaiting it. A rejected navigation is logged with `console.error` and broadcast on the engine's eventbus as `engine-command-error` with `['navigate', error]`. All four throw that the engine was destroyed after `destroy()`, like the other lookups.
- `IActionRunContext {rootAction, automatic}` (exported from `eligius` and `eligius/runtime`): who started a run of an action. `IAction.start` and `IEndableAction.end` take it as a new optional second parameter `context`. Without one, the action is its own root and the run is automatic only for a `TimelineAction` (the engine dispatches it); any other action started without a context (by a `DOMEventListenerController`, `KeyboardController`, `NavigationController` or host code) is not automatic. The engine passes an automatic context when it starts init actions at `init()` and ends them at `destroy()`; `ActionRegistryEventbusListener` passes `{rootAction: action, automatic}`, automatic when the event (without its `:topic` suffix) is one the engine broadcasts during playback: `timeline-time`, `timeline-complete`, `timeline-firstframe`, `timeline-restart`, `timeline-route-change`, `timeline-current-timeline-change` (by name, so host code broadcasting one of these counts as playback too). `startAction` and `endAction` pass the caller's context on.
- `IOperationScope.rootAction`: the outermost action of an execution (the caller's root action inside an action run through `startAction` or `endAction`, otherwise the scope's `action`).
- `IOperationScope.automatic` (read-only, optional in the type so hand-built scopes stay valid; every scope an action creates sets it, `createDefaultScope()` sets `false`): true when the engine itself started the outermost run, see `IActionRunContext`. Scopes pushed for `when` and `forEach` blocks report the same value.
- Eventbus event `timeline-route-change` (`RouteChangeEvent`, category Engine, args `[routeName: string | undefined, previousRouteName: string | undefined, cause: 'init' | 'navigate' | 'playback' | 'seek' | 'switch' | 'stop']`): `EngineEventbusAdapter` broadcasts it for every engine `routeChange`, with the route names and the cause only (no route objects and no history mode), so controllers and event actions can follow the current route. Its metadata is generated like that of every event.
- `navigateToRoute` operation (`INavigateToRouteOperationData {routeName}`, category Action, exported from `eligius` and `eligius/runtime`): navigates the engine to a route through `services.navigateToRoute`, so a configuration button creates a Back entry. It starts the navigation and returns at once, so an init action running it does not deadlock the transport queue. It replaces the current history entry when the scope is `automatic` (a timeline action, an init action, an event action on a playback event such as `timeline-complete`, and any action those run through `startAction` or `endAction`), so chaining chapters with an event action on `timeline-complete` does not add an entry per chapter; otherwise (actions run by a `DOMEventListenerController`, `KeyboardController` or `NavigationController`, event actions on other events, host code) it pushes one. Two event actions on `timeline-route-change` that navigate to each other's routes loop forever, and so does one on `timeline-time` (the navigation's own seek broadcasts `timeline-time` again). Only the listed engine event names count as playback: an event action on a custom event, also one that a timeline action broadcasts with `broadcastEvent`, pushes. In an event action on `timeline-complete`, `navigateToRoute` must run before any asynchronous operation (`animateWithClass`, `wait`, `loadJson`): the source has stopped itself by the time such an operation finishes, so a later navigation lands on the next chapter `'stopped'`. An unknown route name throws `navigateToRoute: cannot navigate to route '<name>'. ...` with the services' did-you-mean hint, and the original error as `cause`. Its metadata and operation schema are generated like those of every operation.
- `eligius/lint` rules for routes. `E330`: a literal `navigateToRoute` `routeName` that no route has, reported at the `routeName` path with a did-you-mean, or with "Route names come from routes[].name." when nothing is close (a property chain is not checked; `W150` reports it, because `navigateToRoute` does not resolve chains). `W331`: a `navigateToRoute` in a list that re-runs on every seek or deep link, with a message per case: in the start operations of a timeline action it runs again on every seek, deep link or loop into the action's range; in its end operations it runs whenever playback, a seek or a deep link leaves the range, overriding where the user navigated; in an init action it competes with the deep link (its end operations only run at destroy, when navigating has no effect). Event actions on the engine events that fire on every seek or deep link are reported too: `timeline-time` (every position update and after every seek or navigation, so the navigation pins playback to the route), `timeline-route-change` (every route change, also those of a seek, deep link or Back), `timeline-current-timeline-change` (every timeline switch) and `timeline-firstframe` (every start or resume), with or without a topic. An action that one of these lists requests by a literal `requestAction` name and then starts or ends is reported too, naming the request, and so is an event action on an event that one of them broadcasts with a literal `broadcastEvent` `eventName` (and the same `eventTopic`), naming the broadcast. Event actions on `timeline-complete` and `timeline-restart` (the documented way to chain chapters) and on other events are not reported, nor the actions they request. The message recommends an action run by a `DOMEventListenerController` or `KeyboardController`.

## 4.4.1

### Fixed

- A released `animateParameter` binding whose parameter target was unregistered before the frame that would write its release value (for example a `stop()` whose end operations remove the controller right after a seek ended the ramp) no longer warns that the target "is registered yet; its animated parameters are applied once it is". It is dropped without writing. An active binding whose target is not registered yet still waits for it with one warning per target name.

## 4.4.0

This minor release breaks the public API on purpose: Eligian is its only consumer.

### Breaking

- `IEligiusEngine` has two new required members, `onFrame(handler, options?)` and `requestFrame()`. A custom engine class registered through `createImporter({engines})` or an importer must implement them; `EligiusEngine` does.
- `IEngineServices` has two new required members, `onFrame(handler, options?)` and `requestFrame()`. Hand-written services objects (test doubles, scopes built by hand) must implement them; `createUnavailableServices()` and `createDefaultScope()` supply throwing ones.
- `ITimelineAction` has a new required member, `readonly runId: number`. Hand-written timeline actions (test doubles) must implement it; `TimelineAction` does.
- `IEngineServices` has a new required member, `getParameterRegistry()`. Hand-written services objects must implement it; `createUnavailableServices()` and `createDefaultScope()` supply a throwing one.
- `LottieController.attach(eventbus, services)` takes the engine services as a required second argument (for its new `target`). The engine always passed them; code that attaches a `LottieController` by hand must pass them too, for example `result.services` from `createEngine`.
- `TRegisteredResourceKind` gains `'renderer'`. An exhaustive `switch` over it must handle the new kind.
- `CanvasController` and `PinnedLabelController` are built-in controller names. `EligiusResourceImporter` now rejects a host controller registered under either name unless `override: true` is passed; rename it (or pass `override`, which replaces the built-in). `createImporter` has no built-in names and is not affected.
- Pausing a `RafPositionSource` timeline is exact: `engine.position` after `pause()` is the exact paused time (rounded to whole milliseconds), no longer the last 100 ms tick. `suspend()` latches that position without emitting it, never moves the position backward and keeps it below the duration, so a pause cannot complete the timeline. Resuming continues from the latched position. `deactivate()` and `destroy()` do not latch. Code that expects a paused position on the 0.1 s grid (for example a comparison with `===` against a tick position) must allow any millisecond.
- Pausing a `VideoPositionSource` timeline is exact as well: `suspend()` keeps the media time the video paused at (`video.currentTime`, when finite) as the position, without emitting it, instead of the time of the last `timeupdate`.
- `engine.pause()` dispatches up to the paused position: when the source moved to a new position on suspend (the exact pause of RAF and video), the engine emits `'time'` with that position before `'pause'` (and so broadcasts `timeline-time` before `timeline-pause`). The start operations of actions whose start lies between the last tick and the paused position, including zero-length actions, run at pause time, and the end operations of actions ending in that interval run then too. While paused, `engine.position`, `timeline-time` listeners and the started actions agree, and resuming from the same position starts or ends nothing a second time. Wall-clock operations such as `animate` or `animateWithClass` in those start operations therefore begin during the pause. A pause that does not move the position emits no `'time'`. A listener that treats `timeline-pause` as the last event of a pause, or a `timeline-time` as proof that the timeline plays, must allow for the `'time'` that now comes first.
- When a `VideoPositionSource` media ends naturally, the source first reports the media duration as its position (when the duration is finite and the last reported position is below it), then emits the `'end'` boundary, as `RafPositionSource` already did. Actions between the last `timeupdate` and the end of the media are now started or ended, and actions ending at the duration are ended, before the timeline completes. With `loop`, the duration is reported before the `'end'` and `'start'` boundaries. A media timeline therefore reports one more position, the duration, before it completes or loops.

### Added

- `engine.onFrame(handler, options?)`: display-rate frames for anything that draws against the timeline (canvas 2D, WebGL, SVG, audio visualisation, Lottie scrubbing). While the timeline plays the handler runs once per animation frame with the position between position source updates (`getFramePosition` for RAF and video, `getPosition()` for other sources). Transport transitions deliver one labelled frame each: `'start'` after the timeline activates (nothing when the activation is rejected, for example blocked autoplay), `'pause'` at the exact paused position (`engine.position`) with `playing: false`, `'stop'` at 0, `'seek'` at the target once a seek completes (also while paused) and `'switch'` for the new timeline after `timelineChange` (or `'start'` when the new timeline activates before that frame runs). Frames are held, so no handler runs, from a `seek()` call until it settles, including while `seekComplete` waits for the end operations of the actions the seek ended, and during a timeline switch from the deactivation of the old timeline until `timelineChange`, so no frame shows the old timeline at its reset position. A superseded seek delivers no frame of its own. A new subscriber while nothing plays gets one `'subscribe'` frame at the resting position. Frames arrive on animation frames, never synchronously from a transport call. The clock is created on the first `onFrame()` call and requests nothing while it has no subscribers; `destroy()` cancels the pending frame and drops every subscriber, and `onFrame()` afterwards returns a remover that does nothing. A clocked source (RAF, video) that wraps delivers one `'loop'` frame near 0 (frames earlier in the same display frame are capped at the duration), and one that ends without looping delivers a final `'complete'` frame at the duration with `playing: false`, while `engine.position` is already 0; until the next start, seek, stop or switch, frames requested while idle also show the duration. Keyboard and scroll sources emit boundaries for Home, End and the page edges while they keep playing, so those are ordinary `'frame'` frames. Returns a remover.
- `IFrameSubscriptionOptions` for `onFrame`: `phase` (`'update'`, `'render'` (default) or `'overlay'`; in every frame the handlers run in that order, so values written in `update` are drawn in `render` and overlays such as DOM labels come last) and `onlyOnChange` (skip `'frame'` frames whose position did not change; the first frame and every labelled frame still arrive). The handler receives one reused `IFrameInfo` object, valid only during the call. A handler that throws is removed and logged once, and the other handlers of that frame still run. All subscribers of an engine share one animation frame, and with it the 16 ms budget of a 60 Hz display.
- `frame.progress(actionName)` in `onFrame` handlers: the progress 0..1 (`getActionProgress`) of the timeline action with that name on the current timeline at the frame position, so it follows seeks, scrubbing and timeline switches. With several actions of the same name, the one with the greatest start at or before the position counts, or the first one when none has started. It returns `undefined` when the current timeline has no action with that name; a name that no timeline has also logs one `console.warn` per name with a "did you mean" hint. The name index is built once per timeline on the first lookup, and lookups in later frames do not allocate.
- `services.onFrame(handler, options?)` and `services.requestFrame()` on `IEngineServices`, so operations (`this.services`) and controllers (`attach(eventbus, services)`) reach the frames of their own engine. They delegate to the engine; subscriptions still in place when the engine is destroyed are removed then, and both throw that the engine was destroyed afterwards, like the other lookups.
- `EngineFactory` passes every engine it creates a frame scheduler over the factory window's `requestAnimationFrame` and `cancelAnimationFrame` unless `engineOptions.frameScheduler` is given, so an engine created for an iframe runs on that iframe's frames. Its frame timestamps are converted to the time origin of the global `performance`, which `RafPositionSource` anchors its clock to, so frame positions stay continuous in an iframe too. `onFrame()` throws naming `engineOptions.frameScheduler` when that window has no `requestAnimationFrame`.
- `BaseController` is exported from `eligius` and `eligius/runtime`, so host code can write controllers on the same base as the built-in ones and register them under `controllers` with `EligiusResourceImporter` or `createImporter`. It is not a built-in controller and cannot be named in a configuration. Its new protected `addFrameListener(services, handler, options?)` subscribes to `services.onFrame` with the handler bound to the controller and tracks the remover with the event listeners, so `detach()`, and the detach `beginAttach()` runs when the controller is attached again, remove the subscription.
- `engine.requestFrame()`: one frame with cause `'invalidate'` for the subscribers, for example after a resize cleared a paused canvas. Does nothing without subscribers or after `destroy()`.
- `IEligiusEngineOptions.frameScheduler` (an `IFrameScheduler`; an engine constructed directly without one uses the global `requestAnimationFrame` and `cancelAnimationFrame`, looked up on the first `onFrame()` call only, so an engine in Node without subscribers never touches them) and `IEligiusEngineOptions.maxFrameDelta` (seconds, default 0.1; the largest `deltaTime` of a frame, a larger gap while playing is a `'gap'` frame). The constructor throws naming `options.maxFrameDelta` when it is not a positive finite number.
- `getActionProgress(range, position, timelineDuration)`: the normalised progress (0..1) of a timeline action's range at a timeline position, exported from `eligius` and `eligius/runtime`. It depends only on the position, so it is correct while scrubbing and after a backward seek. The progress is exactly 1 at and after the end of the range, a zero-length range is 1 from its start on, and an open range (negative end) ends at the timeline duration (0 when that duration is not finite).
- Frame types `TFrameCause`, `IFrameInfo`, `TFrameHandler`, `IFrameSubscriptionOptions` and `IFrameScheduler`, exported from `eligius` and `eligius/runtime`. They describe the display-rate frames delivered by `engine.onFrame`.
- `IFramePositionSource` and the type guard `isFramePositionSource(source)`, exported from `eligius` and `eligius/runtime`. A clocked position source implements `getFramePosition(frameTime)` to report its position at an animation frame timestamp, between its own position updates. `RafPositionSource` implements it: while active it returns the unquantised session clock position (never below the last reported tick, never above the duration) instead of the 100 ms tick grid, and `getPosition()` otherwise. Ticks and action dispatch are unchanged.
- `IOperationScope.action`: the action whose operations are running, so an operation (`this.action`) can reach its own action, for a timeline action including `duration`, `active` and `runId`. Scopes pushed for `when` and `forEach` blocks report the same action. It is undefined outside an action, for example with `applyOperation` and `createDefaultScope`.
- `IOperationScope.runId`: the run of a timeline action the running operations belong to, captured when `start()` or `end()` was called. It differs from `action.runId` when the operations of a superseded run were queued or still awaiting something while the action ended and started again; `animateParameter` binds with it, so such a late binding belongs to its own run and is released in the next frame. Scopes pushed for `when` and `forEach` blocks report the same value; undefined outside a timeline action.
- `TimelineAction.timelineUri` (and optional `ITimelineAction.timelineUri`): the URI of the timeline the action belongs to, set by the configuration resolver.
- `TimelineAction.runId` (and `ITimelineAction.runId`): the number of times the action has been started, 0 before the first start. It is incremented synchronously in `start()` the moment `active` becomes true, so an action ended and restarted within one tick (a loop wrap, two seeks) has a new `runId` before any display frame runs, also while its start operations are still queued. A `start()` on an active action does not change it.
- `easings`, `TEasingName` and `interpolateValue(from, to, t, out?)`, exported from `eligius` and `eligius/runtime`. `easings` is a frozen table of 13 easing functions (`linear` and the `In`, `Out` and `InOut` variants of `Quad`, `Cubic`, `Sine` and `Expo`); each returns exactly 0 at 0 and exactly 1 at 1. `interpolateValue` interpolates linearly between two numbers or, element by element, between two number arrays of the same length, exactly `from` at 0 and `to` at 1. For arrays it writes into `out` when given, so a per-frame caller can reuse one buffer. It throws naming `interpolateValue` when the arrays differ in length or when one value is a number and the other an array.
- Parameter types `TParameterValue`, `IParameterTarget`, `IParameterBindingInput` and `IParameterRegistry`, exported from `eligius` and `eligius/runtime`. An `IParameterTarget` is any object with `setParameter(name, value)` (and optional `parameterNames`) that configuration drives by name. The registry behind `IParameterRegistry` (one per engine, reached through `services.getParameterRegistry()`) registers targets (a duplicate name or a target without `setParameter` throws), writes values immediately with `set` (an unknown target or a parameter missing from `parameterNames` throws with a "did you mean" hint), and animates parameters with `bind`: a ramp from `from` to `to` (numbers, or number arrays of the same length) over one run of a timeline action, eased with one of `easings`. Bindings are evaluated in the `update` frame phase whenever the position changed, before render handlers draw, and the first value is applied in the next frame also while paused. A binding whose action ended or started another run is released in the next frame: on the same timeline it writes the value for that frame's position once (`to` after the range, `from` before it), after a timeline switch it writes nothing, so bindings never pile up over loop wraps or scrubs. A release write only happens when no active binding drives the same parameter in that frame; otherwise the active one writes, so an ended short ramp hands the parameter back to a longer one that is still running. A binding belongs to its action's timeline (`ITimelineAction.timelineUri`): a frame of another timeline releases it without writing, also while the old timeline's action is still ending. Per target and parameter the active binding made last wins. A binding whose target is not registered yet waits for it (logged once per target name); a parameter the target does not list, or a `setParameter` that throws, removes the binding with one `console.error`. Array values reach the target in a buffer reused every frame.
- `services.getParameterRegistry()` on `IEngineServices`: the parameter registry of the engine, created on the first call and the same object afterwards, so operations (`this.services`) and controllers reach the targets and bindings of their own engine. Its frame subscription goes through `services.onFrame`, a binding records its action's `timelineUri`, or `engine.currentTimelineUri` when the action has none, and destroying the engine disposes the registry: every target and binding is dropped without writing, and `getParameterRegistry()` throws that the engine was destroyed afterwards.
- `BaseController.addParameterTarget(services, name, target)` (protected): registers a parameter target with the engine's parameter registry and tracks the remover with the event listeners, so `detach()`, and the detach `beginAttach()` runs when the controller is attached again, unregister it.
- Operation `setParameter` (category Animation, operation data `target`, `parameter` and `value`, all required and erased, exported with `ISetParameterOperationData`): writes `value` (a number, a number array, a string or a boolean) to a parameter of the parameter target registered under `target`, once and immediately, through `services.getParameterRegistry().set`. It throws prefixed with `setParameter:` for an unknown target or a parameter the target does not list (both with a "did you mean" hint), and when the target's `setParameter` throws (that error becomes the `cause`).
- Operation `animateParameter` (category Animation, operation data `target`, `parameter`, `from` and `to` required, `easing` optional (one of the `easings` names, `'linear'` by default), all erased, exported with `IAnimateParameterOperationData`): in the start operations of a timeline action, ramps a parameter of the parameter target registered under `target` from `from` to `to` (numbers, or number arrays of the same length) over the action's range, eased, through `services.getParameterRegistry().bind`. The value follows the timeline position frame by frame, so seeks, scrubbing and pauses show the right value, and the binding is released when that run of the action ends or the action starts again. The binding starts when the action's start operations run, so up to one dispatch interval at the start of the ramp is skipped, never replayed. It throws prefixed with `animateParameter:` outside a timeline action (an event action, an init action, `createDefaultScope`), for `from` and `to` that are not both numbers or number arrays of the same length, and for an unknown easing (with a "did you mean" hint). The linter reports an easing outside the list as E120, and the JSON schema lists the easings.
- `LottieController` property `target` (optional, the last property of `ILottieControllerMetadata` and of the generated controller metadata): with a name, the controller registers itself as a parameter target under it while attached, with the parameters `progress` (0..1, shows frame `Math.round(progress * (totalFrames - 1))`) and `frame` (a frame number). Both call the animation's `goToAndStop(frame, true)`, so the first value stops autoplay playback and the timeline drives the animation from then on; `animateParameter` scrubs it frame by frame. A value set while lottie-web is still loading is kept, and the last one is applied once the animation exists. A value that is not a finite number throws naming the controller and the parameter. Detaching unregisters the target, and so does a failed attach (lottie-web cannot be loaded, the animation cannot be created), so a later attach can use the name again.
- `VideoPositionSource` implements `IFramePositionSource`: while active, `getFramePosition()` returns `video.currentTime`, which advances between `timeupdate` events (roughly every 250 ms). While the media is seeking or its current time is not finite, and when the source is not active, it returns `getPosition()`.
- Renderers, a new registration kind: `EligiusResourceImporter` and `createImporter` accept `renderers: {Name: RendererClass}` (`IEligiusResourceRegistrations.renderers`, inherited by `IImporterResources`; type `TRendererClass`) for the `renderer` property of the built-in `CanvasController`. A renderer must be a class whose prototype has `setup`, `render` and `dispose` methods; inherited methods count, arrow-function class fields do not. Registration otherwise throws `must be a renderer class, got <kind>.` or `must implement IRenderer: it has no '<method>' method.`, naming the map and the name. Renderer names are unique across all the maps, and a renderer may never use a built-in name, not even with `override: true` (`override does not apply to renderers, rename it`).
- `getRendererNames()` on `EligiusResourceImporter` and on the `createImporter` importer, and the optional `IResourceImporter.getRendererNames?()`. The configuration resolver uses it to reject a renderer name as an operation `systemName` ("'X' is a renderer, not an operation: name it in the renderer property of a CanvasController.") and as a position source or container provider `systemName`. A custom importer without it still type-checks and behaves as before.
- Renderer types in `eligius` and `eligius/runtime`: `IRenderer` (`setup`, `render`, `dispose`, and the optional `contextType` (default `'webgl2'`), `contextAttributes`, `continuous`, `parameterNames`, `resize`, `setParameter`, `project`, `contextLost` and `contextRestored`), `IRendererContext`, `ICanvasSize`, `TCanvasContextType`, `TCanvasContext`, `TProjectionAnchor` (a world point or the name of an anchor the renderer resolves), `IProjectedPoint` and `IProjectionTarget`. `IRenderer.project` returns `false` for an anchor it does not know; because the projection version is bumped after every render, pinned labels follow moving named anchors with no extra renderer work. Types only: Eligius takes no WebGL library dependency.
- Built-in controller `CanvasController` (exported with `ICanvasControllerOperationData` from `eligius` and `eligius/runtime`, with generated metadata), for drawing a host renderer on a canvas. Its operation data, in Eligian positional order: `renderer` (required, the name of a class registered under `renderers`), `target`, `rendererOptions`, `maxPixelRatio` and `renderWhenHidden`. `init` throws prefixed with `CanvasController:` when `renderer` is not a non-empty string, `target` is given and is not a non-empty string, `rendererOptions` is given and is not a plain object, or `maxPixelRatio` is given and is not a positive finite number, and stores a copy with the defaults `rendererOptions` `{}`, `maxPixelRatio` 2 and `renderWhenHidden` false. Its configuration keys are erased by `addControllerToElement` like those of the other built-in controllers.
- `CanvasController` lifecycle. `attach(eventbus, services)` is asynchronous: it looks up the renderer class through `services.getImport` (an unknown name rejects with "CanvasController: could not retrieve renderer '<name>'. ..."), checks its shape before constructing it (a class that is not a renderer, such as a controller, rejects with "CanvasController: '<name>' is not a renderer: <problem> Register renderer classes under renderers." and is never constructed), constructs it with the eventbus, and validates its `contextType` (default `'webgl2'`; one of `'2d'`, `'webgl'`, `'webgl2'` and `'none'`). It creates a canvas with class `eligius-canvas` that fills the selected element's padding box (inline `position: absolute`, `left`/`top` 0, `width`/`height` 100%, `display: block`), creates the context with the renderer's `contextAttributes` (none for `'none'`; a `null` context rejects with "could not create a '<type>' context for renderer '<name>'" before the canvas is inserted), and prepends the canvas so positioned siblings paint above it. A selected element whose computed position is `static` is made `position: relative` while attached. The backing store is `max(1, round(clientSize * pixelRatio))` with `pixelRatio = min(devicePixelRatio || 1, maxPixelRatio)`. The promise resolves after the renderer's `setup` (which receives the canvas, context, context type, size, `rendererOptions`, services, eventbus and an `AbortSignal` aborted on detach) settled, so init actions and `engine.init()` wait for it; there is no timeout. A rejecting `setup` rejects the attach, which `addControllerToElement` turns into a detach. When the controller is detached while `setup` is pending, the renderer is disposed once `setup` settled and the attach rejects with "CanvasController: detached before renderer setup finished"; when it is attached again instead, the earlier attach resolves and only its renderer is disposed. `detach` is idempotent and safe after a partial attach: it aborts the signal, removes listeners, disposes the renderer exactly once per `setup` call, calls `WEBGL_lose_context.loseContext()` for a `'webgl'` or `'webgl2'` context it created, removes the canvas, restores the element's inline position and requests a frame, so pinned labels on its target hide also while the engine is paused, stopped or not started; every step runs, and it rethrows the first error (an `AggregateError` for several). The `renderer` and `canvas` getters return `null` outside an attachment.
- `CanvasController` rendering. After `setup` resolved, the controller subscribes to the engine's frames in the `'render'` phase and requests a frame, so the first picture is drawn also while paused. A frame is drawn only when something changed: the position moved, a transport frame arrived (any cause other than `'frame'`), a parameter was written through the target, or the setup finished; a renderer with `continuous: true` is drawn on every delivered frame. Nothing is drawn while the canvas has no CSS size. A `render` that throws is reported, wrapped in "CanvasController: renderer '<name>' threw in render" with the original as `cause`, through `eventbus.reportError` (source `'CanvasController'`) or `console.error`, and not again until a `render` succeeds. Plain `'frame'` frames are then skipped until a frame with another cause, a resize, a parameter write through the target, the canvas coming back on screen or a context restore, which tries `render` again, also while the engine plays. The frame handler never throws. With `target`, an `IProjectionTarget` is registered with the parameter registry after `setup` and unregistered on detach: its `parameterNames` are the renderer's (`[]`, so every write fails with "has no parameters", when the renderer has no `setParameter`), a write forwards to `renderer.setParameter` and redraws, `element` is the selected element, `projectionVersion` is incremented after every render, and `project(anchor, out)` passes a world point or anchor name unchanged to `renderer.project`. It returns `false` when the renderer has no `project` or does not know the anchor, reports `visible: false` while the renderer is not ready, and marks a point outside the canvas' CSS box not visible. A `target` name that is already registered rejects the attach.
- `CanvasController` resize and device pixel ratio. The canvas is measured at attach, by a `ResizeObserver` on the canvas (on `timeline-resize` where the window has no `ResizeObserver`), and when the device pixel ratio changes, through a `(resolution: Ndppx)` media query that moves to the new ratio after each change. Layout (`canvas.clientWidth` and `clientHeight`) is read only then, never in the frame path. When the size changed, a frame is requested, so a paused engine redraws too, and a render suspension after an error ends. That frame assigns `canvas.width` and `canvas.height` (only when they change, because assigning clears the canvas), updates the size object `setup` received in place, increments `projectionVersion` and calls the renderer's `resize(size)`, right before it redraws (also a plain `'frame'` frame without a position change), so the canvas is never painted cleared. A resize while `setup` or a context restore runs, or while the context is lost, updates the backing store and the size object at once; when the size then differs from what the renderer last saw, `resize` is called once when it is ready again, before its next frame. A `resize` that throws is reported once, wrapped in "CanvasController: renderer '<name>' threw in resize", until a `resize` succeeds. Detach disconnects the observer and removes the media query and `timeline-resize` listeners.
- `CanvasController` off screen and context loss. Unless `renderWhenHidden` is true, an `IntersectionObserver` (where the window has one) watches the canvas: nothing is drawn while it is off screen, and when it comes back into view `projectionVersion` is incremented, the next frame redraws and a frame is requested. The controller listens for `webglcontextlost`/`webglcontextrestored` (context types `'webgl'`, `'webgl2'` and `'none'`, whose library context fires them on the same canvas) or `contextlost`/`contextrestored` (`'2d'`). A WebGL loss calls `preventDefault()` (without which the browser never restores a WebGL context); a 2D `contextlost` is not canceled, because canceling it stops the browser from restoring the 2D context. Any loss stops drawing, increments `projectionVersion`, makes the target's `project` report `visible: false`, calls the renderer's `contextLost` and requests a frame, so pinned labels see the loss also while paused. A restore awaits the renderer's `contextRestored` with the context object `setup` received; a `'2d'`, `'webgl'` or `'webgl2'` renderer without it is disposed and set up again with that object, and a `'none'` renderer is never disposed there. Parameter writes through the target while that runs are recorded, not forwarded. Drawing resumes once that settled (also after a render error suspension), unless the context was lost again meanwhile: the renderer's `resize` is called first when the size changed meanwhile, and the latest value of every parameter written through the target is passed to its `setParameter` again (an error there is reported and the replay goes on). An error in `contextLost`, `contextRestored`, or the repeated `dispose`/`setup` is reported once, wrapped like a render error ("threw in contextRestored"); after a failed restore nothing is drawn until the next restore succeeds, and detach still disposes the renderer. A restore still running at detach disposes the renderer once it settled. Detach disconnects the `IntersectionObserver` and removes the context listeners. 1000 attach and detach cycles leave no canvas, frame subscriber, parameter target, observer or media query listener.
- Built-in controller `PinnedLabelController` (exported with `IPinnedLabelControllerOperationData` from `eligius` and `eligius/runtime`, with generated metadata), for DOM labels pinned to points of a scene drawn by a `CanvasController`. Its operation data, in Eligian positional order: `target` (required, the `target` name of the CanvasController whose renderer projects the anchor), `anchor` (required, generated type `'ParameterType:array|ParameterType:string'`: a world point such as `[x, y, z]`, passed unchanged to the renderer's `project`, or the name of an anchor the renderer resolves, such as `'ISS'`) and `translationKey` (`ParameterType:labelId`). The JSON schema does not describe controller data, so it is unchanged. `init` throws prefixed with `PinnedLabelController:` when `target` is not a non-empty string or `anchor` is neither a non-empty array of finite numbers nor a non-empty string, and stores a copy, with a frozen copy of an array anchor. Its configuration keys are erased by `addControllerToElement`. `attach(eventbus, services)` remembers the element's inline `position`, `left`, `top`, `transform` and `visibility` and sets `position: absolute`, `left`/`top` 0 and `visibility: hidden`, so the label shows only once a projection places it. With `translationKey` the text is rendered through an internal `LabelController`: translated, rendered again on `language-change` and sanitised, and a `createImporter` bundle needs no `LabelController` registration for it. `detach` is idempotent and safe after a partial attach (a translation request that throws): it removes the listeners, detaches the inner label, restores the remembered inline styles and rethrows the first error. The label must be a descendant of the CanvasController's element with no other positioned element in between, because both share that element's padding box; it is centred on the anchor, and offsets go in CSS margins.
- `PinnedLabelController` placement. `attach` subscribes to the engine's frames in the `'overlay'` phase, after every render handler of the same frame. Each frame looks the target up with `services.getParameterRegistry().find(target)` (uncached, so a CanvasController attached again is picked up). A missing target hides the label; a registered parameter target that is not a projection target hides it and logs `console.warn` once. On a new target object the controller checks once that the target's `element` contains the label and otherwise warns once ("the label is not inside the CanvasController element ...; its position will be offset"). The anchor is projected, into one reused `{x, y, visible}`, only when the target object or its `projectionVersion` changed, so a named anchor that moves is followed in the same frame as the render that drew it. A `project` that returns `false` hides the label and is reported once per attachment as "PinnedLabelController: target '<target>' cannot project anchor '<anchor>': its renderer has no project method or does not know this anchor." through `eventbus.reportError` (source `'PinnedLabelController'`) or `console.warn`; later versions are projected again, so an anchor the renderer learns later shows the label without a re-attach. A `project` that throws hides the label and is reported once per attachment, wrapped with the original as `cause`, through `eventbus.reportError` or `console.error`. A projection with `visible: false` hides the label. Positions are rounded to device pixels (the `devicePixelRatio` of the label's window), `visibility` and `transform` (`translate(Xpx, Ypx) translate(-50%, -50%)`) are written only when they change, nothing is read from the layout and nothing is allocated when nothing changed. 1000 attach and detach cycles leave no frame subscriber, `language-change` handler or inline style behind.
- `TControllerClass.configurationKeys` (optional static `readonly string[]`): the operation data keys a configuration sets for a controller, never a `@dependency` key. After a successful attach `addControllerToElement` deletes the configured ones from the operation data, so they do not reach later operations in the same list (see Changed). Every built-in controller declares it (`CanvasController`: `renderer`, `target`, `rendererOptions`, `maxPixelRatio`, `renderWhenHidden`; `PinnedLabelController`: `target`, `anchor`, `translationKey`; `ProgressbarController`: none). A host controller may declare it to opt in, and must then copy the data it keeps in `init`; without it nothing changes.
- Lint option `customRenderers` (`ILintOptions.customRenderers`) and code `E320` in `eligius/lint`. `customRenderers` names the renderer classes the host registers under `renderers`. When it is given, `E320` (error) is reported at `<operation>.operationData.renderer` for an `addControllerToElement` whose controller, the last `getControllerInstance` with a literal `systemName` earlier in the same operation list, is `CanvasController`, and whose `renderer` is a literal string not in the list: "addControllerToElement: CanvasController renderer 'Glob' is not in the customRenderers lint option. Did you mean 'Globe'?", or, without a close name, "... Register it under renderers and add it to customRenderers." A missing or non-string renderer, a property chain, and the `renderer` of another controller (such as `LottieController`) are never reported. When the option is left out, renderer names are not checked. The lint importer lists the declared renderers through `getRendererNames()`, so a declared renderer named as an operation `systemName` is reported as `E001` with the runtime's "is a renderer, not an operation" message.

### Changed

- `VideoPositionSource.activate()` emits the position it holds synchronously before it calls `play()`, as `RafPositionSource` does. On a resume the engine therefore sees the unchanged paused position, and the first `timeupdate` after it is dispatched as an interval from the paused position, so short and zero-length actions between the pause and that `timeupdate` are no longer skipped. When a position callback pauses or stops the source during that emit, `play()` is not called.
- `IPositionSource.suspend()` documents that a clocked source may move its position to the exact paused time without emitting it, and that the engine dispatches up to `getPosition()` right after `suspend()`.
- README: new section "Frame clock and action progress" with the frame object, the causes, the semantics per transition and source, the pause behaviour, the subscription and engine options, the 16 ms budget and a Lottie scrubbing controller written with `addFrameListener`.
- README: new section "Declarative frame parameters" with parameter targets (`addParameterTarget`, `services.getParameterRegistry()`, the `LottieController` `target`), the `setParameter` and `animateParameter` operations, the easings, the release rules of bindings over loop wraps, seeks and timeline switches, and the start latency: a binding starts when its action's start operations run, so up to one dispatch interval of a ramp is skipped, never replayed.
- README: new section "Canvas rendering" with the `IRenderer` contract (`setup` awaited by attach with no timeout, synchronous `render` with a reused frame, `dispose` once per `setup`, class methods rather than arrow fields, construction with the eventbus), the context types including `'none'` for libraries such as three.js, registration under `renderers` with both importers, the `CanvasController` properties in positional order, the layout, the redraw rule, the target and projection, resize, pixel ratio, off-screen and context loss behaviour per context type, the render error policy, why canvases are attached in init actions, and a canvas 2D example. New sections "Labels pinned to 3D points" (`PinnedLabelController`, point and named anchors, placement, centring, offsets in CSS margins, visibility, translation and sanitising, cost per label), "Shaders as templates", "Preloading assets" (a host operation in `initActions` or loads in the renderer's `setup`, and releasing CPU copies after upload) and "Manual browser checks" (context loss, a pixel ratio change, no layout in frames with 50 labels, no context leak over 100 engine lifecycles). "Extending Eligius" and "Smaller bundles" cover `renderers`, `getRendererNames()` and `configurationKeys` for host controllers.
- `src/test/published/frame-exports.spec.ts` checks the built package: `CanvasController` and `PinnedLabelController` are the same classes in `eligius` and `eligius/runtime` and carry `configurationKeys`, `easings` and `interpolateValue` are present in both entries, and a `createImporter` from `eligius/runtime` with `renderers` lists and imports the renderer.
- `engine.requestFrame()` and `services.requestFrame()` while the timeline plays: the next frame comes anyway and stays an ordinary `'frame'` with its real `deltaTime` (or `'complete'` or `'gap'`), where it used to become an `'invalidate'` frame with `deltaTime` 0, which cost every subscriber that integrates over time one frame per request. `onlyOnChange` subscribers still receive that frame when the position did not move, so a request redraws them on a scroll or keyboard timeline at rest. While nothing plays, a request still delivers one `'invalidate'` frame.
- `IParameterRegistry.set()` (and with it the `setParameter` operation) requests a frame after the target accepted the value, so the change is drawn while the timeline is paused, and also when a scroll or keyboard timeline does not move (`onlyOnChange` subscribers included). Values the registry writes for its animated parameters request no frame, also when a target forwards them to another target with `set()`, so frames never loop. A `set()` from a `render` or `overlay` frame handler requests another frame each time.
- A `set()` (or `setParameter`) on a parameter that an active `animateParameter` binding drives now holds it until the position next moves (`positionDelta` not 0, or a jump such as a seek) or a new binding of that parameter starts, whether the engine is paused or plays at rest. Until now a paused engine re-evaluated the binding in the frame the write requested, so the value flashed for one frame and was lost, while a resting scroll timeline kept it.
- Built-in controllers no longer pass their configuration keys on to later operations in the same list. `addControllerToElement` used to leave them in the accumulating operation data, so a second `LottieController` without a `target` inherited the first one's (and its registration threw "already registered"), and a `LabelController` without `attributeName` inherited the previous label's. Every built-in controller now declares a static `configurationKeys` list, and `addControllerToElement` deletes those keys from the operation data after a successful attach (a synchronous return, or the attach promise resolving, before a value it resolved with is merged in); nothing is erased when `init` or `attach` fails. Only keys the configuration set are erased: the configured operation data of that `addControllerToElement` step or of an earlier step in the same list must have the key. A value an earlier operation produced stays, so `loadJson` followed by a `NavigationController` and a `RoutingController` (or two `LottieController`s) still hands the loaded `json` to both. Run on its own with `applyOperation`, every listed key is erased. A configuration that relied on the leak of a configured value must repeat the value. `TControllerClass` gains the optional static `configurationKeys`: a host controller may declare it to opt in, and without it nothing changes. `NavigationController`, `ProgressbarController` and `RoutingController` now keep a shallow copy of the data passed to `init`, like the other built-in controllers, so their public `operationData` keeps its keys; a host controller that declares `configurationKeys` and keeps the passed data must copy it too.
- Generated controller metadata: `LabelController`'s `translationKey` is typed `ParameterType:labelId` (it was `ParameterType:string`), like the `translationKey` of `PinnedLabelController` and the items of `LottieController`'s `labelIds`, so tools can find every translation key by its metadata type. The JSON schema maps `labelId` to a string, so it is unchanged.
- New integration spec `src/test/integration/canvas-rendering.spec.ts`: a factory-built engine attaches a WebGL2 and a canvas 2D renderer, a `LottieController` target and two pinned labels in one init action, and checks that no configuration key leaks between them, the per-frame order of parameter writes, renders and label writes, the redraw after a paused `setParameter`, the labels hiding when the CanvasController is removed while paused, the `'pause'` frame, the rejection of a destroy during `setup`, teardown, two engines side by side, and the same result with a `createImporter` bundle. `lint-configuration.spec.ts` locks shaders as `template:` names (E001 with a did-you-mean hint for an unknown one).
- New integration spec `src/test/integration/frame-parameters.spec.ts`: a factory-built engine on `RafPositionSource` drives a host parameter target through `animateParameter`, and checks values between ticks, 1000 loop wraps (at most one binding, no wrap frame writes `to`), seeks while paused, a timeline switch, the exact pause value and that nothing is written after `destroy()`.

### Fixed

- `RafPositionSource`: a pause from inside the first position emitted by `activate()` (for example a timeline action at 0 whose start operations broadcast `timeline-pause-request`) latched against the previous session's clock (page uptime on the first start), so the engine paused far ahead of the real position and dispatched every action up to it. The session is now anchored before that position is emitted.
- `RafPositionSource`: the same nested pause left a ticking interval running that was never aborted, not even by `destroy()`. After a resume it ticked alongside the new session, so positions jumped back and forth and actions were ended and restarted on every tick. Starting a session now aborts any earlier one.
- `addControllerToElement`: a controller whose `attach` threw or whose `attach` promise rejected was dropped without being detached, so the eventbus listeners, frame subscriptions, parameter targets and DOM changes it made before failing stayed active. The operation now calls `detach(eventbus)` on that controller before passing the error on. This applies to every controller, built in or host provided, so a host controller's `detach` must be safe to call after a partial `attach` (all built-in controllers are). A `detach` that throws during this cleanup is logged and does not replace the attach error.
- `NavigationController`: a label controller whose `attach` threw was never tracked, so `detach()` could not release it. Label controllers are now tracked before they attach.
- `IParameterRegistry.set()` and animated parameters: a target whose `parameterNames` is empty reported "Its parameters are ." It now reports "Parameter target 'x' has no parameters."

## 4.3.0

This minor release breaks the public API on purpose: Eligian is its only consumer.

### Breaking

- Node 24 or newer is required (`engines.node` is `>=24`).

- Operations and controllers no longer look up actions, registered imports, classes and the engine root over the eventbus. Every engine has its own `IEngineServices` (`getAction`, `getImport`, `createInstance`, `getEngineRoot`), available to operations as `this.services` and to controllers as the second argument of `attach`.
- The `request-action`, `request-instance`, `request-function` and `request-engine-root` events are removed, with their responders in `EngineFactory` and `EngineEventbusAdapter` and the engine's callback form of `request-engine-root`. Migration: use `result.services` from `createEngine` (or `this.services` inside an operation) instead of `eventbus.request(...)`.
- `IOperationScope` has a required `services` property. Code that builds a scope by hand must supply one; `createDefaultScope()` supplies services whose every lookup throws.
- `IController.attach(eventbus)` is now `attach(eventbus, services)`. Controllers that don't need `services` can leave the parameter out.
- The constructors of `Action`, `EndableAction` and `TimelineAction` take `services` after `eventbus`. `ConfigurationResolver` takes `services` after `eventbus`.
- `EngineFactory.createEngine` no longer accepts a custom resolver as its second argument; a resolver cannot receive the services of an engine that does not exist yet.
- `selectElement` throws when there is no engine root (for example after the engine was destroyed) instead of selecting nothing.

### Added

- `IEngineFactoryResult.services`: the engine's services, for attaching a controller by hand. Type `IEngineServices` is exported from `eligius` and `eligius/runtime`.

### Fixed

- With several engines on one shared eventbus, `requestAction`, `DOMEventListenerController` and `KeyboardController` could get another engine's action with the same name (the newest engine's), and `selectElement`, `reparentElement` and `KeyboardController` searched the first engine's root. Each engine now looks up its own actions and root.

## 4.2.0

### Added

- `IEngineActionError.operationPath`: the operations between the failing action and the failing operation, outermost first. Entry 0 is an operation of the failing action itself (for a failure inside a called action, the `startAction` or `endAction` that called it), each further entry is an operation of the action the previous entry started, and the last entry is the failing operation, the same as `operationSystemName` and `operationIndex`. Before, a failure inside a called action reported only the innermost operation and its index, which is ambiguous when the caller has the same operation at the same index (most actions start with `selectElement`). The message of a nested failure now ends with `, reached through 'startAction' (index 2)` and the like. Every action frame the error passes through adds exactly one entry, also across awaited operations. New type `IOperationPathEntry`; `IOperationErrorContext.operationPath` carries the path on the raw error.

## 4.1.0

### Added

- `createImporter(resources)` builds a resource importer from explicit maps (`operations`, `controllers`, `providers`, `functions`, `templates`, `json`, and `engines`, which defaults to `{EligiusEngine}`), with the shape checks and "did you mean" hints of `EligiusResourceImporter` but without referencing the built-in operations and controllers. A bundler can then drop every operation and controller a presentation does not name.
- `eligius/runtime` entry: everything `eligius` exports except the fluent configuration API and `EligiusResourceImporter`, both of which keep every operation alive. It is built together with the main entry, so the two share one copy of every module. Types: `IImporterResources`, `TEngineClass`, `TProviderClass`.
- `package.json` declares `"sideEffects": false`. The `...ByType` methods of the fluent API still work with Vite 8, webpack 5 and esbuild (checked by `specs/007-aot-compiler/phase-2/measure.mjs`).
- Measured on a 15-operation sample deck, minified and gzipped with jQuery external: `EligiusResourceImporter` 59.2 KB, `createImporter` from `eligius/runtime` 28.1 KB with Vite 8 (webpack 5: 58.9 KB to 28.3 KB; esbuild: 60.0 KB to 29.0 KB). See the README section "Smaller bundles".
- `eligius/lint` entry: `lintConfiguration(configuration, options)` checks a configuration in plain Node, without a DOM and without running it. It runs the real `ConfigurationResolver` with stand-ins for the operations, controllers and providers, so every error `createEngine` would throw is reported with the same message and JSON path (`E001`), and then checks every operation list: control-flow blocks that do not nest (`E101`), missing required properties (`E111`/`W111`), literals outside their union (`E120`), `when` expressions that do not parse (`E130`/`E131`), forbidden property chain segments and `__proto__` keys (`E140`/`E141`), `setData` targets (`E160`/`W160`), unknown `requestAction` names (`E310`), dependencies and reads that nothing provides (`W110`, `W151`) and property chains in fields the operation does not resolve (`W150`). Options declare custom operations, controllers, providers, functions, templates and JSON names. See the README section "Linting configurations".
- `ConfigurationResolver` reports control-flow blocks that are not well formed (an `endWhen` without a `when`, an `endWhen` that closes a `forEach`, an `otherwise` inside a `forEach`, a block that is never closed, `breakForEach` outside a loop) as warnings on the console, or through the new `onWarning` constructor option (`IConfigurationResolverOptions`, `IConfigurationWarning`), while still resolving the configuration. The interpreter runs them as before: such an action fails at runtime or runs with the wrong scope. **They become configuration errors in the next major version.** `findFlowControlProblems` (exported from `eligius/lint`) is the shared scan.

### Performance

- Property chains, `when` expressions and `setData` targets are parsed once and cached (`src/operation/helper/chain-cache.ts`, `expression-cache.ts`). Before, every execution split, lower-cased, bracket-expanded and safety-checked the chain text again. Error messages are unchanged. The caches are bounded and are cleared when the last engine is destroyed, like the global data store.
- `deepCopy` assigns plain keys instead of defining them and creates its cycle map only when nested data appears, about 3x faster on typical configured operation data. The result is identical, including an own `__proto__` key staying a data property.
- The block scans of `when`, `otherwise`, `forEach`, `breakForEach` and `continueForEach` share one allocation-free implementation (`src/operation/helper/flow-control-index.ts`).
- Measured with `npm run bench`: a 13-operation action with a 20-item `forEach` runs in 0.095 ms instead of 0.194 ms (2.0x), the same action without the loop in 0.012 ms instead of 0.016 ms, and a 200-item loop in 0.79 ms instead of 1.58 ms. See specs/007-aot-compiler/measurements.md.

### Internal

- A differential test harness (`src/test/differential/`) runs 32 pinned interpreter quirks and 1000 fuzzed operation lists per run through both the interpreter and a pinned copy of the previous one, and requires identical data, traces, errors and globals. fast-check is a new devDependency.
- `src/operation/helper/find-matching-operation-index.ts` is removed; it was not exported.
- `npm run test:published` builds and then runs `src/test/published/`, which imports the built package through its own `exports` map and checks that `eligius` and `eligius/runtime` share every module. `npm run check:types` covers the runtime entry.

## 4.0.0

`VideoPositionSource` plays media with the browser's own `<video>` element, and Eligius no longer depends on video.js in any form. video.js 10 removed the player API that 3.x used, so the integration could not be upgraded. Read the breaking changes and the migration steps before upgrading from 3.x.

### Breaking Changes

- **`VideoPositionSource` drives a native `<video>` element instead of a video.js player.**
  - Was: `init()` loaded the optional `video.js` 8 peer dependency with a dynamic `import()` and created a video.js player. The `<video>` moved into a wrapper `div.video-js` (the video itself became `.vjs-tech`), with video.js UI components such as the poster image, loading spinner and big play button (hidden while controls are off), and default dimensions from video.js's injected `vjs-styles-defaults` style.
  - Now: `init()` appends `<video id="video-…" class="eligius-video" preload="auto" playsinline>` with one `<source src type>` per entry of `sources` to the first element matching `selector`. There are no controls, no wrapper elements and no styles; size the element with CSS.
- **`options` is removed from `VideoPositionSource`.** It passed video.js player options through.
  - Was: `{"systemName": "VideoPositionSource", "selector": "#video", "options": {"sources": [...], "poster": "..."}}` was accepted, and `options.sources` counted as the required sources.
  - Now: `ConfigurationResolver` throws `Invalid configuration at <path>.options: VideoPositionSource no longer accepts 'options' ...` for an `options` key on a `VideoPositionSource` in `timelineProviderSettings.<type>.positionSource` or in a timeline's `positionSource` override, including an override without `systemName` that inherits `VideoPositionSource` from its type. The JSON schema rejects it wherever `systemName` is `VideoPositionSource`. `VideoPositionSourceConfig` no longer has the property, and `init()` rejects when the source is constructed directly with `options`. Other position sources may still take an `options` key.
- **No streaming player.** HLS (`.m3u8`) and DASH (`.mpd`) used to play through video.js's streaming engine. VideoPositionSource no longer ships one: HLS and DASH play only where the browser supports them natively, which is not portable. Stay on 3.x if you need them.

#### Migrating from 3.x

1. Remove video.js unless your application uses it elsewhere: `npm uninstall video.js`, and remove imports or `<link>` tags of `video.js/dist/video-js.css`. Bundles or loaders that import `video.js` only for Eligius can drop that import.
2. Move `sources` and `poster` out of `options` into the position source settings and delete `options`, in `timelineProviderSettings` and in timeline `positionSource` overrides.

   3.x:
   ```json
   {"systemName": "VideoPositionSource", "selector": "#video", "options": {"sources": [{"src": "/intro.mp4", "type": "video/mp4"}], "poster": "/intro.jpg"}}
   ```
   4.0.0:
   ```json
   {"systemName": "VideoPositionSource", "selector": "#video", "sources": [{"src": "/intro.mp4", "type": "video/mp4"}], "poster": "/intro.jpg"}
   ```
   The other video.js options have no replacement in the configuration; delete them. That includes `controls`, `muted`, `loop`, `playsinline`, `fluid`, `aspectRatio`, `techOrder`, `crossOrigin` and plugin options.
3. Replace CSS that targets `.video-js`, `.vjs-tech` or `.vjs-*` with rules for `.eligius-video`, for example `#video .eligius-video {width: 100%; height: auto;}`. Eligius gives the element no size.
4. Replace code that used the video.js player API (`videojs.getPlayer(...)`, `videojs.players`, player plugins, `player.*` calls) with the `HTMLVideoElement`: after the timeline's `init()`, `document.querySelector('#video video.eligius-video')`. There is no configuration for controls; host code can set `video.controls = true` on that element.
5. Make sure every `type` is a real MIME type the browser recognises (`video/mp4`, `video/webm`, `audio/mpeg`, ...), and list sources in order of preference. A source whose `type` the browser reports it cannot play is left out without being fetched; the browser plays the first remaining source it supports and falls back to the next when one fails. Replace `.m3u8` and `.mpd` sources with progressive files, or stay on 3.x.
6. Playback still starts unmuted, as with video.js, so a browser autoplay policy can still reject it with `NotAllowedError`; start playback from a user gesture as before.

Configurations (and Eligian programs) that already use `selector`, `sources` and `poster` need no change. Audio sources (`audio/mpeg`, `audio/ogg`, ...) still play through `VideoPositionSource`; the `<video>` element shows no picture for them, and no poster unless one is set.

### Added

- **`loadTimeout` for `VideoPositionSource`**, in milliseconds (default `30000`, `0` disables it). `init()` rejects with `VideoPositionSource: failed to load video (<sources>): no source became playable within <n> ms` when no source has become playable by then. Without it, media the browser accepts but never finishes loading or reports as failed (seen in WebKit with a WebM it reported it could play) left `init()`, and so `engine.init()`, pending forever; 3.x behaved the same.

### Removed

- `video.js` from `peerDependencies`, `peerDependenciesMeta`, `devDependencies` and the build externals.
- `VideoPositionSourceConfig.options`, and the `init()` error "VideoPositionSource requires the optional peer dependency 'video.js'".

### Changed

- **Source fallback.** In 3.x the first `error` of the player rejected `init()`, even when a later source might have played. In 4.0.0 the browser falls back to the next `<source>`, and `init()` rejects with `VideoPositionSource: failed to load video (<sources>): none of the sources could be played` only when no source is left, with the browser's message (or `MediaError code <n>`) on a media error, and at once with `... none of the sources has a type this browser can play` when no `type` is playable.
- **Source entries are checked.** `init()` rejects an entry without a non-empty `src`, naming `sources[<i>].src`. An entry without `type` is passed to the browser without a `type` attribute, so the browser detects the format (video.js guessed the type from the file extension).
- **`playsinline`.** The video element has `playsinline`, so iOS Safari plays inline instead of switching to fullscreen.
- **Native looping is never used.** In 3.x a `loop` set on the source before `init()` turned on video.js's own looping, which emitted no `end`/`start` boundaries. In 4.0.0 the source always loops itself and emits both. The engine sets `loop` after `init()`, so engine users see no difference. A boundary listener that pauses or stops the source during the loop now prevents the replay.
- **Init retries.** A failed `init()` removes the element, so the engine's retry starts with one fresh element. A second `init()` returns the first one's result instead of appending a second element, and `init()` after `destroy()` rejects.
- `VideoPositionSource.getDuration()` returns 0 instead of `NaN` until the media metadata is loaded, then the media duration (`Infinity` for unbounded media).
- `VideoPositionSource.seek()` settles at once with the media's current time when the media has a fatal error or nothing is seekable, instead of waiting for a `seeked` event that never comes. A seek before the media metadata has loaded resolves at once with the requested position, and playback starts there (video.js deferred it and resolved on a later `seeked`). Once the metadata has loaded, a seek waits for `seeked` as before.
- `VideoPositionSource.destroy()` releases the media (pauses, removes the sources, aborts the download, removes the element) and drops registered container-ready callbacks.
- A `VideoPositionSource` `selector` that matches several elements gets one video element, in the first match (3.x appended a `<video>` to every match and played the first).

## 3.1.0

### Added

- **`KeyboardController`** runs actions on a key press, for example `{"keys": "ArrowRight", "actions": ["NextChapter"]}` on the timeline container. `keys` uses hotkeys-js syntax (`'right'`, `'shift+right, space'`), and the `KeyboardEvent.key` names of the same keys work too (`'ArrowRight'`, `'Escape'`, `'PageDown'`). Unknown key names throw in `init`. The actions run in order like those of `DOMEventListenerController` (`end:` prefix, `actionOperationData`, a failure skips the rest and goes to `reportError`) and receive `eventTarget` and `eventKey`. With `scope: 'document'` (the default) it listens while the focus is inside the engine root or nothing has focus; with several engines one engine handles an unfocused press, chosen like the play toggle. With `scope: 'element'` it listens only while the focus is inside the selected element. Presses in `input`, `select`, `textarea` and contenteditable elements, and key repeats, do not run the actions.
- **`DOMEventListenerController` passes `eventKey`** (`KeyboardEvent.key`) next to `eventTarget` for key events.
- **`KeyboardStepSource.setEngineRoot()`**, which `EligiusEngine` calls for every source it wires, so the source knows which engine's KeyboardControllers it yields to.

### Changed

- **A `KeyboardController` takes a shared key over from the play toggle and from `KeyboardStepSource`.** When its keys include the engine's play toggle hotkey (space by default) or a key the engine's `KeyboardStepSource` binds (the arrow keys, `shift+left`/`shift+right`, `home`, `end`), a press the controller handles runs its actions and no longer also toggles playback or steps the timeline. Presses the controller ignores still do. A `KeyboardStepSource` used without an engine handles every press of its keys, as before.

## 3.0.1

### Fixed

- **Operation metadata used parameter types that `TParameterTypes` did not list.** Since 3.0.0 the generated metadata of `replaceString.pattern`, `replaceText.searchPattern` and `splitString.delimiter` used `ParameterType:RegExp`, and `setElementContent.template` used `ParameterType:Element`, `Text`, `Comment`, `Document` and `DocumentFragment`. These six names are now members of `TParameterTypes`. They map to the JSON type `object` for `@type` tags: these values reach an operation at runtime, through the operation data of an earlier operation. TypeScript consumers that hold a `Record<TParameterTypes, ...>` must add entries for the new names.
- **The metadata generator fails on an unknown parameter type.** `npm run metadata` now stops with an error naming the property and its TypeScript type (or `@type` tag) when a type maps to a name outside `PARAMETER_TYPES`, instead of writing that name into the metadata. A test checks every operation and controller metadata type against the list.

### Added

- **`PARAMETER_TYPES`**, the runtime list of every `TParameterTypes` value, exported from `eligius` and `eligius/metadata` (not from the `metadata` namespace, which still holds only metadata functions). `TParameterTypes` is derived from it.

## 3.0.0

Release from two full codebase audits (reports in `specs/main/codebase-audit-report.md` and `specs/main/codebase-audit-report-2.md`). About 190 confirmed bugs are fixed, each with a regression test, and the second audit's improvements, optimisations, expansions and test gaps are done. Major release because of the breaking changes below; read them before upgrading from 2.x.

### Breaking Changes

- **`EligiusEngine` no longer wires itself to the eventbus.** The engine and `EngineEventbusAdapter` both handled eventbus commands and both broadcast engine events, so every command ran twice (play-toggle cancelled itself) and every event was sent twice. The adapter is now the only owner.
  - Was: a directly constructed `new EligiusEngine(...)` answered `timeline-play-request`, `timeline-pause-request`, `timeline-stop-request`, `timeline-seek-request`, `timeline-play-toggle-request` and `request-timeline-uri`, and broadcast `timeline-*` events.
  - Now: connect `new EngineEventbusAdapter(engine, eventbus).connect()` yourself. `EngineFactory.createEngine` already does this, so factory users need no change. Callback-style queries (`request-engine-root`, `request-current-timeline-position`, `timeline-duration-request`, and so on) still work without the adapter.
- **Each engine gets its own eventbus.** `EngineFactory.createEngine` now creates a fresh eventbus per engine unless `options.eventbus` is passed, so engines on one factory no longer answer each other's requests. Pass a shared `options.eventbus` to keep the old sharing; the factory warns when a second live engine uses it.
- **Stricter configurations.** These were accepted before and now throw with the JSON path: a timeline type without a `timelineProviderSettings` entry, a `config:` placeholder that resolves to `undefined`, a `template:` or `json:` name the importer does not have, a missing operation list, `duration.end` lower than `start`, controller or class names used as operations, unknown `when` operands, and unknown navigation ids. The JSON schema now requires operation `id`.
- **Requires `"DOM"` in the consumer's TypeScript `lib`.** The DOM-free entries no longer need jquery or lottie-web types, but their declarations still use DOM types such as `HTMLElement`.

### Added

- **Engine error event.** `EligiusEngine` emits `error` with an `EngineActionError` (action name, id, phase, cause, and the failing operation's `systemName` and index) when an action it starts or ends fails. `EngineEventbusAdapter` forwards it as the public `engine-error` eventbus event. Without listeners the message is logged.
- **`eligius/configuration-api`**, a DOM-free entry for the fluent `ConfigurationFactory`, so build tools can create configurations in plain Node. The `...ByType` methods need the main `eligius` entry; elsewhere use the name-based methods.
- **`Eventbus` option `onHandlerError`** to observe errors thrown or rejected by handlers, listeners and interceptors.
- **Compound `when` conditions:** `&&`, `||`, `!` and parentheses with standard precedence and short-circuit evaluation, through a small parser (no `eval`). A bare operand is tested for truthiness.
- **Self-contained type declarations** for all three package entries. `eligius/metadata` and `eligius/configuration-api` type-check without jquery or lottie-web; the main entry references `@types/jquery` (new optional peer). `npm run check:types` verifies this against throwaway consumers under NodeNext, Bundler and Node10 resolution, and CI runs it.
- Events `engine-command-error` and `request-translation`; `IEventbus.reportError`; typed requests through a generated `RequestMap`.
- `IEngineFactoryOptions.engineOptions` (`maxCatchUp`) and `playToggleHotkey` (`string | false`); `IPlaylist.hasItem?`; `sources` in `IPositionSourceConfig`; `ILocaleLoaderOptions.timeoutMs` and `signal`; the `clearJsonCache` export.
- Navigation entries can carry a `timelineUri`, so NavigationController and RoutingController drive timeline switches. KeyboardStepSource `timeline-switch` mode is handled by the engine.
- `animateWithClass` option `includeDescendants`.
- **Per-timeline position sources.** Optional `positionSource` and `containerProvider` on each timeline, merged over `timelineProviderSettings[type]` (a different `systemName` replaces the type settings). One configuration can mix a RAF intro with scroll or keyboard chapters, scroll different containers, and give mediaplayer timelines different videos. Fluent API: `ConfigurationFactory.setTimelinePositionSource()` and `setTimelineContainerProvider()`.
- **Configurable input bindings.** `IEngineFactoryOptions.input` with `playToggle` (`string | false`), `resize` (`boolean`) and `scope` (`'document' | 'engineRoot'`), plus the types `IEngineInputOptions` and `TEngineInputScope`.
- **Custom resource registration.** The `EligiusResourceImporter` constructor accepts `{operations, functions, controllers, templates, json, override}`. Registered entries are shape-checked, cannot shadow a built-in without `override: true`, and appear in `getOperationNames()`, `getControllerNames()`, the new `getFunctionNames()` and every "did you mean" hint. `ConfigurationFactory` options take `customOperations`, so the fluent API (including `eligius/configuration-api`) can author custom operations. New types `IEligiusResourceRegistrations`, `TControllerClass`, `TRegisteredResourceKind` and `IConfigurationFactoryOptions`. See the new README section "Extending Eligius".

### Changed

- **lottie-web and video.js are optional peer dependencies**, loaded on first use by `LottieController` and `VideoPositionSource`. Install them yourself if you use Lottie or video timelines; npm no longer installs them automatically. `LottieController.attach()` now always returns a Promise.
- **Eventbus error isolation.** A handler, listener or interceptor that throws or rejects during a broadcast no longer stops the remaining handlers or throws into the broadcaster. The error is logged with the event name and topic and passed to `onHandlerError`. Request responders still throw to the requester.
- **Event actions report failures.** `ActionRegistryEventbusListener.handleEvent` returns the started actions' promise, so a failing event action is reported through the eventbus error path instead of becoming an unhandled rejection. `IEventbusListener.handleEvent` may now return a promise.
- **Ordering.** Within one position update, starts wait for that update's ends to finish.
- **Unknown names fail loudly.** `EligiusResourceImporter.import` throws for unknown system names with a "did you mean" hint, instead of returning `{name: undefined}`. `customFunction` and `getImport` throw an error naming the operation and the unknown name. Unresolvable `template:` and `json:` placeholders name the placeholder.
- The fluent API and the name providers validate names against the generated metadata instead of importing the operation and controller implementations.
- **Transport commands are serialised.** `init`, `start`, `seek`, `switchTimeline` and `stop` run in call order; a later seek, stop or destroy supersedes a running seek, and nothing resumes after `destroy()`. `seek` and `switchTimeline` resolve once starts have begun, and `start`/`pause` emit only on a real state change.
- `RafPositionSource` defaults to a 100 ms tick (was 1000 ms), matching the documented 0.1 s precision. Scroll seeks are instant. KeyboardStepSource no longer changes the global hotkeys-js scope. Position-source registration methods may return an unsubscribe function.
- `Action` no longer logs failures; the engine reports them through its `error` event and logs message and cause when nobody listens.
- `startAction` and `endAction` give the inner action its own copy of the operation data, so its changes no longer flow back into the caller. `deepCopy` keeps class instances by reference.
- Variables set with `setVariable` or `setData` inside `when` and `forEach` blocks persist for the whole action.
- `LocaleManager.t()` returns `''` for namespace keys and non-string results; `$ref` locales time out after 30 s and are normalised before caching.
- Fluent API: duplicate action names throw, operation data is copied on the way in, name providers return arrays, and `addEndOperation`/`addStartOperation` type-check the data for the named operation.
- Many operations validate their input and throw named errors (`reparentElement`, `saveToStorage`, `replaceString`, `calc`, `math`, `modifyDimensions`, `requestAction`, `getControllerInstance`, `invokeObjectMethod`).
- Operation `@output` properties are optional and `@required` tags were corrected, so the generated JSON schema changed.
- `timelineProviderSettings`, or a type's entry in it, is no longer required when the timelines name their own `positionSource.systemName`.
- With several engines on one page and nothing focused, a play-toggle key press toggles one engine (the one last clicked or focused, otherwise the first created) instead of all of them.
- After a source is activated (start, resume or timeline switch), the engine reconciles its first reported position like a seek. A scroll container scrolled while its timeline was not playing no longer starts and ends every action between the old position and its offset.
- `getControllerInstance.systemName` accepts registered controller names.

### Security

- `LabelController` and `SubtitlesController` sanitize translation and subtitle text before inserting it. Inline formatting (`<br>`, `<strong>`, `<em>`, `<span>`, http, https, mailto and relative links) still renders; scripts, event handlers, `javascript:` and `data:` URLs, images, iframes and SVG are removed. `LabelController` refuses `on*` and `srcdoc` as `attributeName` and only writes safe URLs to URL attributes such as `href`.
- Configured operation data with its own `__proto__` key is rejected with an error naming the operation, instead of replacing the prototype of the running operation data.
- `invokeObjectMethod` only calls application code: plain objects and app class instances, never native or jQuery functions, host objects or `window`. Property chains can no longer reach the global object.
- `__proto__`, `constructor` and `prototype` keys are rejected or dropped at every depth: configured operation data, `extendController`, global and variable names, `getFormData` fields, and `getConfiguration(callback)` through `syncInPlace`.
- `reparentElement` rejects HTML and resolves its selector inside the engine root.
- `createElement` and `setElementAttributes` refuse event-handler (`on*`) and `srcdoc` attributes, and `javascript:`/`vbscript:` URLs in URL attributes such as `href`, `src`, `action` and `formaction`; `createElement` refuses `script` elements. Configurations that wrote `onclick`-style attributes through these operations now fail.
- `setElementContent` string templates are inserted as HTML and may run scripts; they must come from configuration or the importer, never from user data. Build content from user data with `createElement`.

### Performance

- Actions no longer deep-copy empty or primitive-only operation data on every execution, and `forEach` copies a literal collection once per loop run instead of once per iteration, so the cost grows with n rather than n².
- Ticks that cross no action boundary allocate nothing; the engine root is cached; `forEach` resolves a property-chain collection once per loop; ProgressbarController skips unchanged DOM writes; SubtitlesController finds the current subtitle in constant time while playing; `animationInterval` cancels its timer and frame on abort.

### Behaviour changes that may surface in existing configurations

- `ConfigurationResolver` now throws on unknown operation names, with the JSON path and the closest known name, and on duplicate action names. Such configurations were already broken at runtime.
- `LocaleManager.loadLocale` throws on unresolved `{$ref}` data; `EngineFactory` now resolves `$ref` locales itself (see Fixed).
- `LocaleManager.setLocale` with a locale that is not loaded falls back to the default locale with a warning.
- Property chains (`$operationdata`, `$globaldata`, `$scope`, `setData`, `invokeObjectMethod`) reject `__proto__`, `prototype` and `constructor` segments.
- `createElement` treats `text` as plain text. Use `setElementContent` for HTML.
- `animateWithClass` erases `className` and `removeClass`; `loadFromStorage` and `saveToStorage` erase `key`, matching their `@erased` tags.
- `loadJson` rejects on HTTP error statuses and returns copies of cached data. HTTP operations accept 204 and empty bodies.
- `clearStorage` throws on an empty or blank key instead of clearing all storage.
- `when` unquotes string literals and throws on an invalid expression.
- `engine.init()` rejects when a video fails to load, a container selector matches nothing, or a `$ref` locale fails to load. `engine.start()` rejects when autoplay is blocked. All of these used to hang or fail silently.
- Keyboard timelines emit `end` when stepping onto the end and no boundary on a backward wrap.
- A first timeline with `loop: true` now loops; before, `loop` was only applied on a switch.

### Deprecated
- Events `request-video-url`, `before-request-video-url`, `navigate-to-video-url`, `video-complete`, `request-video-cleanup`, `request-current-video-position`, `request-label-collections` and `request-label-collection` (the engine does not handle them; use navigation `timelineUri` and the timeline events).
- `EligiusEngine.sortTimelines`, `EligiusEngine.sortActionsPerPosition`, `Action._initializeScopeStack`, the default `scopeStack` of `executeOperation`, `SubtitlesController.actionLookup` and `subtitleDurations`, `LottieController.labelData` and `serializedIEData`, and the `iefallback` setting (now ignored).
- `IEngineFactoryOptions.playToggleHotkey` and `IEngineInputAdapterOptions.playToggleHotkey`; use `input.playToggle`.

### Fixed

- **Clock and dispatch.** `RafPositionSource` used the absolute frame timestamp as elapsed time and lost its position on resume and seek. Actions only fired when a position exactly equalled a configured key, so video, scroll and keyboard timelines and any skipped frame missed them. Dispatch now uses interval crossing over a schedule sorted once at init, with reconciliation on backward jumps, and start-only actions can no longer start twice.
- **Controller cleanup.** `destroy()` detaches controllers still attached to elements inside the engine root, so their eventbus listeners no longer leak.
- **Lifecycle.** Factory `destroy()` runs end operations before disconnecting adapters, keeps tearing down when one step throws, and removes the engine's event-action listener and interceptor. `stop()` ends active actions. Container providers are initialised and destroyed. The shared global data store is cleared when the last engine is destroyed, and `clearGlobals` is exported.
- **Timelines.** Each timeline gets its own position source and duration. `switchTimeline` initialises and wires the target source, honours the start position (also when looping) and resolves only once playback is set up.
- **Locale.** `language-change` no longer recurses. External `{$ref}` locale files are loaded by `EngineFactory`, and `init()` waits for them. `LocaleLoader` binds `fetch` and handles diamond references. `loadLocale` deep-merges.
- **Eventbus.** Broadcast iterates a snapshot, `once()` removes itself before running, and each event action gets its own operation data.
- **Operations.** `breakForEach`/`continueForEach` work inside `when` blocks. Nested `when` without `otherwise` no longer skips the outer branch. `customFunction` accepts non-promise returns. `startAction` settles without `actionOperationData`. `deepCopy` keeps functions, jQuery objects and DOM nodes. `reparentElement` keeps jQuery data and controllers. `createElement` no longer builds HTML from strings. Large `forEach` loops no longer overflow the stack. Smaller fixes in `animate`, `compareDate`, `formatDate`, `formatText` and `replaceText`.
- **Controllers.** Subtitles show at fractional positions. Lottie no longer creates its animation twice and destroys it on detach. Navigation and routing handle unknown hashes, build menus without HTML strings and can be re-attached. `RoutingController` listens for `popstate` with `addEventListener` instead of overwriting `window.onpopstate`, so it no longer replaces the host page's handler. `DOMEventListenerController` removes only its own handler. The progress bar handles zero durations, measures clicks against its container, and follows `timeline-duration` instead of requesting the duration on every tick.
- **Fluent API.** `ConfigurationFactory.getConfiguration(callback)` applies the callback's result in place instead of swapping in a copy, so editors that are still open keep editing the factory's configuration. The action and operation editors do the same.
- **`endAction`** always settles: it rejects with a named error when `actionInstance` is missing, and no longer hangs with an unhandled rejection when `actionOperationData` is omitted.
- **Position sources.** Video init and seek settle on errors and destroy; readiness uses `playing` instead of the non-existent `firstplay`. Scroll picks up existing scroll on activate and reaches its end boundary with fractional offsets.
- **Configuration and tooling.** Fluent API editors write back to the factory configuration. The schema generator covers every exported operation, no longer marks `@dependency` properties required, and keeps the definitions it references. Metadata generators handle optional properties, keep `@private` events in `EventMap`, and exit non-zero on failure. Operation and controller READMEs show descriptions and only link to existing schemas.
- **Second audit (75 confirmed bugs, report in `specs/main/codebase-audit-report-2.md`).** Overlapping seek, switch, stop and start leaving stale actions; pending switches resuming after `destroy()`; failing actions leaving half-finished seeks; failed source init cached as prepared; the RAF clock losing a tick on early frames and at loop wraps; scroll seeks returning before they land; keyboard steps accumulating float error; stale `activate()` rejections overwriting newer state; video init hanging without `sources`; `animateWithClass` resolving on descendant events or never settling; removed content keeping attached controllers; `validateForm` checkbox and multi-select; duplicate `Content-Type` headers; `once()` handlers that `off()` could not remove; locale `change` handlers not isolated; schema rejecting valid `forEach`, `setVariable` and `log` data; SubtitleImporter dropping ids and line breaks; Navigation and Routing controllers using events the engine no longer handles; MutationObserverController leaking on a second attach; and smaller fixes across controllers, operations and generators.
- The `typesVersions` mapping resolves `eligius/metadata` and `eligius/configuration-api` for Node10 consumers, and the stale `typings` field is removed.
- Calling `engine.destroy()` directly (without the factory's `destroy()`) left the play-toggle hotkey bound.
- Registered JSON and templates whose value is `0`, `''` or `false` were rejected by `getImport` and `customFunction` lookups.
- README: `createEngine` returns `localeManager` (not `languageManager`), and `KeyboardStepSource` is listed with the other position sources.
- **Test-gap pass.** Closing the second audit's 145 test gaps found nine more bugs: an Eventbus or TypedEventEmitter broadcast still called handlers an earlier handler had just removed (including `once()` handlers, which could also run twice on a re-emit); `seek()` overtaken by `switchTimeline()` emitted `seekComplete` and `time` with the previous timeline's position; `engine.destroy()` called directly on a factory-created engine left its adapters, resize listener, eventbus registrations and action lookup behind and never lowered the live-engine count; `SubtitlesController.detach` left its subtitle on screen; `setElementContent` silently ignored an unknown `insertionType`; `ConfigurationFactory.createEventAction` could not set `eventName` (now `createEventAction(name, eventName?, eventTopic?)`); and the events metadata generator merged two event interfaces with the same name instead of failing.

## 2.2.1
  - Fixed: Locale types has some circular reference warnings

## 2.2.0

### Breaking Changes

- **Complete removal of legacy label system**
  - Deleted `LanguageManager` class and `language-eventbus-adapter.ts`
  - Removed `ILanguageLabel` and related types from `src/types.ts`
  - Removed `labels` property from `IEngineConfiguration`
  - Removed `addLabel`, `removeLabel`, `editLabel` methods from `ConfigurationFactory`
  - Migration: Replace `labels` array with new `locales` configuration object (see New Features)

- **LabelController now uses `translationKey` instead of `labelId`**
  - Was: `{ labelId: 'myLabel' }` referencing `ILanguageLabel.id`
  - Now: `{ translationKey: 'nav.home' }` using dot-notation keys into locale data
  - Migration: Update all LabelController configurations to use `translationKey`

- **IEngineFactoryResult.languageManager renamed to localeManager**
  - Was: `const { languageManager } = factory.createEngine(config)`
  - Now: `const { localeManager } = factory.createEngine(config)`
  - The returned object now implements `ILocaleManager` interface

### New Features

- **Rosetta-based Locale System**
  - New `LocaleManager` class wrapping the rosetta library (~300 bytes)
  - Supports nested translation keys with dot notation: `t('nav.home')`
  - Supports array key notation: `t(['nav', 'home'])`
  - Supports interpolation: `t('greeting', { name: 'John' })` → "Hello John!"
  - Function values in translations for dynamic content
  - Event-based locale switching with `on('change', handler)`

- **External Locale File Loading**
  - New `LocaleLoader` class for loading external JSON locale files
  - Uses `$ref` syntax: `{ "en-US": { "$ref": "./locales/en-US.json" } }`
  - Parallel loading with `loadAll()` method
  - URL caching to avoid redundant fetches
  - Circular reference detection with descriptive error messages

- **Inline Locale Configuration**
  - New `locales` property in engine configuration for inline translations
  - Example:
    ```json
    {
      "locales": {
        "en-US": { "nav": { "home": "Home" } },
        "nl-NL": { "nav": { "home": "Thuis" } }
      }
    }
    ```

- **Debug Mode for Missing Translations**
  - Enable with `{ debug: true }` in LocaleManager options
  - Console warnings for missing translation keys
  - Console warnings for missing interpolation variables

- **New Eventbus Events**
  - `request-translation`: Retrieve translations via eventbus
    - Usage: `eventbus.request('request-translation', 'nav.home')` → "Home"
    - Supports interpolation: `eventbus.request('request-translation', ['greeting', { name: 'John' }])`

- **LocaleEventbusAdapter**
  - Bridges LocaleManager to/from eventbus
  - Handles `language-change` event forwarding
  - Handles `request-current-language` responses
  - Updates DOM `lang` attribute on locale change
  - Validates locale availability before switching

### New Exports

- `LocaleManager` - Core locale management class
- `LocaleLoader` - External locale file loader
- `ILocaleManager` - Interface for locale manager
- `ILocaleLoader` - Interface for locale loader
- `ILocalesConfiguration` - Configuration type for locales
- `TLanguageCode` - Type for language codes (e.g., 'en-US')
- `TLocaleData` - Type for translation data structure
- `isLocaleReference` - Type guard for `$ref` references

### Schema Generation Improvements

- **Unified TypeScript-based Schema Generator**
  - New `generate-schemas.ts` tool replaces manual schema maintenance
  - Generates all schemas directly from TypeScript type definitions using `ts-json-schema-generator`
  - Configuration schema (`eligius-configuration.json`) generated from `IEngineConfiguration`
  - Operation schemas generated from `I*OperationData` interfaces (72 operations)
  - Run with `npm run generate-schema`

- **Operation Schema References**
  - Configuration schema now uses `oneOf` to reference all operation schemas
  - Enables editor autocomplete for `systemName` values
  - Provides type-specific validation for each operation's `operationData`
  - Operations stored in `jsonschema/operations/*.json`

- **Improved Schema Quality**
  - JSDoc `@type`, `@required`, `@output`, `@erased` annotations mapped to JSON Schema
  - External types (jQuery, HTMLElement, DOM types) filtered to prevent schema bloat
  - Fallback schemas generated for operations with complex generic types

## 2.1.0

### New Features

- **KeyboardStepSource Position Source**
  - New keyboard-based position source for stepping through timeline positions
  - Arrow key navigation: Left/Right to step by `stepSize` (default: 1s), Shift+Left/Right for `largeStepSize` (default: 10s)
  - Home/End keys jump to start/end of timeline
  - Three configurable vertical modes for Up/Down arrows:
    - `timeline-switch`: Emits timeline change requests for playlist navigation
    - `chapter-navigation`: Jumps between marker positions
    - `disabled`: Ignores vertical arrow keys
  - Configurable boundary behavior: wrap (default) or clamp at boundaries
  - Optional `targetElement` to scope keyboard bindings to a specific element
  - Implements `ISeekable` interface for programmatic seeking
  - New exports: `KeyboardStepSource`, `KeyboardStepSourceConfig`, `TVerticalMode`

### Schema Updates

- Updated `raf-timeline-provider-settings.json` to document KeyboardStepSource configuration options:
  - `verticalMode`, `stepSize`, `largeStepSize`, `markers`, `targetElement`, `wrapNavigation`

## 2.0.0

### Breaking Changes

- **Eventbus request pattern replaces callback pattern**
  - Operations and controllers now use synchronous `eventbus.request()` instead of `broadcast()` with callbacks
  - `EngineFactory` now registers handlers via `onRequest()` instead of `on()`
  - Affected operations: `getImport`, `getControllerInstance`, `requestAction`, `customFunction`
  - Affected controllers: `DOMEventListenerController`, `NavigationController`
  - Migration: If you have custom eventbus listeners for `request-instance`, `request-action`, or `request-function`, use `eventbus.onRequest()` and return the value directly instead of using a callback

- **EngineFactory.createEngine() return type changed**
  - Was: `IEligiusEngine` directly
  - Now: `IEngineFactoryResult` containing `{ engine, languageManager, eventbus, destroy }`
  - Migration: Change `const engine = factory.createEngine(config)` to `const { engine } = factory.createEngine(config)`

- **EligiusEngine now uses TypedEventEmitter**
  - Engine events are now subscribed via `engine.on('eventName', handler)` returning an unsubscribe function
  - Eventbus integration is handled by adapters, not the engine directly

- **LanguageManager constructor signature changed**
  - Removed `eventbus` parameter from constructor
  - Now uses `TypedEventEmitter` internally with `on()` method for event subscriptions

- **Removed devtools/diagnostics module**
  - The `@diagnostics` module has been removed entirely
  - Removed `devtools` option from `IEngineFactoryOptions`
  - Diagnostic logging removed from `Action` and `EndableAction` classes

### New Features

- **Adapter Pattern for Clean Separation**
  - New `IAdapter` interface with `connect()` and `disconnect()` methods
  - `EngineEventbusAdapter`: Bridges engine events to/from eventbus
  - `LanguageEventbusAdapter`: Bridges language manager events to/from eventbus
  - `EngineInputAdapter`: Handles external inputs (hotkeys, window resize)
  - Adapters are automatically created and connected by `EngineFactory`

- **TypedEventEmitter Utility**
  - New generic, type-safe event emitter implementation
  - Located at `src/util/typed-event-emitter.ts`
  - Features: type-safe event subscriptions, `on()`, `once()`, `off()`, `emit()`, `removeAllListeners()`
  - Error isolation: one failing handler doesn't break others

- **Pure API for Engine and LanguageManager**
  - `IEligiusEngine` now exposes clean properties: `position`, `duration`, `playState`, `currentTimelineUri`, `container`, `engineRoot`
  - `ILanguageManager` exposes: `language`, `availableLanguages`, `on()`, `setLanguage()`, `getLabelCollection()`, `getLabelCollections()`
  - Both can be used and tested without eventbus dependency

- **Fractional Timeline Position Support**
  - Timeline positions now support fractional values (e.g., `1.3`, `5.7`) for sub-second precision
  - Configure precision via `tickInterval` in `RafPositionSource` settings (e.g., `100` for 0.1s precision)
  - Actions can trigger at fractional start/end times: `{ "start": 1.3, "end": 3.7 }`
  - Engine's `position` property, `seek()` method, and `time` event all support fractional values
  - Video position source already supported fractional positions; RAF source now matches this behavior

### Improvements

- **Better Testability**: Engine and LanguageManager can now be unit tested in isolation without eventbus mocking
- **Clearer Architecture**: Separation of concerns between core logic and eventbus integration
- **Type Safety**: Improved TypeScript types throughout, especially for event handling

## 1.5.3
- Fix metadata generation for controllers
- Refactor all typescript import paths to use path aliases

## 1.5.2
- Bug fixes in VideoJsTimelineProvider
- Removed generateImporterSourceCode and subsequently remove the dependency on node libraries
- Removed a lot of unused libraries and refactored the test suite to remove even more

## 1.5.1

### Fixes
- Export the metadata types

## 1.5.0

### Improvements
- Stricter eventbus typing

### Additions
- Implement MutationObserverController

## 1.4.1

### New Operations (32 atomic operations added)
- **Form Operations**: `getFormData`, `setFormValue`, `validateForm`, `toggleFormElement`
- **Text Operations**: `getTextContent`, `formatText`, `replaceText`, `substringText`, `concatenateStrings`, `splitString`, `replaceString`
- **Storage Operations**: `saveToStorage`, `loadFromStorage`, `clearStorage`
- **Array Operations**: `filterArray`, `mapArray`, `sortArray`, `findInArray`
- **Scroll Operations**: `scrollToElement`, `scrollToPosition`, `getScrollPosition`, `isElementInViewport`
- **HTTP Operations**: `httpPost`, `httpPut`, `httpDelete`
- **Focus/Accessibility**: `setFocus`, `getFocusedElement`, `setAriaAttribute`, `announceToScreenReader`
- **Date Operations**: `formatDate`, `getCurrentTime`, `compareDate`

### Improvements
- **Code Quality**: Eliminated all lint and type errors across entire codebase
- **Type Safety**: Improved generic type handling in operation helpers
- **Standards Compliance**: Applied modern JavaScript patterns (optional chaining, `Number.isNaN`, strict equality)

## 1.4.0

### Breaking Changes
- Renamed `EventListenerController` to `DOMEventListenerController` for clarity

### Improvements
- **Performance**: Optimized timeline operations (O(n²) → O(n), recursive → iterative execution)
- **Type Safety**: Eliminated all `any` usage in core engine files
- **Code Quality**: Standardized controller event management with BaseController pattern
- **Memory Management**: Fixed memory leaks in RoutingController, added comprehensive memory leak detection tests
- **Testing**: Added performance benchmarks and memory leak detection test suites (408 tests, 90%+ coverage)

## 1.2.0

- Renamed operation context to operation scope
- Publish json schema with npm package

## 1.1.7

- Add set-variable operation and add support in the when expression to reference those variables

## 1.1.6

- Previous release was borked, this fixes it.

## 1.1.5
- Stricter typing

## 1.1.4
- Fix esm exports

## 1.1.3
- rename `startLoop` to `forEach`.
- rename `endLoop` to `endForEach`.
- add `setEngine` method to `ConfigurationFactory`.
- switch to esbuild
- Loads of documentation tweaks

## 1.1.2
- Add `SubtitleEditor` to configuration API.

## 1.1.1
- Add `label-editor` to the configuration API.
- Add `addLabels`, `removeLabel` and `editLabel` methods to `ConfigurationFactory`.
- Add `setData` operation.
- `LabelController` can now also optionally assign its label to an element attribute.
- Fix ending actions that are already active within the seek range.
- `EventListenerController`: Add entire event target to operation data instead of the `target.value`.

## 1.1.0
- Refactor of the `ITimelineProviders`. Providers no longer have access to the eventbus, all of that logic is now handled from within the `EligiusENgine`.
- Remove JWPlayer timeline provider. This was very old code, based on an old version of JWPlayer. It'll be revisited when necessary.
- Disable `MediaElementTimelineProvider` for now. There are some bugs while bundling mediaelement which needs some thorough seeing to. For now, focus lies with the `RequestAnimationFrameTimelineProvider`

## 1.0.20
- Fix `otherwise` operation properly finding its matching `endWhen` instance
- `createElement` now ignores attribute values that are undefined

## 1.0.19
- Assign parent context to each nested context.
- Fix expression typing for context values.

## 1.0.18
- Add support for nested control flow logic. I.e. Nested `for` loops, `when`/`otherwise` and a combination of these.

## 1.0.17
- Add `when`, `otherwise` and `endWhen` operations to support if/else control flows
- Add `defaultLanguage` to global data

## 1.0.16
- Add static `extend` and `extendMultiple` methods to `ConfigurationFactory`
- `ActionCreatorFactory.ActionCreator` now correctly returns an `EndableActionCreator`
- Correctly initialize `TimelineProviderSettings` in the editor
- Narrow typing in `addControllerToElement`

## 1.0.15
- Export configuration factory API

## 1.0.14
- Fix reversed execution of actions in the end phase
- Some internal refactoring, renaming and type narrowing

## 1.0.13
- Fix RAF timeline provider broadcast of position zero on the timeline
- Make all operationData properties optional for 'actions' collection in JSON schema
- Add caching of GTK and libjpg dependencies in github build and publish actions

## 1.0.12
- Add setGlobalData operation with unit tests and metadata
- property values can now also resolve to global data. I.e. the value `globaldata.foo` will be resolved from the globals.
## 1.0.11
- Extra check for controller instance serialization
  
## 1.0.10
- Don't serialize controllers in diagnostic messages.
- Several fixes in json schema generator
- Add click handler to Progressbar controller to support scrubbing

## 1.0.9
- Add invokeObjectMethod operation
- Add getQueryParams operation
- Remove propertyName operationData properties from several operations, this needlessly complicated a lot of functionality.

## 1.0.8.1
- Add null check in prepareValueForSerialization

## 1.0.8
- Eventbus registerListener, registerInterceptor and once methods now return remove functions.
- Add more typings for diagnostics
- Add agent listeners for devtools playcontrol events
- Add destroy method to LanguageManager implmentation
  
## 1.0.7.1

- Fix postMessage serializations
## 1.0.7

- try/catch postMessage calls
- Don't fully serialize jQuery objects in postmessage, simply return 'jQuery object' string instead
- Properly serialize message in Diagnostics.send instance

## 1.0.6

- Switch from mousetrap to hotkeys (mousetrap is a dead project)
- Add diagnostic messages to the engine factory and actions (Preparations for the upcoming devtools browser extension)
- Add space press binding in factory startup and clean up in destroy (Was incorrectly added at each engine creation) 
- Improve the RAF based timeline loop (Thank you Jake Archibald: https://gist.github.com/jakearchibald/cb03f15670817001b1157e62a076fe95)

## 1.0.5

- Fix import in resource importer source generator

## 1.0.4

- Add source code generator for resource importers
- Add calc and math operations
- Fix container cleanup on engine destroy
- Improve JSON schema by generating parts of it from the sources and publish it to the github pages

## 1.0.3

- Add github actions for CI and NPM publish
- Add elaborate README and typedoc github pages
- Export metadata functions
- Several bugfixes
- Move examples to separate github repository

## 1.0.2

- Fix all unit tests
- Add documentation to all operations

## 1.0.1

- Some minor bug fixes
- Add Changelog

## 1.0.0

Initial release as Eligius (used to be called Chronotrigger).
Entire Chronotrigger code base ported to Typescript.
