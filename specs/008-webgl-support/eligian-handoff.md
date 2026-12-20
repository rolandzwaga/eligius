# Hand-off: frame-driven animation, canvas renderers, pinned labels and shader templates (Eligius 4.4.0)

Date: 2026-12-20
From: Eligius, branch `feat/webgl-support` (spec 008, phases 1 to 3)
Status in Eligius: done. `package.json` is at 4.4.0 and CHANGELOG.md has the 4.4.0 section; the release is not published or tagged yet. Eligian pins `eligius@4.3.0` (`packages/cli/package.json:63`).

## What Eligius 4.4.0 provides

Spec 008 adds frame-by-frame animation to Eligius in three layers. Nothing in it mentions WebGL except the renderers that hosts write.

- **Frame clock** (phase 1). `engine.onFrame(handler, {phase?, onlyOnChange?})` and `services.onFrame` deliver display-rate frames with a continuous position between position source ticks, one labelled frame per transport transition (`start`, `pause`, `seek`, `switch`, `stop`, `loop`, `complete`, `gap`, `subscribe`, `invalidate`) and `frame.progress(actionName)`. `getActionProgress` and `isFramePositionSource` are exported. Pause is exact.
- **Frame parameters** (phase 2). A per-engine parameter registry (`services.getParameterRegistry()`) and two new operations, `setParameter` and `animateParameter`, drive named parameter targets. `LottieController` has a new `target` property, so `animateParameter` can scrub a Lottie animation from the timeline.
- **Canvas rendering** (phase 3). Hosts register renderer classes under a new registration kind, `renderers`. The new built-in `CanvasController` owns the canvas (layout, device pixel ratio, resize, off-screen skip, context loss and restore, teardown) and drives the renderer from the frame clock. The new built-in `PinnedLabelController` pins translated, sanitised DOM labels to world points or to named anchors that the renderer projects. Built-in controllers no longer leak their configuration keys to later operations. The linter has a new option `customRenderers` and a new code `E320`. Shaders are `template:` resources.

The README sections "Frame clock and action progress", "Declarative frame parameters", "Canvas rendering", "Labels pinned to 3D points", "Shaders as templates" and "Preloading assets" have the full semantics. CHANGELOG.md 4.4.0 lists every break.

## Why this concerns Eligian

- Two new operations and two new built-in controllers reach the DSL through regenerated metadata. Their parameter order is the Eligian positional order and is DSL API from 4.4.0 on.
- `CanvasController` names a renderer class that only the host module can supply. Eligian has no way to declare one today: the extensions import knows `operation`, `controller` and `function` only (`packages/language/src/eligian.langium:168-178`).
- Shaders must travel from `.frag`/`.vert` files in the project to the renderer as `template:` names. Eligian emits no `templates` map today.
- Several interfaces Eligian's test doubles implement gained required members.
- One behaviour change (configuration key erasure) can change what an existing Eligian program does.

## Proposed change in Eligian

### 1. Dependency and generated metadata

- Bump `eligius` to 4.4.0 in `packages/cli/package.json:63` (and wherever else it is pinned).
- Regenerate the operation registry and the controller metadata from `eligius/metadata` (`controllers.generated.js` is imported by `packages/language/src/compiler/operations/host-operations.ts:14`). `setParameter`, `animateParameter`, `CanvasController` and `PinnedLabelController` appear there, and `LottieController` gains `target`.

### 2. Positional orders

The declaration order of the operation data interfaces is the positional order. All of them come from the generated metadata; the table is the contract.

| Call | Parameters, in order | Metadata types |
|---|---|---|
| `setParameter(target, parameter, value)` | all required, all erased | `string`, `string`, `string\|number\|boolean\|array` |
| `animateParameter(target, parameter, from, to, easing?)` | `easing` optional, default `'linear'`; all erased | `string`, `string`, `number\|array`, `number\|array`, literal list of 13 easings |
| `addController("LottieController", url, target?)` | | `url`, `string` |
| `addController("CanvasController", renderer, target?, rendererOptions?, maxPixelRatio?, renderWhenHidden?)` | `renderer` required | `string`, `string`, `object`, `number`, `boolean` |
| `addController("PinnedLabelController", target, anchor, translationKey?)` | `target` and `anchor` required | `string`, `array\|string`, `labelId` |

- `animateParameter`'s `easing` metadata type is the constant list `linear`, `easeInQuad`, `easeOutQuad`, `easeInOutQuad`, `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeInSine`, `easeOutSine`, `easeInOutSine`, `easeInExpo`, `easeOutExpo`, `easeInOutExpo`. Offer them as completions, as for other constant lists.
- `animateParameter` must run in the start operations of a timeline action. It throws at runtime in an event or init action. Eligian could flag that statically (optional).
- `LottieController`'s metadata lists only `url` and `target`, because the Eligius metadata generator reads only an interface's own properties and drops the inherited ones (`src/tools/code-generator/shared.ts:171-186`). That gap is older than 4.4.0. `url` carries no `required` flag in the metadata.
- `PinnedLabelController`'s `anchor` metadata type is `'ParameterType:array|ParameterType:string'`, the same text forEach's `collection` has. `packages/language/src/compiler/operations/metadata-converter.ts:30-44` already splits it into two types.

Example (the `init [...]` block is the proposed syntax of step 3a; Eligian has no such block today):

```eligian
extensions "./host.ts" {
  renderer Globe
}

init [
  selectElement("#stage")
  addController("CanvasController", "Globe", "globe", { fragmentShader: globeFrag }, 2)
  selectElement("#iss-label")
  addController("PinnedLabelController", "globe", "ISS", "labels.iss")
  selectElement("#origin-label")
  addController("PinnedLabelController", "globe", [0, 0, 0])
]

timeline "t" in "#stage" using raf {
  at 2s..6s [
    animateParameter("globe", "cameraDistance", 10, 4, "easeInOutCubic")
  ]
}
```

### 3. Grammar (`packages/language/src/eligian.langium`)

- Add the rule

  ```
  HostRenderer:
      'renderer' name=ActionName;
  ```

  and add it to `HostDeclaration` (:168-169): `HostOperation | HostController | HostFunction | HostRenderer`.
- Renderers take no DSL parameters: their configuration is `rendererOptions`, an object.
- `'renderer'` becomes a keyword. Add it to the keyword-as-identifier alternatives of `ActionName` (:493-495) and `Identifier` (:1000-1009). Keep `RESERVED_KEYWORDS` in `type-system-typir/types/typir-types.ts` and `validators/validation-constants.ts`, and `NAME_RULES` in `eligian-completion-provider.ts`, in sync (the comment at :995-999 lists them). `FeatureName` already accepts every keyword, so `{renderer: ...}` object keys keep working.
- Add a parser regression test that uses `renderer` as an action name, a parameter name and a variable name.
- Regenerate the AST.

### 3a. Open for Eligian: a place for init operations

Canvases belong in init actions (step 4 (e) and README "Attach canvases in init actions"): `engine.init()` then waits for the renderer's `setup`, shader compilation stays out of the ticks, and the canvas and its context live as long as the engine. Eligian has no construct that writes user operations into `initActions`. `compiler/ast-transformer.ts:136-175` emits only the `init-globaldata` `setData` action for program-level variables. `compiler/eligian-map.ts:92` already maps `initActions` back to the source, so errors there can be located.

This is Eligian's decision. Two routes:

- **An init block** (recommended), for example `init [ ... ]` at program level, compiled into one more endable init action after `init-globaldata`. Grammar, transformer, completion and LANGUAGE_SPEC change; `init` must stay usable as an identifier.
- **A timeline action from 0s** (works today, no grammar change): `addController("CanvasController", ...)` in the start operations of a long action and `removeControllerFromElement` in its end operations. Every loop wrap, backward seek past its start and timeline switch then detaches and attaches again, which creates a new canvas, WebGL context and shader programs each time, and `engine.init()` does not wait for `setup`. Acceptable for a demo, not for a presentation.

### 4. Language package

- **`compiler/operations/host-operations.ts`:** add `hostRenderers(context)` beside `hostControllers` and `hostFunctions` (:44-48), `HostModule.renderers` (:107-111) and the matching `renderers: names(isHostRenderer)` in `hostModuleOf` (:115-123).
- **Validators:**
  - (a) The `renderer` argument of `addController("CanvasController", ...)` (the first argument after the controller name) must be a string literal that names a declared renderer, with a did-you-mean hint. Key the check on the controller name: `LottieController` has a `renderer` property too, but it is not in its metadata and means something else (lottie-web's renderer settings object).
  - (b) Declared renderer names join the one flat namespace of operations, controllers and functions: no collision with an Eligius operation or controller (both new built-in names included), a host operation, controller or function, or another renderer. Eligius enforces the same at registration: a renderer name is unique across all kinds, and `override` never applies to renderers.
  - (c) The `anchor` argument of `PinnedLabelController` must be an array literal of numbers (non-empty, finite) or a string literal (non-empty). Named anchors are resolved by the renderer at runtime, so they cannot be checked further; Eligius hides the label and reports the name once when `project` returns `false`.
  - (d) Generalise `validators/operation-call/label-parameter-validator.ts` to any controller parameter typed `ParameterType:labelId`. Today it checks `paramArgs[0]` of `LabelController` only (:132-156); `PinnedLabelController`'s `translationKey` is its third parameter. Since 4.4.0 both are typed `ParameterType:labelId` in the generated controller metadata (`LabelController`'s `translationKey` was `ParameterType:string` until 4.3.0), so the generalised check still covers `LabelController`. Keep a test for `addController("LabelController", "labels.unknwn")` so a metadata change cannot drop it silently.
  - (e) Optional: warn about a `CanvasController` attached in a timeline block. Canvases belong in init actions: a browser keeps about 16 live WebGL contexts per page, shader compilation should not land in a tick, and `setup` holds `engine.init()` until it settles.
- **`compiler/eligius-lint.ts` (`lintCompiledConfig`, :37-46):**
  - pass `customRenderers: host?.renderers ?? []`. The option turns `E320` on: an `addControllerToElement` for `CanvasController` whose literal `renderer` is not in the list is an error at `<operation>.operationData.renderer`, with a did-you-mean hint. With an empty list every literal renderer is reported, which is right when nothing is declared. If validator (a) already reports it at the source, add `'E320'` to `LINT_RULES_CHECKED_BY_ELIGIAN` (:23) to avoid a duplicate.
  - pass the shader template names as `templates` (a list of names is enough), so a misspelt shader is `E001` with a did-you-mean hint. Left out, every `template:` name is accepted.
  - The lint importer also lists the declared renderers through `getRendererNames()`, so a renderer used as an operation `systemName` gives `E001` with the runtime's message ("'X' is a renderer, not an operation: name it in the renderer property of a CanvasController.").

### 5. CLI

- **`dev/host-module.ts`:** `HostRegistrations.renderers` (:14-18) and `renderers: pick('renderers', host.renderers)` in `registrationsOf` (:55-70; widen the `kind` union). The host module exports `renderers = {Globe}` beside `operations`, `controllers` and `functions`.
- **`bundler/runtime-bundler.ts` `generateEntryPoint` (:162-235):** emit a `renderers` map in the `createImporter` call, `renderers: {"Globe": host.renderers?.["Globe"], ...}`, built from the declarations. `extractUsedSystemEntries` (:85-130) cannot see renderer names, because they are operation data, not a `systemName`; emitting every declared renderer is simplest, since the host module is bundled anyway. `CanvasController` and `PinnedLabelController` are found like the other built-in controllers (the `getControllerInstance` `systemName`) and imported from `eligius/runtime`. `PinnedLabelController` imports `LabelController` itself, so a bundle needs no `LabelController` registration for it.
- **`smoke/smoke-runner.ts:236`:** the `registrations` passed to `new EligiusResourceImporter(...)` gain `renderers`.
- **MCP tools:** list renderers in `mcp/tools/project.ts` (:165-166, :486-487) and `mcp/brief/adopt.ts` (:229).
- A `createImporter` without `renderers` makes every `CanvasController` attach reject ("could not retrieve renderer"), so a missing map shows up in the smoke run.

### 6. Shaders: the templates map (owner decision 17a)

Shader code lives in the project, next to the presentation, and reaches the renderer as a template:

1. **Asset type.** Add `shader` for `.frag`, `.vert` and `.glsl`: `utils/asset-type-inference.ts` (`AssetType` :15, `EXTENSION_MAP` :23) and the grammar's `AssetType` (`eligian.langium:227`). `shader` becomes a keyword: add it to `Identifier` and the reserved lists as in step 3.
2. **References.** A shader import referenced in an argument (in practice inside `rendererOptions`) compiles to the string `'template:<name>'`, never to the inlined source. The name must be unique within the bundle; the import name works for one document, a project-relative path also survives library imports.
3. **Bundler and smoke runner.** Emit the shader files as a `templates` map, `{<name>: <file text>}`, passed to `createImporter` (bundle) and `EligiusResourceImporter` (smoke run, `eligian dev`, preview).
4. **Lint.** Pass the same names as the `templates` option of `lintConfiguration` (step 4).
5. **Safety.** Templates are not sanitised. A shader must only reach a renderer: reject a shader import used as a layout, as HTML content or anywhere else that inserts it into the DOM.

At runtime the configuration resolver replaces the placeholders before the renderer's `setup` sees `context.options`. A misspelt name fails at `createEngine` with the JSON path of the placeholder and a did-you-mean hint.

### 7. Behaviour change: configuration key erasure (decision 21)

Every built-in controller now declares a static `configurationKeys` list, and `addControllerToElement` deletes those keys from the accumulating operation data after a successful attach, if the configuration set them in that step or an earlier one of the same list. Values another operation produced (`json` from `loadJson`) stay.

Until 4.3.0 a controller's keys leaked to the next `addController` in the same action. An Eligian program whose second `addController` left out an optional argument and relied on the first one's value now gets the default. Examples: a second `LottieController` without `target` (it used to inherit the first one's, and the registration threw "already registered"), and a second `LabelController` without `attributeName`. The compiler cannot tell a leak from a deliberate omission, so this needs a CHANGELOG line in Eligian, not a migration.

### 8. LANGUAGE_SPEC.md 3.2.5 (extensions import, :535)

- The `renderer Name` declaration, the host module's `renderers` export, and the `IRenderer` contract in short (class with prototype `setup`, `render`, `dispose`; arrow-function fields are rejected; constructed with the eventbus; `contextType` defaults to `'webgl2'`, `'none'` for three.js-style libraries).
- `CanvasController` and `PinnedLabelController` with their positional parameters, point anchors (`[x, y, z]`) and named anchors (`"ISS"`), and the placement rule: the label must be a descendant of the `CanvasController` element with no positioned element in between; offsets go in CSS margins.
- `setParameter` and `animateParameter`, the easings, and `LottieController`'s `target`.
- Shader imports (`import globeFrag from "./globe.frag"`) and their use inside `rendererOptions`.
- Attaching canvases in init actions.

### 9. Test doubles

Required members added in 4.4.0 (phase 3 adds no member to any of them):

- `IEligiusEngine`: `onFrame(handler, options?)` and `requestFrame()`. Engine doubles: `cli/src/__tests__/dev-client.spec.ts:19` and `extension/media/__tests__/playhead.spec.ts:23`, if they are typed as `IEligiusEngine`.
- `IEngineServices`: `onFrame`, `requestFrame` and `getParameterRegistry`. Services doubles: `language/src/compiler/__tests__/else-if.spec.ts:188` and `language/src/compiler/__tests__/runtime-concatenation.spec.ts:68`. Throwing stubs, like the existing `unused(...)` ones, are enough. `createUnavailableServices()` and `createDefaultScope()` from Eligius supply throwing ones.
- `ITimelineAction`: `readonly runId: number` (any hand-written timeline action).
- `LottieController.attach(eventbus, services)`: `services` is required; code that attaches one by hand must pass it.

### 10. Breaking for hosts

`CanvasController` and `PinnedLabelController` are built-in names. `EligiusResourceImporter` rejects a host controller registered under either name unless `override: true` is passed; `createImporter` has no built-in names. Validator (b) and the regenerated metadata catch the clash in a `.eligian` file.

## Tests worth having

1. Parser: `renderer` and `shader` still work as action, parameter and variable names; `extensions "./h.ts" { renderer Globe }` parses.
2. Validator (a): `addController("CanvasController", "Glob")` with `renderer Globe` declared reports did-you-mean `Globe`; `addController("LottieController", ...)` is never checked; a renderer that is not a string literal is an error.
3. Validator (b): `renderer CanvasController`, `renderer selectElement` and a renderer named like a host function are errors.
4. Validator (c): `[0, 0, 0]` and `"ISS"` pass; `[]`, `""`, `["a"]` and `42` fail.
5. Validator (d): an unknown `translationKey` of `PinnedLabelController` (third argument) is reported like `LabelController`'s.
6. `lintCompiledConfig`: an undeclared renderer gives E320 (or nothing, when validator (a) owns it); a misspelt shader gives E001 at the placeholder's source location.
7. Bundler: the entry point has a `renderers` map with every declared renderer and a `templates` map with every shader; a bundle with a canvas and a pinned label runs in the smoke runner.
8. Key erasure: two `LottieController`s in one action, the second without `target`, compile and attach without "already registered".
9. A real-engine test in the style of Eligius' `src/test/integration/canvas-rendering.spec.ts`: renderer `setup` sees the shader source in `options`, `animateParameter` reaches `setParameter`, and a pinned label gets a transform.

## Things to keep in mind

- **Pause is exact** (Breaking in 4.4.0). After `pause()` a RAF or video timeline sits at the exact paused time, not on the 100 ms grid, and the engine emits `'time'` (`timeline-time`) before `'pause'`. Start operations of actions between the last tick and the pause run at pause time. The preview playhead (`extension/media/playhead.ts`) and `smoke/determinism.ts` should not assume grid positions or that `timeline-pause` is the last event of a pause.
- **Video reports its duration before `'end'`.** A media timeline reports one more position, the duration, before it completes or loops.
- **No timeout on `setup`.** A renderer whose `setup` never settles holds `engine.init()`. If the engine is destroyed while `setup` runs, `init` rejects with "CanvasController: detached before renderer setup finished"; the smoke runner should treat that as a teardown, not a program error.
- **No eventbus frame event.** Frames are reachable only through `engine.onFrame` and `services.onFrame`; there is nothing to declare in the DSL for them.
- **jsdom.** jsdom has no canvas contexts, no WebGL and no observers. Eligius' fixtures `src/test/fixtures/canvas-factory.ts` and `observer-factory.ts` show the stubs (`installFakeContexts`, `stubResizeObserver`, `stubIntersectionObserver`, `stubMatchMedia`); the smoke runner's DOM environment needs equivalents before a `CanvasController` can attach there.

## Where to look in Eligius

- `src/controllers/canvas-controller.ts`, `src/controllers/pinned-label-controller.ts` and their generated metadata in `src/controllers/metadata/`
- `src/controllers/types.ts`: `IRenderer`, `IRendererContext`, `ICanvasSize`, `TCanvasContextType`, `TProjectionAnchor`, `IProjectedPoint`, `IProjectionTarget`
- `src/types.ts`: `TRendererClass`, `IEligiusResourceRegistrations.renderers`, `TRegisteredResourceKind`, `IResourceImporter.getRendererNames`, `TControllerClass.configurationKeys`
- `src/operation/set-parameter.ts`, `src/operation/animate-parameter.ts`, `src/util/easing.ts`
- `src/importer/registration-shape.ts` (the renderer shape check), `src/importer/create-importer.ts`, `src/importer/eligius-resource-importer.ts`
- `src/lint/types.ts` (`customRenderers`, `templates`), `src/lint/rules.ts` (`E320`), `src/lint/lint-importer.ts`
- `src/test/integration/canvas-rendering.spec.ts`: an end-to-end scene with two renderers, a Lottie target, two pinned labels and shader templates
- README: "Canvas rendering", "Labels pinned to 3D points", "Shaders as templates", "Preloading assets", "Extending Eligius", "Smaller bundles"
- CHANGELOG.md: 4.4.0
