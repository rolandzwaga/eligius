export const meta = {
  name: 'webgl-support',
  description: 'Design (research, plans, critique, roadmap), replan one phase, or implement one roadmap phase of WebGL support: frame clock, action progress, canvas controller, scene parameters, asset preloading, 3D-pinned labels, shader resources',
  whenToUse: 'Feature work for WebGL in Eligius presentations. Run {mode: "design", date} first; the main agent writes specs/008-webgl-support/ (including roadmap.json) from the result. After the owner approves the roadmap, run {mode: "implement", date, phase: <one phase object from roadmap.json>} once per phase on a feature branch, then commit. When owner decisions invalidate a planned phase, run {mode: "replan", date, phaseNumber, decisions} (6 agents) and splice the returned api_markdown, phase_markdown and phase into roadmap.md and roadmap.json.',
  phases: [
    {title: 'Research', detail: 'design: 3 Sonnet code readers', model: 'sonnet'},
    {title: 'Plan', detail: 'design: 2 planners with opposite angles (core only vs complete)'},
    {title: 'Critique', detail: 'design: 3 adversarial critics (timing, performance, API)'},
    {title: 'Roadmap', detail: 'design: 1 synthesizer writes the roadmap with structured phases and increments (replan: 1 reader, 2 planners, 2 critics, 1 synthesizer for one phase)'},
    {title: 'Implement', detail: 'implement: per increment, one TDD implementer then one independent gate checker, sequential'},
    {title: 'Review', detail: 'implement: 3 reviewers with distinct lenses, then 1 verifier refutes their findings'},
    {title: 'Fix', detail: 'implement: 1 fixer applies confirmed findings and runs the full gates'},
  ],
}

const mode = (args && args.mode) || 'design'
const today = (args && args.date) || 'unknown date'
const ROOT = 'F:\\projects\\eligius\\eligius'
const SPEC_DIR = 'specs/008-webgl-support'

const IDEA = `
THE FEATURE (from the project owner): make it easier to integrate WebGL into Eligius presentations.

Gaps observed in the current engine (verify them, do not trust them):
G1. RafPositionSource ticks every 100 ms by default and quantises positions to that step
    (src/timelineproviders/position-sources/raf-position-source.ts, DEFAULT_TICK_INTERVAL). A WebGL scene driven by
    'timeline-time' would render at 10 fps, or it runs its own clock and drifts on pause/seek/switchTimeline.
G2. A TimelineAction only gets start and end. Nothing reports the normalised progress (0..1) between them, which is
    what drives shader uniforms, camera paths and morphs.

Candidate features, ranked by the assistant (hypotheses, not decisions):
F1. Frame clock: an engine onFrame(position, deltaTime) hook and a matching eventbus event at display refresh rate,
    interpolated between position-source ticks, that freezes on pause and jumps on seek/switchTimeline/stop. Action
    dispatch keeps its 100 ms granularity; only frame subscribers run per frame.
F2. Action progress: every running TimelineAction exposes progress 0..1 derived purely from the timeline position, so
    scrubbing and backward seeks render correctly without extra code.
F3. CanvasController base: canvas creation inside the selected element, devicePixelRatio and timeline-resize handling,
    WebGL context loss/restore, render pausing when the timeline is paused or the canvas is off screen, full release in
    detach. Renderer is host-provided (three.js, PixiJS, raw GL) as a class registered with the importer and created
    through services.createInstance. Eligius takes NO WebGL library dependency.
F4. Scene parameter operations (e.g. setSceneParam / animateSceneParam {scene, param, from, to, easing}) evaluated per
    frame from action progress, so configuration and the Eligian DSL stay declarative; the linter can check parameter
    names against scene metadata.
F5. Asset preloading: textures, models and shaders loaded in init actions with a progress event, so the first frame
    does not stall on texture upload.
F6. DOM labels pinned to 3D points: the host renderer exposes a world-to-screen projection; Eligius moves DOM elements
    (translated text through LabelController / translationKey, sanitised like all inserted text) to the projected point
    every frame, hides them when behind the camera or off screen, and writes only transforms so a frame causes no reflow.
F7. Shaders as template: resources: GLSL source registered through the importer like templates (the existing
    template: mechanism or a dedicated shader key, to be decided) and referenced by name from configuration, so shader
    code lives next to the presentation instead of inside the renderer; the linter checks that referenced names exist.
Later, explicitly out of scope unless a planner makes a strong case: prefers-reduced-motion fallback.

Scope widening (owner decision): F1, F2 and F4 are general frame-by-frame animation infrastructure, not WebGL features. They must
serve canvas 2D, SVG morphing, audio visualisation and scrubbing a LottieController from timeline progress just as well as WebGL,
and their names must not mention WebGL. F3 should accept a 2D context as well as WebGL/WebGL2 unless that costs real complexity.
WebGL is the driving use case and F6/F7 stay WebGL-specific.

Project constraints:
- The only consumer is Eligian (same author). Breaking API changes are allowed without shims; they ship as a MINOR
  version bump and are still recorded in CHANGELOG.md.
- src/metadata.ts, src/configuration-api.ts and src/lint.ts must stay free of jquery and lottie-web, and so must every
  module reachable from src/configuration/configuration-resolver.ts.
- Timeline tick processing must stay under 16 ms; long-running timelines must not accumulate memory.
- jsdom has no WebGL and no real requestAnimationFrame timing: everything must be testable with stubs.
`

const RULES = `
Working rules: repo root is ${ROOT}. Use Windows backslash paths with the file tools. Run npm through PowerShell with
npm.cmd exactly as CLAUDE.md says. Prefer the ts_* navigation tools for TypeScript questions, then read the files you
need in full. Cite claims with file:line. Do not commit, push or switch branches. Your final text IS the return value.
`

const GATES = `GATES (run in this order from the repo root, fix what fails, rerun until all pass):
powershell.exe -Command "cd '${ROOT}' ; npm.cmd run fix ; npm.cmd run typecheck ; npm.cmd run lint ; npm.cmd test -- --run"
If you added or changed an operation, controller, event or a configuration type, run npm.cmd run metadata and
npm.cmd run generate-schema BEFORE the gates.`

// ================================================================ shared schemas
const INCREMENT = {
  type: 'object',
  properties: {
    id: {type: 'string', description: 'Like "1.2": phase number, increment number'},
    name: {type: 'string'},
    description: {type: 'string', description: 'What to build, concrete enough for an implementer who has only this text and the roadmap'},
    files: {type: 'array', items: {type: 'string'}, description: 'Repo-relative files to create or change'},
    tests: {type: 'array', items: {type: 'string'}, description: 'Spec files and Given-When-Then test names to write first'},
    exit_criteria: {type: 'string'},
  },
  required: ['id', 'name', 'description', 'files', 'tests', 'exit_criteria'],
}

const PHASE = {
  type: 'object',
  properties: {
    number: {type: 'number'},
    name: {type: 'string'},
    goal: {type: 'string'},
    increments: {type: 'array', items: INCREMENT, description: 'Ordered; each leaves all gates green'},
    estimate: {type: 'string', description: 'Concrete units, e.g. "2 days for one developer with an AI assistant"'},
  },
  required: ['number', 'name', 'goal', 'increments', 'estimate'],
}

const VERDICT = {
  type: 'object',
  properties: {
    score: {type: 'number', description: '1 (do not build) to 10 (build as written)'},
    fatal_flaws: {type: 'array', items: {type: 'string'}, description: 'Each with the evidence from the codebase'},
    major_issues: {type: 'array', items: {type: 'string'}},
    minor_issues: {type: 'array', items: {type: 'string'}},
    what_is_good: {type: 'array', items: {type: 'string'}},
  },
  required: ['score', 'fatal_flaws', 'major_issues', 'minor_issues', 'what_is_good'],
}

const CRITIQUE_SCHEMA = {
  type: 'object',
  properties: {
    lens: {type: 'string'},
    plan_a: VERDICT,
    plan_b: VERDICT,
    preferred: {type: 'string', description: '"A", "B", "hybrid" or "neither", with the reason'},
    things_to_cut: {type: 'array', items: {type: 'string'}},
    things_missing: {type: 'array', items: {type: 'string'}},
    recommendations: {type: 'array', items: {type: 'string'}},
  },
  required: ['lens', 'plan_a', 'plan_b', 'preferred', 'things_to_cut', 'things_missing', 'recommendations'],
}

// ================================================================ design mode
if (mode === 'design') {
  const RESEARCH_SCHEMA = {
    type: 'object',
    properties: {
      area: {type: 'string'},
      summary: {type: 'string', description: 'What this subsystem does, 1-3 paragraphs'},
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            topic: {type: 'string'},
            detail: {type: 'string', description: 'Precise description with file:line citations'},
            implication: {type: 'string', description: 'What this means for F1-F7: a hook point, a constraint, a conflict'},
          },
          required: ['topic', 'detail', 'implication'],
        },
      },
      gap_verdicts: {type: 'string', description: 'Evidence for or against G1 and G2 from this area, with citations'},
      hazards: {type: 'array', items: {type: 'string'}, description: 'Behaviour that is easy to get subtly wrong'},
      open_questions: {type: 'array', items: {type: 'string'}},
    },
    required: ['area', 'summary', 'findings', 'gap_verdicts', 'hazards', 'open_questions'],
  }

  const PLAN_SCHEMA = {
    type: 'object',
    properties: {
      title: {type: 'string'},
      angle: {type: 'string'},
      pitch: {type: 'string', description: 'One paragraph'},
      goals: {type: 'array', items: {type: 'string'}},
      non_goals: {type: 'array', items: {type: 'string'}},
      api_design: {type: 'string', description: 'Markdown. Every new or changed public type, method, event, operation and controller with its TypeScript signature, and where it is exported (index.ts, runtime.ts, metadata/lint entries)'},
      semantics: {type: 'string', description: 'Markdown. A table: for each of play, pause, seek forward, seek backward, switchTimeline, stop, destroy, and each position source (raf, video, scroll, keyboard), what the frame clock and action progress report'},
      configuration_example: {type: 'string', description: 'Markdown. A complete JSON configuration fragment using the feature, plus the host code that registers a renderer'},
      testing_strategy: {type: 'string', description: 'Markdown. How each piece is tested under jsdom (rAF stubs, fake timers, mocked getContext), with fixture changes'},
      phases: {type: 'array', items: PHASE},
      risks: {type: 'array', items: {type: 'string'}},
      open_decisions: {type: 'array', items: {type: 'string'}},
    },
    required: ['title', 'angle', 'pitch', 'goals', 'non_goals', 'api_design', 'semantics', 'configuration_example', 'testing_strategy', 'phases', 'risks', 'open_decisions'],
  }

  const ROADMAP_SCHEMA = {
    type: 'object',
    properties: {
      go_no_go: {type: 'string', description: '"go", "go with conditions" or "no-go", one sentence of reason'},
      decision_summary: {type: 'string', description: 'Markdown, under 300 words: what was taken from which plan, what the critics changed, what remains open'},
      roadmap_markdown: {type: 'string', description: `The COMPLETE roadmap in Markdown, ready to save as ${SPEC_DIR}/roadmap.md. Sections: Summary, Decision record, Goals and non-goals, API design (signatures), Semantics table, Configuration example, Testing strategy, Phased plan (each phase and increment exactly as in the phases field), Risks and mitigations, Open decisions for the owner. Cite file:line where it helps.`},
      phases: {type: 'array', items: PHASE, description: 'The same phases as the Markdown, structured; saved as roadmap.json and fed to implement mode one phase at a time'},
      open_decisions: {type: 'array', items: {type: 'string'}, description: 'Decisions the owner must make before phase 1 starts'},
      estimated_total: {type: 'string'},
      first_action: {type: 'string', description: 'The smallest first step, under one day'},
    },
    required: ['go_no_go', 'decision_summary', 'roadmap_markdown', 'phases', 'open_decisions', 'estimated_total', 'first_action'],
  }

  // ---------------------------------------------------------------- research
  const AREAS = [
    {
      key: 'clock-and-sources',
      brief: `AREA: where time comes from and how the engine consumes it.
Read in full: everything in src/timelineproviders/position-sources/ (BasePositionSource, RafPositionSource, VideoPositionSource,
ScrollPositionSource, KeyboardStepSource), src/timelineproviders/types.ts, src/util/animation-interval.ts, src/util/typed-event-emitter.ts,
and the parts of src/eligius-engine.ts that handle onPosition, onBoundaryReached, onActivated, the transport command queue (init, start,
pause, seek, switchTimeline, stop, destroy) and the 'time' engine event; src/adapters/engine-eventbus-adapter.ts for how 'time' reaches the eventbus.
Questions: what does each source report, how often, and how precisely (video currentTime vs timeupdate cadence, scroll continuity,
keyboard steps)? Where could a per-frame clock hook in: one shared rAF loop per engine, or per source? How would it interpolate between
100 ms ticks without drifting from the source, and what does it do on pause, seek, switchTimeline, stop, destroy and tab hiding?
What existing rAF usage must not be doubled?`,
    },
    {
      key: 'actions-and-dispatch',
      brief: `AREA: how timeline actions are scheduled, started and ended, and how operations run.
Read in full: src/action/ (Action, EndableAction, TimelineAction, types), the dispatch code in src/eligius-engine.ts (range dispatch,
binary search, seek reconciliation, backward jumps), src/operation/types.ts (IOperationScope), src/operation/animate.ts,
src/operation/animate-with-class.ts, src/controllers/progressbar-controller.ts and any other code that computes position within a span.
Questions: where would a pure, position-derived progress value (0..1) for every running TimelineAction live, and who reads it
(operations through the scope, controllers, frame subscribers)? What happens to progress on start, end, seek into the middle of an
action, backward seek past its start, and timeline switch? Which data structures already track the set of running actions?
How do operations that run per frame (F4) fit an execution model where operations run at action boundaries?`,
    },
    {
      key: 'controllers-config-tooling',
      brief: `AREA: controllers, resource registration, configuration, metadata, schema, lint and entries.
Read in full: src/controllers/base-controller.ts, src/controllers/lottie-controller.ts (the optional-peer and attach-generation
patterns), src/controllers/types.ts, src/engine-services.ts (createInstance), src/importer/ (EligiusResourceImporter, createImporter,
registration-shape.ts), src/configuration/types.ts, the timeline-resize events in src/eventbus/events/, src/index.ts, src/runtime.ts,
tsdown.config.ts, and skim src/tools/ (metadata generators), src/lint/rules.ts and src/configuration/api/.
Questions: how would a CanvasController with a host-provided renderer class be registered and constructed? How do resize, container
and destroy flow to controllers today? What must change in configuration types, the JSON schema, generated metadata, the linter and
the fluent API for scene-parameter operations (F4) and asset preloading (F5)? Which entries must the new code stay out of?
For F6: how do LabelController, sanitizeHtml (src/util/) and language-change work today, and what would positioning those labels
per frame need? For F7: how are templates registered, resolved and referenced today (template: prefix, EligiusResourceImporter,
createImporter, getImport, the lint stub importer in src/lint/lint-importer.ts), and does a shader fit that mechanism or need its own key?
How does the Eligian DSL (F:\\projects\\eligian if present locally; otherwise skip) express operations and controllers, and what
would it need for F4?`,
    },
  ]

  phase('Research')
  log('Research: 3 Sonnet readers')
  const reports = (await parallel(AREAS.map(a => () =>
    agent(`${IDEA}\n${RULES}\nDate: ${today}.\nYou are one of several researchers preparing the design. ${a.brief}\nDo not modify any file. A planner will design from your report alone, so include the small details (ordering, lifecycle, error behaviour).`,
      {label: `research:${a.key}`, phase: 'Research', model: 'sonnet', schema: RESEARCH_SCHEMA})
      .then(r => r && {...r, key: a.key})))).filter(Boolean)
  log(`Research done: ${reports.length}/${AREAS.length} reports`)
  if (reports.length === 0) return {error: 'no research reports'}

  const DOSSIER = `
RESEARCH DOSSIER (Sonnet researchers who read the code; trust citations, verify anything surprising yourself):
${reports.map(r => `\n=== ${r.key} ===\n${JSON.stringify(r, null, 1)}`).join('\n')}
`

  // ---------------------------------------------------------------- plan
  phase('Plan')
  const PLANNER_COMMON = `${IDEA}\n${RULES}\nDate: ${today}.\n${DOSSIER}
You are designing the feature. Do not modify any file. Verify the dossier's key claims against the code before relying on them.
Every phase must be split into increments small enough for one implementer session each (half a day or less), ordered so each
increment leaves typecheck, lint and all tests green. Each increment names its spec files and Given-When-Then tests, written first.
Estimates are for one experienced developer with an AI coding assistant, in days.`

  const ANGLES = [
    {key: 'A', angle: 'CORE ONLY. F1 and F2, plus the thinnest hook that lets a host render WebGL from them (which may be a small CanvasController or just documentation and an example). Smallest API surface, zero new configuration syntax unless unavoidable, perfect seek/pause semantics. Argue explicitly why F4 to F7 can wait or belong to the host.'},
    {key: 'B', angle: 'COMPLETE. F1 through F7 as a coherent system: frame clock, action progress, CanvasController with host renderers, declarative scene parameters with easing evaluated per frame, asset preloading with progress, DOM labels pinned to 3D points, shaders as named resources, linter and schema support, and what Eligian needs. Every feature must be justified against the codebase; order phases so F1/F2 ship first and are useful alone.'},
  ]

  const plans = (await parallel(ANGLES.map(p => () =>
    agent(`${PLANNER_COMMON}\nYOUR ANGLE (${p.key}): ${p.angle}`,
      {label: `plan:${p.key}`, phase: 'Plan', effort: 'high', schema: PLAN_SCHEMA})
      .then(r => r && {...r, key: p.key})))).filter(Boolean)
  log(`Plans produced: ${plans.map(p => p.key).join(', ') || 'none'}`)
  if (plans.length === 0) return {error: 'no plans produced', research: reports}

  const planA = plans.find(p => p.key === 'A')
  const planB = plans.find(p => p.key === 'B')
  const PLANS_TEXT = `
=== PLAN A (core only) ===
${planA ? JSON.stringify(planA, null, 1) : 'MISSING: planner A failed'}

=== PLAN B (complete) ===
${planB ? JSON.stringify(planB, null, 1) : 'MISSING: planner B failed'}
`

  // ---------------------------------------------------------------- critique
  phase('Critique')
  const LENSES = [
    {key: 'timing', lens: 'TIMING SEMANTICS. Find where the frame clock or action progress would report a wrong value: pause, resume, seek forward and backward, seek into the middle of an action, switchTimeline, stop, destroy, the queued transport commands, video sources whose currentTime advances between ticks, scroll sources, keyboard steps, a hidden tab, several engines on one page, action end exactly at timeline end. Check each plan\'s semantics table against the real engine code with file:line.'},
    {key: 'performance', lens: 'PERFORMANCE AND MEMORY. The 16 ms tick budget, one rAF loop vs several, allocation per frame (closures, arrays, event argument tuples on the eventbus), per-frame DOM writes and reflow from pinned labels, subscriber cost when nothing listens, off-screen and paused rendering, WebGL context loss, listener and GPU resource release in detach/destroy, long-running presentations. Say which designs would show up in a profiler and what to measure.'},
    {key: 'api', lens: 'API, MAINTAINABILITY AND TESTING. Public API shape and naming against the project conventions, whether F1/F2/F4 really serve the non-WebGL uses in the scope widening (canvas 2D, SVG, audio, Lottie scrubbing) or are WebGL-shaped, where things are exported (index, runtime, DOM-free entries), configuration schema and linter impact, Eligian impact, documentation burden (TypeDoc, CHANGELOG, CLAUDE.md), and whether each increment is really testable under jsdom with stubs. Attack the estimates and the increment sizes.'},
  ]

  const critiques = (await parallel(LENSES.map(l => () =>
    agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${DOSSIER}\n${PLANS_TEXT}
You are an ADVERSARIAL critic. Do not modify any file. Your lens: ${l.lens}
Assume both plans are flawed and prove it with evidence from the code. Do not soften findings.
Score each plan 1-10, separate fatal flaws from major and minor issues, and say which plan (or hybrid, or neither) you prefer.`,
      {label: `critique:${l.key}`, phase: 'Critique', effort: 'high', schema: CRITIQUE_SCHEMA})
      .then(r => r && {...r, key: l.key})))).filter(Boolean)
  log(`Critiques: ${critiques.map(c => `${c.key} A=${c.plan_a.score} B=${c.plan_b.score}`).join(' | ')}`)

  // ---------------------------------------------------------------- roadmap
  phase('Roadmap')
  const roadmap = await agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${DOSSIER}\n${PLANS_TEXT}

=== CRITIQUES ===
${critiques.map(c => JSON.stringify(c, null, 1)).join('\n\n')}

You are the final synthesizer. Do not modify any file. Produce the roadmap the owner will approve and then implement phase by phase
with an automated implementer that sees only one phase object from your phases field plus the roadmap file.
Rules: every fatal flaw a critic raised is either fixed in the design or argued down with code evidence (open the files).
Take the best of both plans. Phase 1 must deliver F1 and F2 usable on their own. Each increment must be self-contained, small
(half a day or less), list the files and the tests to write first, and leave all gates green. The roadmap_markdown and the phases
field must agree exactly. Put every decision the owner must make before phase 1 in open_decisions.`,
    {label: 'roadmap', phase: 'Roadmap', effort: 'high', schema: ROADMAP_SCHEMA})

  log(`Roadmap: ${roadmap ? `${roadmap.go_no_go}; ${roadmap.phases.length} phases` : 'synthesizer failed'}`)
  return {mode, specDir: SPEC_DIR, research: reports, plans, critiques, roadmap}
}

// ================================================================ replan mode
if (mode === 'replan') {
  const n = (args && args.phaseNumber) || 3
  const decisions = (args && args.decisions) || 'See the "Open decisions for the owner" section of the roadmap.'
  // Only the synthesizer sees amendments, so a resumed run replays the reader, planners and critics from cache
  const amendments = (args && args.amendments) || ''

  const CONTEXT = `
REPLAN OF ROADMAP PHASE ${n}. Read ${SPEC_DIR}/roadmap.md in full first, and ${SPEC_DIR}/critiques.md for the critics' findings
on the original phase ${n}. The current phase ${n} section and its "Phase ${n} additions" API section are the pre-decision design,
marked "Needs re-plan"; they are input, not a constraint. Phases before ${n} are implemented and committed on this branch
(git log main..HEAD lists them): design against the code as built, not against the roadmap text for earlier phases.

OWNER DECISIONS THAT DRIVE THIS REPLAN (binding; do not argue them away, design the best version of them):
${decisions}
`

  const REPLAN_RESEARCH_SCHEMA = {
    type: 'object',
    properties: {
      summary: {type: 'string', description: 'What exists after the earlier phases that phase ${n} builds on, 2-4 paragraphs'},
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            topic: {type: 'string'},
            detail: {type: 'string', description: 'With file:line citations'},
            implication: {type: 'string', description: 'What it means for the replanned phase'},
          },
          required: ['topic', 'detail', 'implication'],
        },
      },
      hazards: {type: 'array', items: {type: 'string'}},
      open_questions: {type: 'array', items: {type: 'string'}},
    },
    required: ['summary', 'findings', 'hazards', 'open_questions'],
  }

  const REPLAN_PLAN_SCHEMA = {
    type: 'object',
    properties: {
      title: {type: 'string'},
      angle: {type: 'string'},
      pitch: {type: 'string', description: 'One paragraph'},
      api_design: {type: 'string', description: 'Markdown. Every new or changed public type, method, registration kind, controller and operation with its TypeScript signature and where it is exported'},
      configuration_example: {type: 'string', description: 'Markdown. A complete JSON configuration fragment plus the host code that registers a renderer'},
      eligian_handoff: {type: 'string', description: 'Markdown. What the Eligian DSL and its grammar must change, concretely'},
      testing_strategy: {type: 'string', description: 'Markdown. How each piece is tested under jsdom (mocked getContext, ResizeObserver, IntersectionObserver, manual frame scheduler)'},
      phase: PHASE,
      risks: {type: 'array', items: {type: 'string'}},
      open_decisions: {type: 'array', items: {type: 'string'}},
    },
    required: ['title', 'angle', 'pitch', 'api_design', 'configuration_example', 'eligian_handoff', 'testing_strategy', 'phase', 'risks', 'open_decisions'],
  }

  const REPLAN_SCHEMA = {
    type: 'object',
    properties: {
      decision_summary: {type: 'string', description: 'Markdown, under 250 words: what was taken from which plan and what the critics changed'},
      api_markdown: {type: 'string', description: `The complete replacement for the roadmap's "### Phase ${n} additions" API subsection, starting with that heading (### level), TypeScript signatures in code blocks`},
      phase_markdown: {type: 'string', description: `The complete replacement for the roadmap's "### Phase ${n}: ..." section, starting with that heading (### level): goal, estimate, then each increment as "#### ${n}.M name" with description, files, tests and exit criteria, exactly matching the phase field`},
      phase: PHASE,
      new_open_decisions: {type: 'array', items: {type: 'string'}, description: 'Decisions the owner must make before this phase starts; empty when none'},
    },
    required: ['decision_summary', 'api_markdown', 'phase_markdown', 'phase', 'new_open_decisions'],
  }

  phase('Research')
  const research = await agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${CONTEXT}
You are the code reader for this replan. Do not modify any file. Read the code the earlier phases added (src/util/frame-clock.ts,
src/util/parameter-registry.ts, src/util/easing.ts, src/engine-services.ts, src/controllers/base-controller.ts and the engine's onFrame wiring)
and the code the decisions touch:
- Registration kinds: src/importer/ (EligiusResourceImporter, createImporter, registration-shape.ts), src/lint/lint-importer.ts and
  src/lint/built-in-names.ts, src/engine-services.ts createInstance, and how a controller name in configuration is resolved to a class
  (getControllerInstance, the resolver). What would a new 'renderers' kind touch, end to end, and how would a built-in controller look one up by name?
- Controller metadata: src/tools/ (the ctrls-metadata generator and property-type mapping). Which property types can controller metadata
  express? The original plan's pinned-label tuple type broke metadata generation (critiques.md); find what shapes work for a 3D anchor.
- Labels: src/controllers/label-controller.ts, src/util/sanitize-html.ts, language-change handling.
- Canvas concerns: how resize reaches controllers today (timeline-resize events), devicePixelRatio, and what jsdom lacks (getContext, ResizeObserver, IntersectionObserver).
- Eligian: F:\\projects\\eligian if present locally (how controllers and their arguments are expressed in the grammar); otherwise say so.
Report precisely, with file:line.`,
    {label: 'replan:research', phase: 'Research', model: 'sonnet', schema: REPLAN_RESEARCH_SCHEMA})
  if (!research) return {error: 'replan research failed'}
  const DOSSIER = `\nREPLAN DOSSIER (Sonnet reader; verify anything surprising):\n${JSON.stringify(research, null, 1)}\n`

  phase('Plan')
  const RP_ANGLES = [
    {key: 'A', angle: 'LEAN. The smallest correct version of the decisions: a renderer interface that a host class implements (lifecycle, resize, render per frame, dispose, optional parameter target), registered under a new renderers kind and created by a built-in CanvasController by name; a built-in pinned-label controller with an anchor shape the metadata generator can express and a projection provided by the renderer. No new lint codes unless a renderer name check is nearly free. Fewest increments that keep every gate green.'},
    {key: 'B', angle: 'COMPLETE. The decisions done thoroughly: renderers as a first-class kind everywhere (importer, createImporter, lint stub importer, lint rule for unknown renderer names, metadata for renderer parameter names so setParameter targets can be checked), CanvasController with context loss, resize, off-screen skip and DPR, pinned labels with occlusion, off-screen hiding and batched transform writes, F7 shader templates locked by tests, the F5 recipe, release 4.4.0 and the Eligian hand-off document.'},
  ]
  const rplans = (await parallel(RP_ANGLES.map(a => () =>
    agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${CONTEXT}\n${DOSSIER}
You are a planner for phase ${n}. Do not modify any file. Verify the dossier against the code before relying on it.
Split the phase into increments of half a day or less, each naming its files and the Given-When-Then tests to write first, ordered so
each leaves typecheck, lint and all tests green. Increment ids are "${n}.1", "${n}.2", ... Estimates in days for one developer with an AI assistant.
YOUR ANGLE (${a.key}): ${a.angle}`,
      {label: `replan:plan:${a.key}`, phase: 'Plan', effort: 'high', schema: REPLAN_PLAN_SCHEMA})
      .then(r => r && {...r, key: a.key})))).filter(Boolean)
  log(`Replan plans: ${rplans.map(p => `${p.key} (${p.phase.increments.length} increments)`).join(', ') || 'none'}`)
  if (rplans.length === 0) return {error: 'no replan plans', research}
  const RPLANS = rplans.map(p => `\n=== PLAN ${p.key} (${p.angle.split('.')[0]}) ===\n${JSON.stringify(p, null, 1)}`).join('\n')

  phase('Critique')
  const RP_LENSES = [
    {key: 'runtime', lens: 'RUNTIME: per-frame cost and DOM writes of pinned labels (reflow, transforms only), canvas resize and devicePixelRatio, WebGL context loss and restore, off-screen and paused rendering, renderer lifecycle across attach/detach/re-attach and engine destroy, several engines on a page, interaction with the frame clock phases and the parameter registry as built.'},
    {key: 'api', lens: 'API, TOOLING AND ELIGIAN: the renderers kind consistent across EligiusResourceImporter, createImporter, registration-shape and the lint stub importer; whether the controller metadata generator can really express every new controller property (the original pinned-label plan failed here); schema and lint impact; Eligian grammar changes; breaking changes; whether each increment is testable under jsdom and small enough.'},
  ]
  const rcrits = (await parallel(RP_LENSES.map(l => () =>
    agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${CONTEXT}\n${DOSSIER}\n${RPLANS}
You are an ADVERSARIAL critic. Do not modify any file. Your lens: ${l.lens}
Assume both plans are flawed and prove it with evidence from the code. Score each 1-10, separate fatal flaws from major and minor issues,
and say which plan (or hybrid) you prefer. The owner decisions are fixed; attack the designs, not the decisions.`,
      {label: `replan:critique:${l.key}`, phase: 'Critique', effort: 'high', schema: CRITIQUE_SCHEMA})
      .then(r => r && {...r, key: l.key})))).filter(Boolean)
  log(`Replan critiques: ${rcrits.map(c => `${c.key} A=${c.plan_a.score} B=${c.plan_b.score}`).join(' | ')}`)

  phase('Roadmap')
  const replan = await agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${CONTEXT}\n${DOSSIER}\n${RPLANS}

=== CRITIQUES ===
${rcrits.map(c => JSON.stringify(c, null, 1)).join('\n\n')}

You are the synthesizer. Do not modify any file. Produce the replacement for phase ${n} that an automated implementer will run one
increment at a time, seeing only one increment, the phase goal and the roadmap file. Every fatal flaw a critic raised is fixed or
argued down with code evidence (open the files). Take the best of both plans. Increments are small (half a day or less), self-contained,
list files and tests to write first, and leave all gates green. The last increment covers the release notes for 4.4.0 and the Eligian
hand-off. phase_markdown, api_markdown and the phase field must agree exactly. Put every decision the owner must make in new_open_decisions.${amendments ? `

OWNER ANSWERS TO THE OPEN DECISIONS OF AN EARLIER SYNTHESIS (binding: design them in, reflect them in phase_markdown, api_markdown and the phase field, and do not list them in new_open_decisions again):
${amendments}` : ""}`,
    {label: 'replan:synthesize', phase: 'Roadmap', effort: 'high', schema: REPLAN_SCHEMA})

  log(`Replan: ${replan ? `${replan.phase.increments.length} increments, ${replan.phase.estimate}; ${replan.new_open_decisions.length} new open decisions` : 'synthesizer failed'}`)
  return {mode, phaseNumber: n, research, plans: rplans, critiques: rcrits, replan}
}

// ================================================================ implement mode
if (mode !== 'implement') return {error: `unknown mode "${mode}"; use "design", "replan" or "implement"`}

const ph = args && args.phase
if (!ph || !Array.isArray(ph.increments) || ph.increments.length === 0) {
  return {error: 'implement mode needs args.phase: one phase object from roadmap.json, with increments'}
}
if (ph.needs_replan) {
  return {error: `phase ${ph.number} is marked needs_replan: ${ph.replan_reason || 'see roadmap.md'}. Re-plan it before implementing.`}
}
const roadmapPath = (args && args.roadmapPath) || `${SPEC_DIR}/roadmap.md`

const IMPL_SCHEMA = {
  type: 'object',
  properties: {
    status: {type: 'string', enum: ['done', 'blocked']},
    blocked_reason: {type: 'string', description: 'Only when blocked: what stopped you and what the owner must decide'},
    files_changed: {type: 'array', items: {type: 'string'}},
    tests_added: {type: 'array', items: {type: 'string'}, description: 'Test names'},
    summary: {type: 'string', description: 'What now works, in concrete terms'},
    deviations: {type: 'array', items: {type: 'string'}, description: 'Where you departed from the roadmap and why'},
    gates_passed: {type: 'boolean'},
  },
  required: ['status', 'files_changed', 'tests_added', 'summary', 'deviations', 'gates_passed'],
}

const CHECK_SCHEMA = {
  type: 'object',
  properties: {
    passed: {type: 'boolean', description: 'true only if every gate passes AND the exit criteria are met'},
    gates: {type: 'string', description: 'Result of each gate command, with the first failing line if any'},
    exit_criteria_met: {type: 'string', description: 'Each exit criterion with the evidence (test name or file:line)'},
    fixed: {type: 'array', items: {type: 'string'}, description: 'Small gate failures you fixed yourself'},
    problems: {type: 'array', items: {type: 'string'}, description: 'What is still wrong'},
  },
  required: ['passed', 'gates', 'exit_criteria_met', 'fixed', 'problems'],
}

const FINDINGS_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: {type: 'string', enum: ['high', 'medium', 'low']},
          file: {type: 'string'},
          line: {type: 'number'},
          summary: {type: 'string'},
          failure_scenario: {type: 'string', description: 'Concrete inputs or sequence and the wrong result'},
          fix: {type: 'string'},
        },
        required: ['severity', 'file', 'line', 'summary', 'failure_scenario', 'fix'],
      },
    },
  },
  required: ['findings'],
}

const VERDICTS_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: {type: 'number'},
          verdict: {type: 'string', enum: ['confirmed', 'refuted', 'uncertain']},
          reasoning: {type: 'string'},
        },
        required: ['index', 'verdict', 'reasoning'],
      },
    },
  },
  required: ['verdicts'],
}

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    fixed: {type: 'array', items: {type: 'string'}},
    skipped: {type: 'array', items: {type: 'string'}, description: 'With the reason'},
    gates_passed: {type: 'boolean'},
    gates: {type: 'string'},
    check_types_passed: {type: 'boolean', description: 'Result of the build + check:types run'},
  },
  required: ['fixed', 'skipped', 'gates_passed', 'gates', 'check_types_passed'],
}

const PHASE_TEXT = `IMPLEMENTING ROADMAP PHASE ${ph.number}: ${ph.name}
Goal: ${ph.goal}
The full roadmap is ${roadmapPath}; read it first for the API design, semantics table and testing strategy.
All increments of this phase:
${ph.increments.map(i => `- ${i.id} ${i.name}`).join('\n')}`

// ---------------------------------------------------------------- implement
phase('Implement')
log(`Phase ${ph.number} "${ph.name}": ${ph.increments.length} increments, sequential`)
const done = []
for (const inc of ph.increments) {
  const previous = done.length
    ? `Already implemented in this run (do not redo, build on it):\n${done.map(d => `- ${d.inc.id} ${d.inc.name}: ${d.impl.summary}`).join('\n')}`
    : 'This is the first increment of the run.'

  const impl = await agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${PHASE_TEXT}\n${previous}

YOUR INCREMENT ${inc.id}: ${inc.name}
${inc.description}
Files: ${inc.files.join(', ')}
Tests to write first: ${inc.tests.join('; ')}
Exit criteria: ${inc.exit_criteria}

How to work:
1. First run git branch --show-current. If it prints main, stop with status "blocked" and blocked_reason "on main".
2. Read specs/TESTING-GUIDE.md and the files you will touch.
3. Write the specs first and run them to see them fail for the right reason.
4. Implement until they pass. Follow the code style, naming, path-alias and TypeDoc rules in CLAUDE.md.
5. Public API changes: export from src/index.ts and check src/runtime.ts; add a CHANGELOG.md entry under the unreleased minor version;
   update CLAUDE.md when you add operations, controllers, events, aliases or scripts.
6. ${GATES}
Stay inside this increment. If the roadmap is wrong or ambiguous in a way that changes public API, stop with status "blocked"
and describe the decision the owner must make; do not invent API.`,
    {label: `implement:${inc.id}`, phase: 'Implement', effort: 'high', schema: IMPL_SCHEMA})

  if (!impl || impl.status === 'blocked') {
    log(`Increment ${inc.id} ${impl ? `blocked: ${impl.blocked_reason}` : 'implementer failed'}; stopping`)
    return {mode, phase: ph.number, stoppedAt: inc.id, impl, done}
  }

  const check = await agent(`${RULES}\nDate: ${today}.\n${PHASE_TEXT}

You are the independent checker for increment ${inc.id} (${inc.name}). Another agent implemented it and reported:
${JSON.stringify(impl, null, 1)}
Exit criteria: ${inc.exit_criteria}

1. Run git status and git diff to see the real changes; do not trust the report.
2. ${GATES}
   You may fix small gate failures (formatting, a missing import, a type error with an obvious fix). Do not change behaviour.
3. Check every exit criterion against the code and the tests (name the test or file:line). A test that does not assert the
   criterion does not count. Set passed=true only if all gates pass and all criteria are met.`,
    {label: `check:${inc.id}`, phase: 'Implement', schema: CHECK_SCHEMA})

  if (!check || !check.passed) {
    log(`Increment ${inc.id} failed its check; stopping`)
    return {mode, phase: ph.number, stoppedAt: inc.id, impl, check, done}
  }
  done.push({inc, impl, check})
  log(`Increment ${inc.id} done: ${impl.files_changed.length} files, ${impl.tests_added.length} tests`)
}

// ---------------------------------------------------------------- review
phase('Review')
const DIFF_HOWTO = `The change is everything uncommitted in the working tree plus commits on this branch since main:
run git diff main...HEAD and git diff HEAD (and git status for new files). Read the changed files in full, not only the hunks.`

const REVIEW_LENSES = [
  {key: 'timing', lens: 'TIMING CORRECTNESS: frame clock and progress values on play, pause, seek both ways, seek into an action, switchTimeline, stop, destroy, queued transport commands, each position source, several engines on one page. Trace the real code paths.'},
  {key: 'resources', lens: 'PERFORMANCE AND RESOURCES: per-frame allocation, per-frame DOM writes that cause reflow (pinned labels), rAF loops that survive pause/destroy, listeners and DOM/GPU references not released in detach/destroy, work done when nothing subscribes, the 16 ms budget.'},
  {key: 'api', lens: 'API AND PROJECT RULES: frame clock, progress and scene-parameter APIs stay renderer-agnostic (no WebGL in their names or types), exports in index.ts/runtime.ts, DOM-free entries untouched, TypeDoc on every public API, CHANGELOG and CLAUDE.md updated, metadata tags and generated metadata/schema in sync, tests named Given-When-Then and using the fixtures, no hand-edited generated files.'},
]

const reviews = await pipeline(
  REVIEW_LENSES,
  l => agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${PHASE_TEXT}\n${DIFF_HOWTO}
You are a code reviewer. Do not modify any file. Your lens: ${l.lens}
Report only real defects with a concrete failure scenario; no style nits that the linters already catch.`,
    {label: `review:${l.key}`, phase: 'Review', effort: 'high', schema: FINDINGS_SCHEMA}),
  (r, l) => r && r.findings.map(f => ({...f, lens: l.key})),
)
const allFindings = reviews.filter(Boolean).flat()
const seenKeys = new Set()
const findings = allFindings.filter(f => {
  const key = `${f.file}:${f.line}`
  if (seenKeys.has(key)) return false
  seenKeys.add(key)
  return true
})
log(`Review: ${findings.length} findings after dedup (${allFindings.length} raw)`)

let confirmed = []
if (findings.length) {
  const v = await agent(`${RULES}\nDate: ${today}.\n${DIFF_HOWTO}
Reviewers reported these findings on the change. Your job is to REFUTE each one. Do not modify any file.
${findings.map((f, i) => `[${i}] (${f.lens}, ${f.severity}) ${f.file}:${f.line}: ${f.summary}\n    scenario: ${f.failure_scenario}`).join('\n')}
For each, read the code and the tests. "confirmed" only if you traced the failure through the real code from a valid configuration
or a documented API call; "refuted" if you found the guard, invariant or misread (cite file:line); "uncertain" otherwise.
Return one verdict per index.`,
    {label: 'review:verify', phase: 'Review', effort: 'high', schema: VERDICTS_SCHEMA})
  const byIndex = new Map(((v && v.verdicts) || []).map(x => [x.index, x]))
  confirmed = findings.filter((f, i) => byIndex.get(i) && byIndex.get(i).verdict === 'confirmed')
  const unverified = findings.filter((f, i) => !byIndex.get(i))
  if (unverified.length) log(`${unverified.length} findings got no verdict; they are reported, not fixed`)
  log(`Verified: ${confirmed.length} confirmed of ${findings.length}`)
}

// ---------------------------------------------------------------- fix
phase('Fix')
const fix = await agent(`${RULES}\nDate: ${today}.\n${PHASE_TEXT}\n${DIFF_HOWTO}
${confirmed.length
    ? `Fix these confirmed review findings, each with a regression test written first:\n${confirmed.map((f, i) => `${i + 1}. ${f.file}:${f.line} ${f.summary}\n   scenario: ${f.failure_scenario}\n   suggested fix: ${f.fix}`).join('\n')}`
    : 'No review findings were confirmed. Only run the final checks below.'}

Then the final checks:
1. ${GATES}
2. powershell.exe -Command "cd '${ROOT}' ; npm.cmd run build ; npm.cmd run check:types" (published declarations still type-check).
Do not commit.`,
  {label: 'fix', phase: 'Fix', effort: 'high', schema: FIX_SCHEMA})

log(`Phase ${ph.number} finished: gates ${fix && fix.gates_passed ? 'green' : 'NOT green'}, check:types ${fix && fix.check_types_passed ? 'ok' : 'NOT ok'}`)
return {
  mode,
  phase: ph.number,
  increments: done.map(d => ({id: d.inc.id, name: d.inc.name, summary: d.impl.summary, files: d.impl.files_changed, tests: d.impl.tests_added, deviations: d.impl.deviations})),
  findings,
  confirmed,
  fix,
}
