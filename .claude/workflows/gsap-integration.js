export const meta = {
  name: 'gsap-integration',
  description: 'Design (research, plans, critique, roadmap) or implement one roadmap phase of the GSAP integration: position-bound tweens, host-registered timelines, a ScrollTrigger position source and Flip-animated jumps',
  whenToUse: 'Feature work for GSAP (GreenSock) in Eligius. Run {mode: "design", date} first; the main agent writes specs/010-gsap-integration/ (research.md, plans.md, critiques.md, roadmap.md, roadmap.json, README.md) from the result. After the owner approves the roadmap, run {mode: "implement", date, phase: <one phase object from roadmap.json>} (or {mode: "implement", date, phaseNumber, phaseName, increments: [{id, name, tier}], alreadyDone?: [{id, name, summary}], base?: commit where the phase started, notes?: [string]} to continue a stopped phase) once per phase on the feature branch, then commit. Every agent names its model: Sonnet reads and checks, Opus plans, critiques, reviews and fixes, Fable only synthesizes the roadmap, verifies review findings and implements increments tiered "hard".',
  phases: [
    {title: 'Research', detail: 'design: 3 Sonnet code readers and 1 Sonnet GSAP fact checker that runs a Node spike', model: 'sonnet'},
    {title: 'Plan', detail: 'design: 2 Opus planners with opposite angles (core-first vs complete resource pack)', model: 'opus'},
    {title: 'Critique', detail: 'design: 3 Opus adversarial critics (timing and lifecycle, API and packaging, value and scope)', model: 'opus'},
    {title: 'Roadmap', detail: 'design: 1 Fable synthesizer writes the roadmap and gives every increment a tier', model: 'fable'},
    {title: 'Implement', detail: 'implement: per increment one TDD implementer chosen by tier (mechanical: Sonnet, standard: Opus, hard: Fable), then one Sonnet gate checker, sequential'},
    {title: 'Review', detail: 'implement: 3 Opus reviewers with distinct lenses, then 1 Fable verifier refutes their findings', model: 'opus'},
    {title: 'Fix', detail: 'implement: 1 Opus fixer applies confirmed findings and runs the full gates', model: 'opus'},
  ],
}

const mode = (args && args.mode) || 'design'
const today = (args && args.date) || 'unknown date'
const ROOT = 'F:\\projects\\eligius\\eligius'
const SPEC_DIR = 'specs/010-gsap-integration'

// ================================================================ who does what
// No agent inherits the session model: every agent() call spreads one of these.
const MODELS = {
  // Reading code or docs into a cited report is bounded extraction: Sonnet.
  reader: {model: 'sonnet'},
  // A small script, run it, report the numbers: Sonnet.
  spike: {model: 'sonnet'},
  // Architecture across engine concepts (frame clock, parameter registry, importer, position sources): Opus.
  planner: {model: 'opus', effort: 'high'},
  // Adversarial reading of two plans against the real code: Opus.
  critic: {model: 'opus', effort: 'high'},
  // The one point where research, plans and critiques converge into what gets built: Fable, one agent.
  synthesizer: {model: 'fable', effort: 'high'},
  // Runs the gates and checks exit criteria against the diff: Sonnet.
  checker: {model: 'sonnet'},
  // Code review with a lens: Opus.
  reviewer: {model: 'opus', effort: 'high'},
  // Decides which findings get fixed, and is a different model than the reviewers it judges: Fable, one agent.
  verifier: {model: 'fable', effort: 'high'},
  // Applies confirmed findings with regression tests: Opus.
  fixer: {model: 'opus', effort: 'high'},
}

// The roadmap gives every increment a tier; the implementer is chosen from it.
const IMPLEMENTER_BY_TIER = {
  mechanical: {model: 'sonnet', effort: 'medium'},
  standard: {model: 'opus', effort: 'high'},
  hard: {model: 'fable', effort: 'high'},
}

const TIER_RULES = `TIERS (they pick the implementer's model, so be honest, not generous):
- "mechanical": no design left. Documentation (README, CHANGELOG, CLAUDE.md, TypeDoc), a hand-off document, a browser
  checklist, regenerating metadata, schema or READMEs, exports, package.json and tsdown wiring that copies an existing entry.
- "standard": new code that follows an existing pattern with its specs: an operation, a controller in the mould of
  LottieController or CanvasController, an importer option in the mould of renderers, a lint rule in the mould of E320.
- "hard": a subtle mistake corrupts engine state or timing. Anything in src/eligius-engine.ts, the frame clock or the
  parameter registry binding rules, a new position source (state machine, seek idempotence), and anything where two
  systems write the same element (Flip against a jump that is still reconciling, Flip against a position-bound tween).`

const IDEA = `
THE FEATURE (from the project owner): integrate GSAP (GreenSock, https://gsap.com) with Eligius.

SCOPE (owner decision, 2026-12-23): four ideas, numbered as in the research the owner read.
I1. POSITION-BOUND TWEENS. Eligius drives GSAP: a paused GSAP tween or timeline whose progress is set from the engine
    position, so the animation is exact under seek, pause, loop, scroll and video sync. Sketch (a hypothesis, not a
    decision): a GsapController in the mould of LottieController (builds a paused tween from JSON vars for the selected
    element, registers as a parameter target with the parameters "progress" and "time", driven by animateParameter),
    plus a shorthand "tween" operation for the start operations of a timeline action, reverted by an end operation.
I2. HOST-REGISTERED TIMELINES AND EFFECTS. JSON cannot hold functions, so complex choreography is registered by name
    on the importer (like "renderers" for CanvasController), built by host code with GSAP, and scrubbed through I1.
    The linter checks the names (like E320).
I4. SCROLLTRIGGER POSITION SOURCE. A position source backed by GSAP ScrollTrigger: pinning, smoothed scrub and snapping
    to the route positions, instead of the raw scrollTop mapping of ScrollPositionSource.
I5. FLIP-ANIMATED JUMPS. A seek or route change rebuilds the screen instantly. Capture Flip.getState() before the jump
    and run Flip.from() after it, so deep links, Back/Forward and menu clicks morph the layout instead of snapping.
    Also an operation pair around DOM-changing operations in one operation list.
(There is no I3 here on purpose: see OUT OF SCOPE.)

OUT OF SCOPE (the owner did not pick them; do not design them, at most one line on what a later version would need):
I3 a generic GsapPositionSource (a GSAP timeline as the master clock, timeScale, GSDevTools), SplitText subtitles and
labels, an easing bridge for animateParameter, an Observer swipe or wheel step source, a Draggable scrubber, and a
reduced-motion policy.

DIRECTION THAT FOLLOWS FROM THE SCOPE: the engine position is the master clock. GSAP never drives the engine, except
that ScrollTrigger supplies the position inside one position source (I4).

WORKING ASSUMPTIONS (recommended in the research; the owner read them and did not object; overturn one only with
evidence, and then say so loudly in open_decisions or open_questions):
W1. GSAP is an optional peer dependency loaded with a dynamic import() on first use, exactly like lottie-web. Never a
    static import outside type imports, never bundled into dist, never copied into the repository.
W2. GSAP stays out of the DOM-free entries (src/metadata.ts, src/configuration-api.ts, src/lint.ts) and out of every
    module reachable from src/configuration/configuration-resolver.ts. Published declarations stay self-contained.
W3. Configuration stays JSON. Tween vars are plain data. Functions never come from configuration; host code registers
    them by name (I2).
W4. Eligian (same author) is the only consumer: breaking changes need no shims, ship as a MINOR version bump and are
    recorded in CHANGELOG.md under "### Breaking". Eligian work is a self-contained hand-off document
    (${SPEC_DIR}/eligian-handoff.md) the owner pastes into a session in the Eligian repository; never change that
    repository. Eligian passes controller settings by position, so the order of configurationKeys is public API.

OPEN PACKAGING QUESTION (the design must decide it and argue the choice): built-in names in the core loaded on demand
(like LottieController), or a separate entry (for example eligius/gsap) that exports a resource pack the host passes to
the importer, or a separate npm package. A new built-in controller or operation name is a Breaking registration.

VERIFIED FACTS (main agent, 2026-12-23; sources: the gsap.com v3.15 docs, the licence page, npm, jsDelivr):
F1. GSAP is at 3.15.1 on npm. Eligius is MIT. GSAP is NOT open source: Webflow's "Standard no charge" licence
    (effective 2025-04-30). Free for commercial use including every plugin (Flip, ScrollTrigger, SplitText and so on).
    Prohibited without written consent: use "in tools that allow users to build visual animations without code". The
    licence text does not address redistribution inside a library. Consequences: W1, and the documentation must say
    that a visual editor built on Eligius metadata that authors GSAP animations needs its own licence check. This is a
    reading of the text, not legal advice.
F2. Sizes of 3.15.1, minified and gzipped: core 28.4 kB, ScrollTrigger 18.0 kB, Flip 9.7 kB, CustomEase 3.7 kB.
F3. Tween and Timeline control: seek(position, suppressEvents = true), time(value, suppressEvents),
    totalTime(time, suppressEvents = false), progress(value, suppressEvents = false on Tween), timeScale(value),
    reverse(), and the var paused: true. revert() "Reverts the animation and kills it, returning the targets to their
    pre-animation state including the removal of inline styles added by the animation".
F4. gsap.context(fn, scope) collects every animation created inside it and ctx.revert() reverts them all.
    gsap.matchMedia() adds named conditions such as prefers-reduced-motion. gsap.registerEffect({name, effect, defaults,
    extendTimeline}) registers a named effect on the page-global gsap object.
F5. gsap.ticker.add(callback, once, prioritize); the callback gets (time, deltaTime, frame). lagSmoothing defaults to
    (500, 33): a lag over 500 ms advances GSAP time by only 33 ms. gsap.updateRoot(time) after
    gsap.ticker.remove(gsap.updateRoot) drives the global root by hand: REJECTED for this design, it is page-global.
F6. ScrollTrigger.create(vars) works standalone. onUpdate receives the instance (progress, direction, isActive,
    getVelocity()). scrub: true ties an ANIMATION's progress to the scroll progress and scrub: <seconds> smooths it, so
    smoothing needs an animation. pin and pinSpacing change the layout. snap accepts a number, an array of progress
    values, a function, "labels" or an object {snapTo, delay, duration, ease, inertia, directional}.
    instance.scroll(position) gets or sets the scroll position.
F7. Flip.getState(targets, vars) records position, size, rotation and skew (and opacity). Flip.from(state, vars)
    returns a Timeline; vars include props, absolute, nested, targets, onEnter and onLeave. data-flip-id correlates an
    element of the start state with a different element of the end state.
F8. Plugins are registered with gsap.registerPlugin (calling it twice is harmless); unregistered plugins can be dropped
    by tree shaking.
NOT VERIFIED (the docs do not say; the research spike must settle these, the planners must not assume them):
U1. That setting progress() or time() on a paused tween renders the exact state at that value, forwards and backwards,
    synchronously, without the GSAP ticker running.
U2. Which callbacks fire while scrubbing, for each value of suppressEvents.
U3. Whether importing gsap, gsap/ScrollTrigger and gsap/Flip in plain Node (no window) throws.
U4. How GSAP behaves with elements of another window (an iframe), since it holds the global window and document.

WHAT EXISTS TODAY (verify):
- src/operation/animate.ts (jQuery animate) and src/operation/animate-with-class.ts play on the wall clock once started:
  no link to the engine position or play state.
- animateParameter and setParameter with the per-engine ParameterRegistry (src/util/parameter-registry.ts): the value
  depends only on the position; a binding belongs to one run of its timeline action (TimelineAction.runId).
- LottieController: optional peer, dynamic import, a "target" parameter target (progress, frame), a pending value kept
  while the library loads, an attach generation that makes a superseded attach give up.
- CanvasController, the importer's "renderers" option, getRendererNames and lint E320: the model for I2.
- The frame clock: engine.onFrame and services.onFrame, IFrameInfo (position, cause, jump, progress(actionName)); frames
  are held while a seek has not settled.
- Engine events seekStart, seekComplete, routeChange(route, previous, cause, history) and timelineChange, forwarded to the
  eventbus by EngineEventbusAdapter.
- ScrollPositionSource and BasePositionSource; EngineFactory builds a source from systemName plus options;
  createImporter({providers}) accepts host position sources, EligiusResourceImporter has no providers option.
- Routes: frozen IResolvedRoute {name, timelineUri, position} in engine.routes.
- specs/009-routing/browser-checklist.md: the model for a manual browser checklist (jsdom has no layout).

HYPOTHESES TO TEST:
H1. (I1) U1 and U2 hold, so a paused tween driven from a frame handler is exact under seek, pause and backward scrubs,
    and a per-frame progress() call for a realistic number of targets fits the 16 ms tick budget.
H2. (I1) The parameter registry's run binding (runId) gives a tween the right lifetime: released when its action ends or
    restarts, and revert() in the end operations restores the element, also when a jump leaves the action, when two
    actions tween the same property of one element, and when the start operations run late.
H3. (I1, packaging) GSAP can be an optional peer behind a dynamic import with nothing reachable from the DOM-free
    entries importing it, and the published declarations need no gsap types (structural copies, as for lottie-web).
H4. (I1) JSON vars cover the useful surface (to, from, fromTo, ease names, stagger objects, keyframes, plugin keys such
    as motionPath) and can be made safe: unsafe keys (__proto__, constructor, prototype) refused, selector text inside
    vars scoped to the engine root, property chains inside nested vars either resolved or reported by the linter.
H5. (I2) A named registry on the importer in the mould of "renderers" is the right shape for host timelines and
    effects, and gsap.registerEffect is the wrong one because it is global to the page.
H6. (I4) A ScrollTrigger-backed source can meet the position source contract: synchronous state transitions, an
    idempotent seek that lands on the exact position, snap points taken from the routes of its timeline, smoothing
    that does not fight navigate() or the RouteHistoryAdapter, and a clean destroy. Find what only a real browser can
    prove.
H7. (I5) Between seekStart and seekComplete the engine has put the DOM in its final state (every end and start
    operation of the reconcile has settled), so a capture at seekStart and a Flip.from at seekComplete animate the
    whole jump. Find what breaks it: asynchronous operations, superseded seeks, elements that are replaced instead of
    moved, a route on another timeline, and position-bound tweens (I1) writing transforms on the same elements.
H8. (testing) Scrub semantics can be tested against the real gsap package under jsdom (a devDependency, no ticker
    needed), while ScrollTrigger and Flip need fakes plus a manual browser checklist.
H9. (isolation) GSAP and ScrollTrigger are page-global singletons bound to the global window. Several engines on a page
    and an EngineFactory given an iframe window still work, or the limits are known and documented.

Project constraints:
- Timeline tick processing must stay under 16 ms; long-running timelines must not accumulate tweens, ScrollTriggers,
  contexts, listeners or memory. detach and destroy release everything, also after a partial attach.
- Never execute code from configuration. Guard against prototype pollution. Sanitize content inserted into the DOM.
- Several engines can share a page, and EngineFactory takes a window (iframes): never touch the global window directly.
- Invalid configuration fails fast with a message that names the JSON path.
`

const RULES = `
Working rules: repo root is ${ROOT}. Use Windows backslash paths with the file tools. Run npm through PowerShell with
npm.cmd exactly as CLAUDE.md says. Prefer the ts_* navigation tools for TypeScript questions, then read the files you
need in full. Cite claims with file:line. Do not commit, push or switch branches. Your final text IS the return value.
For GSAP API facts use Context7 (load mcp__context7__query-docs with ToolSearch, library id /websites/gsap) or the type
declarations of an installed gsap package, never memory. GSAP is at 3.15.1.
`

const GATES = `GATES (run in this order from the repo root, fix what fails, rerun until all pass):
powershell.exe -Command "cd '${ROOT}' ; npm.cmd run fix ; npm.cmd run typecheck ; npm.cmd run lint ; npm.cmd test -- --run"
If you added or changed an operation, controller, event or a configuration type, run npm.cmd run metadata and
npm.cmd run generate-schema BEFORE the gates, and regenerate the committed READMEs as CLAUDE.md step 7 of
"Adding an operation" says.`

// The implementer checks its own work with the specs it touches; the full suite runs once per increment, in the checker.
const QUICK_GATES = `QUICK GATES (from the repo root, fix what fails):
powershell.exe -Command "cd '${ROOT}' ; npm.cmd run fix ; npm.cmd run typecheck ; npm.cmd run lint ; npm.cmd test -- --run <spec files>"
where <spec files> are the specs you wrote or changed plus the existing specs of the source files you changed. While you work,
run only the spec you are working on. Do NOT run the full test suite: the independent checker runs it once after you.
If you added or changed an operation, controller, event or a configuration type, run npm.cmd run metadata and
npm.cmd run generate-schema BEFORE these gates, and regenerate the committed READMEs as CLAUDE.md step 7 of
"Adding an operation" says.`

// ================================================================ shared schemas
const INCREMENT = {
  type: 'object',
  properties: {
    id: {type: 'string', description: 'Like "1.2": phase number, increment number'},
    name: {type: 'string'},
    idea: {type: 'string', description: 'Which idea it serves: "I1", "I2", "I4", "I5" or "shared"'},
    tier: {type: 'string', enum: ['mechanical', 'standard', 'hard'], description: 'Picks the implementer model; see TIERS'},
    description: {type: 'string', description: 'What to build, concrete enough for an implementer who has only this text and the roadmap'},
    files: {type: 'array', items: {type: 'string'}, description: 'Repo-relative files to create or change'},
    tests: {type: 'array', items: {type: 'string'}, description: 'Spec files and Given-When-Then test names to write first'},
    exit_criteria: {type: 'string'},
  },
  required: ['id', 'name', 'idea', 'tier', 'description', 'files', 'tests', 'exit_criteria'],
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
    fatal_flaws: {type: 'array', items: {type: 'string'}, description: 'Each with the evidence from the codebase or the spike'},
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
    per_idea: {type: 'string', description: 'Markdown. For I1, I2, I4 and I5 separately: build as engine code, ship as a documented recipe, or drop, with the reason'},
    things_to_cut: {type: 'array', items: {type: 'string'}},
    things_missing: {type: 'array', items: {type: 'string'}},
    recommendations: {type: 'array', items: {type: 'string'}},
  },
  required: ['lens', 'plan_a', 'plan_b', 'preferred', 'per_idea', 'things_to_cut', 'things_missing', 'recommendations'],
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
            implication: {type: 'string', description: 'What this means for I1, I2, I4 or I5: a hook point, a constraint, a conflict'},
          },
          required: ['topic', 'detail', 'implication'],
        },
      },
      hypothesis_verdicts: {type: 'string', description: 'Evidence for or against H1-H9 from this area, with citations'},
      hazards: {type: 'array', items: {type: 'string'}, description: 'Behaviour that is easy to get subtly wrong'},
      open_questions: {type: 'array', items: {type: 'string'}},
    },
    required: ['area', 'summary', 'findings', 'hypothesis_verdicts', 'hazards', 'open_questions'],
  }

  const SPIKE_SCHEMA = {
    type: 'object',
    properties: {
      area: {type: 'string'},
      environment: {type: 'string', description: 'Node version, gsap and jsdom versions, where the spike ran'},
      measurements: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            question: {type: 'string'},
            method: {type: 'string', description: 'The code that was run, short enough to repeat'},
            result: {type: 'string', description: 'The observed output, numbers included'},
            conclusion: {type: 'string'},
          },
          required: ['question', 'method', 'result', 'conclusion'],
        },
      },
      doc_facts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            topic: {type: 'string'},
            fact: {type: 'string'},
            source: {type: 'string', description: 'A docs URL, or a file and line in the installed package'},
          },
          required: ['topic', 'fact', 'source'],
        },
      },
      types_needed: {type: 'string', description: 'Markdown. The gsap types an integration touches (Tween, Timeline, TweenVars, Context, ScrollTrigger instance, Flip state) and the smallest structural copy of each that keeps gsap out of published declarations'},
      hypothesis_verdicts: {type: 'string', description: 'U1-U4 settled or not, and evidence for or against H1, H3, H4, H8 and H9'},
      hazards: {type: 'array', items: {type: 'string'}},
      not_tested: {type: 'array', items: {type: 'string'}, description: 'What needs a real browser and why'},
    },
    required: ['area', 'environment', 'measurements', 'doc_facts', 'types_needed', 'hypothesis_verdicts', 'hazards', 'not_tested'],
  }

  const PLAN_SCHEMA = {
    type: 'object',
    properties: {
      title: {type: 'string'},
      angle: {type: 'string'},
      pitch: {type: 'string', description: 'One paragraph'},
      goals: {type: 'array', items: {type: 'string'}},
      non_goals: {type: 'array', items: {type: 'string'}},
      packaging: {type: 'string', description: 'Markdown. The answer to the open packaging question: where the code lives, which entry or package exports it, package.json (peerDependencies, peerDependenciesMeta, devDependencies, exports, sideEffects), tsdown, how gsap and each plugin are loaded and registered, how published declarations stay self-contained, and what the licence requires of the documentation'},
      api_design: {type: 'string', description: 'Markdown. Every new or changed public type, operation (with its operation data interface and doc tags), controller (with configurationKeys in order), importer option, position source (systemName and options), lint code and event, with TypeScript signatures and where each is exported'},
      semantics: {type: 'string', description: 'Markdown. A table per idea. Rows: action start, every frame while playing, pause, resume, seek forward and backward into, over and out of the action, a loop wrap, stop, switchTimeline, navigate and a deep link, detach, destroy, the gsap peer missing, gsap still loading, two engines on one page, an iframe window. Columns: what the engine does, what GSAP is told, what is on screen, what is released'},
      configuration_example: {type: 'string', description: 'Markdown. Complete JSON fragments: a position-bound tween on a timeline action, a host-registered timeline with the host code that registers it, a timeline on the ScrollTrigger source with routes as snap points, and Flip around a route change, plus the host code that makes gsap available'},
      migration: {type: 'string', description: 'Markdown. What changes for existing configurations and for Eligian (new operation, controller and provider names, the positional order of controller settings), and whether the jQuery animate operation and animateWithClass stay as they are'},
      testing_strategy: {type: 'string', description: 'Markdown. Per idea: what runs against the real gsap package under jsdom, what is faked and how, which fixtures are added, the integration tests, and the manual browser checklist for what jsdom cannot show'},
      phases: {type: 'array', items: PHASE},
      risks: {type: 'array', items: {type: 'string'}},
      open_decisions: {type: 'array', items: {type: 'string'}},
    },
    required: ['title', 'angle', 'pitch', 'goals', 'non_goals', 'packaging', 'api_design', 'semantics', 'configuration_example', 'migration', 'testing_strategy', 'phases', 'risks', 'open_decisions'],
  }

  const ROADMAP_SCHEMA = {
    type: 'object',
    properties: {
      go_no_go: {type: 'string', description: '"go", "go with conditions" or "no-go", one sentence of reason'},
      per_idea_verdict: {type: 'string', description: 'Markdown. For I1, I2, I4 and I5: engine code, documented recipe or dropped, with the reason and the evidence'},
      decision_summary: {type: 'string', description: 'Markdown, under 300 words: what was taken from which plan, what the critics changed, what remains open'},
      roadmap_markdown: {type: 'string', description: `The COMPLETE roadmap in Markdown, ready to save as ${SPEC_DIR}/roadmap.md. Sections: Summary, Decision record (scope, W1-W4, the packaging decision, what the critics changed), Goals and non-goals, Packaging and licence, API design (signatures), Semantics tables, Configuration examples, Migration (including the Eligian hand-off), Testing strategy (including the manual browser checklist), Phased plan (each phase and increment exactly as in the phases field, tier included), Risks and mitigations, Open decisions for the owner. Cite file:line where it helps.`},
      phases: {type: 'array', items: PHASE, description: 'The same phases as the Markdown, structured; saved as roadmap.json and fed to implement mode one phase at a time'},
      open_decisions: {type: 'array', items: {type: 'string'}, description: 'Decisions the owner must make before phase 1 starts'},
      estimated_total: {type: 'string'},
      first_action: {type: 'string', description: 'The smallest first step, under one day'},
    },
    required: ['go_no_go', 'per_idea_verdict', 'decision_summary', 'roadmap_markdown', 'phases', 'open_decisions', 'estimated_total', 'first_action'],
  }

  // ---------------------------------------------------------------- research
  const AREAS = [
    {
      key: 'position-bound',
      brief: `AREA: everything a position-bound tween (I1) and a host-registered timeline (I2) would plug into at run time.
Read in full: src/util/parameter-registry.ts, src/util/frame-clock.ts, src/util/easing.ts, src/operation/animate-parameter.ts,
src/operation/set-parameter.ts, src/operation/animate.ts, src/operation/animate-with-class.ts, src/action/ (TimelineAction: runId and
active; action-progress.ts), src/controllers/lottie-controller.ts, src/controllers/base-controller.ts (addParameterTarget,
addFrameListener, beginAttach, detach), src/controllers/canvas-controller.ts (how it looks up a host renderer by name and drives it
per frame), the addControllerToElement and removeControllerFromElement operations (configurationKeys erasure, detach after a failed
attach), src/operation/select-element.ts (how selectors are scoped to the engine root), src/engine-services.ts, the frame and
parameter types in src/types.ts, their specs (src/test/unit/util/, src/test/integration/frame-parameters.spec.ts) and the README
sections "Frame clock and action progress" and "Declarative frame parameters".
Questions: test H2 with evidence. Exactly when do the end operations of a timeline action run (natural end, a seek that leaves it, a
loop wrap, stop, switchTimeline, destroy), and is anything awaited between them and the next start operations? Can an operation bind
to its action's run without a named parameter target, or must a tween operation register one (and who unregisters it)? What does a
binding write on its release frame, and what happens to a value that arrives while a library is still loading? What do animate and
animateWithClass do when the engine pauses or seeks, with the lines that prove it? How much work per frame does the registry do per
binding today (allocation, lookups), as the baseline for a per-frame progress() call?`,
    },
    {
      key: 'registration-packaging',
      brief: `AREA: registration, tooling and packaging, for I2 and for the open packaging question.
Read in full: src/importer/ (eligius-resource-importer.ts, create-importer.ts, registration-shape.ts: how "renderers" are registered,
checked for shape and uniqueness, and exposed through getRendererNames), how src/configuration/configuration-resolver.ts uses those
names, src/lint/ (rules.ts with E320 and the customRenderers option, lint-importer.ts, resolving-fields.ts, operation-lists.ts) and
src/test/unit/lint/conformance.spec.ts, the metadata and schema generators in src/tools/ (how a free-form object such as
animationProperties in src/operation/animate.ts is typed in metadata and schema), how operation data is resolved before an operation
runs (property chains inside NESTED objects and arrays: resolved or not, with the helper and the lines), tsdown.config.ts, package.json
(exports, peerDependencies, peerDependenciesMeta, sideEffects, the check:types script and what it runs), src/index.ts, src/runtime.ts,
src/metadata.ts, src/lint.ts, src/configuration-api.ts, src/controllers/index.ts, src/controllers/types.ts (the structural lottie
copies), src/test/setup.ts (the lottie-web mock), src/test/published/, the node-environment specs, and the README sections
"Extending Eligius" and "Smaller bundles".
Also check whether the Eligian repository exists at F:\\projects\\eligius\\eligian (READ ONLY, change nothing there); if it does, find how
its code generator emits controllers with positional settings, custom operations and timeline provider settings. If it is absent, say so.
Questions: test H3, H4 and H5 with evidence. For each packaging option (built-in names in the core, a separate entry such as
eligius/gsap exporting a resource pack, a separate package) list exactly which files change and what the linter and the metadata need
to know operations and controllers that are not built in. How would a named registry for host timelines sit next to "renderers"
(option name, shape check, uniqueness, lint rule)? What keeps gsap out of the published declarations and the DOM-free entries, and
which existing spec would catch a violation?`,
    },
    {
      key: 'jumps-scroll',
      brief: `AREA: jumps (for I5) and scroll-driven position (for I4).
Read in full: in src/eligius-engine.ts the transport queue, seek, navigate, switchTimeline, stop, the seek reconciliation
(_seekSourceAndReconcile, _reconcileActions or their current names: the order of end and start operations, what is awaited, and where
seekStart, seekComplete, routeChange and timelineChange are emitted), how a superseded seek ends (a seekStart without a seekComplete?),
loop wraps, and how frames are held and released around a seek (IFrameInfo.cause and jump); src/adapters/engine-eventbus-adapter.ts
(the eventbus names of those events and their arguments) and src/adapters/route-history-adapter.ts (replace coalescing, navigations
that follow the URL); src/timelineproviders/position-sources/ in full with base-position-source.ts and the specs of
scroll-position-source.ts; src/engine-factory.ts (how a source is built from systemName and options, sharing per identical settings,
the window it takes) and src/configuration/timeline-provider-overrides.ts; src/configuration/route-resolution.ts and where engine.routes
could reach a position source; specs/position-source-ideas.md; specs/009-routing/browser-checklist.md and its page; the fixtures
position-source-factory, observer-factory and frame-scheduler-factory; and the README section "Routes and deep links" (rule H1 there:
a jump rebuilds covering and open-ended actions only).
Questions: test H6 and H7 with evidence. At the moment seekComplete is emitted, has every operation of the reconcile settled, also
asynchronous ones, and is the DOM final? Which single place sees "just before a jump changes the DOM" and "just after it finished" for
seek, navigate, a deep link, Back/Forward, a route on another timeline and a loop wrap, for a controller and for host code? What does
the position source contract demand that a ScrollTrigger-backed source must honour (list each rule with its line), what does
ScrollPositionSource do about pixel snapping and programmatic scrolls that a replacement must keep, and how would the routes of a
timeline reach a source as snap points? What can only a real browser prove?`,
    },
  ]

  const SPIKE_BRIEF = `AREA: GSAP itself. You are the only researcher who runs GSAP; the planners rely on your numbers.
Do not modify any file in the repository. Work in a NEW EMPTY directory under your session scratchpad (if you have none, under
F:\\tmp\\gsap-spike). Install there with:
  npm.cmd install gsap@3.15.1 jsdom --ignore-scripts --no-audit --no-fund
Keep the scripts you write in a sibling directory and import gsap by absolute file URL, so nothing but the two packages is loaded
from the install directory. Run them with node.

PART 1, the spike. Settle U1-U4 and measure, with the code and the output in your report:
1. U1 on a plain object target ({x: 0}): a paused tween (ease "none" and "power2.out") set with progress() to 0.4, then 0.2, then 1,
   then 0: is each value exact and written synchronously, with no timer or ticker advancing? The same for a paused timeline of three
   tweens set with time(), random access forwards and backwards, and for a from() tween (immediateRender) inside it.
2. U2: which of onStart, onUpdate, onComplete, onReverseComplete and a .call() callback fire while scrubbing, with suppressEvents true
   and false, on progress(), time() and seek().
3. With jsdom elements: which inline styles a scrubbed tween writes (x, opacity, autoAlpha), whether revert() restores an element that
   already had an inline style of its own, and what gsap.context(fn, scope) does to selector text and on ctx.revert().
4. Two paused tweens on the same property of one target, scrubbed independently in alternating order: which value is on the target,
   and what the overwrite var changes.
5. U3: import "gsap", "gsap/ScrollTrigger" and "gsap/Flip" in plain Node without jsdom. Does the import throw? Does registerPlugin?
6. U4: two jsdom windows, globals pointing at the first, a tween on an element of the second. Does it render? What does GSAP read
   from the global window or document?
7. Cost: 10000 calls of progress() on a paused tween with 1, 10 and 100 jsdom targets, in milliseconds per call. Say clearly that
   jsdom timings are an order of magnitude, not browser timings.
PART 2, the facts the docs must supply (Context7 library id /websites/gsap, gsap.com/docs/v3 if you can fetch it, otherwise the type
declarations and source of the installed package, which are authoritative for 3.15.1). Cite each:
- Flip: what getState keeps for an element that is later removed; correlating a NEW node with an old one (data-flip-id); the vars
  absolute, scale, simple, nested, targets, onEnter, onLeave; what inline styles remain when a flip completes; Flip.killFlipsOf and
  Flip.isFlipping; what happens when another tween writes transforms on a flipping element.
- ScrollTrigger: a standalone trigger on a scroller ELEMENT versus the window; pin, pinSpacing and end; how to smooth a standalone
  trigger (a proxy animation with scrub); snap with an array of progress values and its callbacks; scroll(position); refresh(), kill()
  and what kill reverts; what is global to the page (the registry, defaults, config, normalizeScroll).
- gsap.context: add(), revert(), kill(), the scope argument. gsap.registerPlugin for plugins loaded by dynamic import.
- The exported TypeScript types an integration touches.
The licence is already read (F1); do not fetch it again.`

  phase('Research')
  log('Research: 3 Sonnet code readers and 1 Sonnet GSAP spike')
  const research = (await parallel([
    ...AREAS.map(a => () =>
      agent(`${IDEA}\n${RULES}\nDate: ${today}.\nYou are one of several researchers preparing the design. ${a.brief}\nDo not modify any file. A planner will design from your report alone, so include the small details (ordering, lifecycle, error behaviour).`,
        {label: `research:${a.key}`, phase: 'Research', schema: RESEARCH_SCHEMA, ...MODELS.reader})
        .then(r => r && {...r, key: a.key})),
    () =>
      agent(`${IDEA}\n${RULES}\nDate: ${today}.\nYou are one of several researchers preparing the design. ${SPIKE_BRIEF}\nA planner will design from your report alone. Report what you observed, not what the docs promise; where you could not run something, say so in not_tested.`,
        {label: 'research:gsap-spike', phase: 'Research', schema: SPIKE_SCHEMA, ...MODELS.spike})
        .then(r => r && {...r, key: 'gsap-spike'}),
  ])).filter(Boolean)
  log(`Research done: ${research.length}/${AREAS.length + 1} reports (${research.map(r => r.key).join(', ')})`)
  if (research.length === 0) return {error: 'no research reports'}
  if (!research.some(r => r.key === 'gsap-spike')) {
    log('WARNING: the GSAP spike failed, so U1-U4 are still unverified; the planners are told to treat them as open')
  }

  const DOSSIER = `
RESEARCH DOSSIER (Sonnet researchers who read the code and ran GSAP; trust citations and measurements, verify anything surprising yourself):
${research.map(r => `\n=== ${r.key} ===\n${JSON.stringify(r, null, 1)}`).join('\n')}
${research.some(r => r.key === 'gsap-spike') ? '' : '\nTHE GSAP SPIKE IS MISSING: U1-U4 are unverified. Any plan that depends on them must say so and make verifying them its first increment.'}
`

  // ---------------------------------------------------------------- plan
  phase('Plan')
  const PLANNER_COMMON = `${IDEA}\n${RULES}\nDate: ${today}.\n${DOSSIER}
You are designing the feature. Do not modify any file. Verify the dossier's key claims against the code before relying on them.
Stay inside the scope (I1, I2, I4, I5) and the working assumptions W1-W4, and answer the open packaging question.
For each idea, say plainly whether it should be engine code, a documented recipe for host code, or dropped; an idea the evidence
does not support is not kept alive to fill the plan.
Every phase must be split into increments small enough for one implementer session each (half a day or less), ordered so each
increment leaves typecheck, lint and all tests green. Each increment names its spec files and Given-When-Then tests, written first,
the idea it serves, and its tier.
${TIER_RULES}
Estimates are for one experienced developer with an AI coding assistant, in days.`

  const ANGLES = [
    {key: 'A', angle: 'CORE-FIRST. The smallest change that makes I1 real, reusing what exists: a controller in the mould of LottieController that is a parameter target, driven by the existing animateParameter, with gsap as an optional peer. I2 as the thinnest possible named lookup. Argue for I4 and I5 as documented host-side recipes first (a position source and a controller the host registers through createImporter or the importer options) and say exactly what engine change, if any, each still needs. Prefer no new entry, no new lint code and no new importer option unless the evidence demands it.'},
    {key: 'B', angle: 'COMPLETE RESOURCE PACK. I1, I2, I4 and I5 as one coherent, first-class system: a tween operation family with a reverting end operation, a controller for longer-lived tweens, a named registry for host timelines with a lint rule, a ScrollTrigger position source with pin, smoothing and snap to routes, a Flip transition controller plus the operation pair, all behind one clear packaging choice, with README, CLAUDE.md, CHANGELOG, a manual browser checklist and the Eligian hand-off. Order the phases so I1 is usable on its own after phase 1.'},
  ]

  const plans = (await parallel(ANGLES.map(p => () =>
    agent(`${PLANNER_COMMON}\nYOUR ANGLE (${p.key}): ${p.angle}`,
      {label: `plan:${p.key}`, phase: 'Plan', schema: PLAN_SCHEMA, ...MODELS.planner})
      .then(r => r && {...r, key: p.key})))).filter(Boolean)
  log(`Plans produced: ${plans.map(p => p.key).join(', ') || 'none'}`)
  if (plans.length === 0) return {error: 'no plans produced', research}

  const planA = plans.find(p => p.key === 'A')
  const planB = plans.find(p => p.key === 'B')
  const PLANS_TEXT = `
=== PLAN A (core-first) ===
${planA ? JSON.stringify(planA, null, 1) : 'MISSING: planner A failed'}

=== PLAN B (complete resource pack) ===
${planB ? JSON.stringify(planB, null, 1) : 'MISSING: planner B failed'}
`

  // ---------------------------------------------------------------- critique
  phase('Critique')
  const LENSES = [
    {key: 'timing', lens: 'TIMING AND LIFECYCLE. Find where a plan shows the wrong state or leaks. I1: scrub exactness under seek, pause, loop wrap, stop, switchTimeline and destroy; the binding lifetime against runId; start operations that run late; from() tweens flashing their start state; two actions tweening one property of one element and the order of their reverts; revert() against inline styles another operation set in between; values arriving while gsap is still loading; detach after a partial attach. I5: Flip against a reconcile with asynchronous operations, a superseded seek, elements that are replaced instead of moved, a route on another timeline, and Flip and a position-bound tween writing transforms on one element. I4: synchronous state transitions, seek idempotence and exactness, smoothing lag against action dispatch, snap fighting navigate() and the RouteHistoryAdapter, pin changing the layout under other operations, resize and refresh, loop, destroy. Everywhere: the 16 ms budget, memory over a long run, several engines on a page and an iframe window against a page-global gsap. Check each plan\'s semantics tables against the real engine code and the spike measurements with file:line.'},
    {key: 'api', lens: 'API, TOOLING, PACKAGING AND PROJECT RULES. Naming and doc tags against the project conventions; configurationKeys and their positional order for Eligian; whether every var is expressible in JSON and what happens to property chains inside nested vars; unsafe keys and prototype pollution through vars; selector text escaping the engine root; no code from configuration; importer uniqueness rules and the Breaking cost of new built-in names; metadata, schema and lint conformance for operations and controllers that may not be built in; the DOM-free entries and everything reachable from the resolver; the optional peer behind a dynamic import; self-contained published declarations (check:types); sideEffects and tree shaking against registerPlugin; whether each increment is testable under jsdom and what is silently left to the manual checklist; the licence (nothing bundled or copied, the documentation note about visual editors); documentation (TypeDoc, README, CHANGELOG, CLAUDE.md) and the Eligian hand-off.'},
    {key: 'value', lens: 'VALUE AND SCOPE. The owner picked I1, I2, I4 and I5. Attack anything outside them that crept in. For each idea ask whether it beats what exists (animateWithClass and animateParameter, ScrollPositionSource, a plain seek) by enough to justify engine code, or whether a README recipe for host code gives the owner the same thing for a tenth of the cost. Attack every estimate, increment size and tier (a "hard" that is really mechanical wastes the strongest model; a "mechanical" that hides design work fails). Say what to cut, what is missing for I1 to be usable alone, and which plan gets there with the least risk.'},
  ]

  const critiques = (await parallel(LENSES.map(l => () =>
    agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${DOSSIER}\n${PLANS_TEXT}
You are an ADVERSARIAL critic. Do not modify any file. Your lens: ${l.lens}
Assume both plans are flawed and prove it with evidence from the code and the spike. Do not soften findings.
Score each plan 1-10, separate fatal flaws from major and minor issues, give a verdict per idea, and say which plan (or hybrid, or
neither) you prefer.`,
      {label: `critique:${l.key}`, phase: 'Critique', schema: CRITIQUE_SCHEMA, ...MODELS.critic})
      .then(r => r && {...r, key: l.key})))).filter(Boolean)
  log(`Critiques: ${critiques.map(c => `${c.key} A=${c.plan_a.score} B=${c.plan_b.score}`).join(' | ') || 'none'}`)

  // ---------------------------------------------------------------- roadmap
  phase('Roadmap')
  const roadmap = await agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${DOSSIER}\n${PLANS_TEXT}

=== CRITIQUES ===
${critiques.map(c => JSON.stringify(c, null, 1)).join('\n\n')}

You are the final synthesizer. Do not modify any file. Produce the roadmap the owner will approve and then implement phase by phase
with an automated implementer that sees only one phase object from your phases field plus the roadmap file.
Rules: stay inside the scope (I1, I2, I4, I5) and W1-W4, and decide the packaging question. Every fatal flaw a critic raised is either
fixed in the design or argued down with code evidence (open the files). Take the best of both plans. Give a verdict per idea: engine
code, documented recipe, or dropped; do not keep an idea the evidence does not support. Phase 1 must make I1 usable on its own.
Each increment must be self-contained, small (half a day or less), list the files and the tests to write first, and leave all gates
green. Give every increment its idea and its tier.
${TIER_RULES}
The roadmap_markdown and the phases field must agree exactly. Put every decision the owner must make before phase 1 in
open_decisions.`,
    {label: 'roadmap', phase: 'Roadmap', schema: ROADMAP_SCHEMA, ...MODELS.synthesizer})

  if (roadmap) {
    const tiers = roadmap.phases.flatMap(p => p.increments).reduce((n, i) => ({...n, [i.tier]: (n[i.tier] || 0) + 1}), {})
    log(`Roadmap: ${roadmap.go_no_go}; ${roadmap.phases.length} phases; increments by tier: ${JSON.stringify(tiers)}`)
  } else {
    log('Roadmap: synthesizer failed')
  }
  return {mode, specDir: SPEC_DIR, research, plans, critiques, roadmap}
}

// ================================================================ implement mode
if (mode !== 'implement') return {error: `unknown mode "${mode}"; use "design" or "implement"`}

// Either the whole phase object from roadmap.json (args.phase), or, to keep the arguments small, its number, name and
// increment ids, names and tiers (args.phaseNumber, args.phaseName, args.increments): each agent then reads its
// increment's description, files, tests and exit criteria from roadmap.json itself.
let ph = args && args.phase
if (!ph && args && args.phaseNumber && Array.isArray(args.increments)) {
  const where = `phase ${args.phaseNumber} in ${SPEC_DIR}/roadmap.json`
  ph = {
    number: args.phaseNumber,
    name: args.phaseName || `phase ${args.phaseNumber}`,
    goal: `the goal of ${where}`,
    increments: args.increments.map(i => ({
      id: i.id,
      name: i.name,
      tier: i.tier,
      description: `Read increment ${i.id} of ${where} (description, files, tests, exit_criteria) and its section in ${SPEC_DIR}/roadmap.md. That text is your task.`,
      files: [`the files listed for increment ${i.id} in roadmap.json`],
      tests: [`the tests listed for increment ${i.id} in roadmap.json`],
      exit_criteria: `the exit_criteria of increment ${i.id} in roadmap.json`,
    })),
  }
}
if (!ph || !Array.isArray(ph.increments) || ph.increments.length === 0) {
  return {error: 'implement mode needs args.phase (one phase object from roadmap.json) or args.phaseNumber with args.increments [{id, name, tier}]'}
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
    tier_was_right: {type: 'string', description: '"yes", or what made the increment harder or easier than its tier said'},
    gates_passed: {type: 'boolean'},
  },
  required: ['status', 'files_changed', 'tests_added', 'summary', 'deviations', 'tier_was_right', 'gates_passed'],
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
    published_checks_passed: {type: 'boolean', description: 'Result of the test:published and check:types run'},
  },
  required: ['fixed', 'skipped', 'gates_passed', 'gates', 'published_checks_passed'],
}

// Increments finished by an earlier run of this phase: [{id, name, summary}]. Their changes are in the working tree.
const earlier = (args && args.alreadyDone) || []
const EARLIER_TEXT = earlier.length
  ? `Already implemented by an earlier run and in the working tree (do not redo, build on it):\n${earlier.map(d => `- ${d.id} ${d.name}: ${d.summary}`).join('\n')}\n`
  : ''

// What this run needs to know beyond the roadmap, such as lessons from the phase before: args.notes, a list of strings
const notes = (args && args.notes) || []
// Where this phase started: args.base, a commit. Without it, the branch is compared with main.
const base = (args && args.base) || 'main'

const PHASE_TEXT = `IMPLEMENTING ROADMAP PHASE ${ph.number}: ${ph.name}
Goal: ${ph.goal}
The full roadmap is ${roadmapPath}; read it first for the packaging decision, the API design, the semantics tables and the testing strategy.
The owner approved the roadmap; its "Owner decisions" section is final, and the CLAUDE.md updates it lists are approved.
npm run fix may reformat files outside your increment: the owner is fine with that. Leave them, never restore them. Where the feature brief (sketches, hypotheses) and the roadmap differ, the roadmap wins.
All increments of this phase:
${ph.increments.map(i => `- ${i.id} ${i.name}`).join('\n')}${notes.length ? `\nNotes from the main agent for this phase (they refine the roadmap):\n${notes.map(n => `- ${n}`).join('\n')}` : ''}`

const GSAP_RULES = `GSAP rules for code in this repository:
- gsap is an optional peer. Only type imports may be static; load it and its plugins with a dynamic import() on first use, as
  src/controllers/lottie-controller.ts loads lottie-web, and register plugins after loading them.
- Nothing reachable from src/metadata.ts, src/configuration-api.ts, src/lint.ts or src/configuration/configuration-resolver.ts may
  import gsap. Public types use local structural copies, never gsap's own types.
- Never copy GSAP source or files into the repository or into dist (its licence is not open source).
- Kill or revert every tween, timeline, context, ScrollTrigger and Flip you create, on detach and on destroy.`

// ---------------------------------------------------------------- implement
phase('Implement')
log(`Phase ${ph.number} "${ph.name}": ${ph.increments.length} increments, sequential`)
const done = []
for (const inc of ph.increments) {
  const tier = IMPLEMENTER_BY_TIER[inc.tier] ? inc.tier : 'standard'
  const implementer = IMPLEMENTER_BY_TIER[tier]
  if (tier !== inc.tier) log(`Increment ${inc.id} has no valid tier ("${inc.tier}"); using "standard"`)
  log(`Increment ${inc.id} ${inc.name}: tier ${tier}, implementer ${implementer.model}`)

  const previous = done.length
    ? `Already implemented in this run (do not redo, build on it):\n${done.map(d => `- ${d.inc.id} ${d.inc.name}: ${d.impl.summary}`).join('\n')}`
    : earlier.length ? '' : 'This is the first increment of the run.'

  const impl = await agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${PHASE_TEXT}\n${EARLIER_TEXT}${previous}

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
5. ${GSAP_RULES}
6. Public API changes: export from the entry the roadmap names; add a CHANGELOG.md entry under the unreleased minor version;
   update CLAUDE.md when you add operations, controllers, events, aliases or scripts.
7. ${QUICK_GATES}
Stay inside this increment. If the roadmap is wrong or ambiguous in a way that changes public API, stop with status "blocked"
and describe the decision the owner must make; do not invent API.`,
    {label: `implement:${inc.id}:${implementer.model}`, phase: 'Implement', schema: IMPL_SCHEMA, ...implementer})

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
   Run the full suite once. When something fails, rerun only the failing spec files until they pass; repeat the full suite only
   if you changed a source file.
   You may fix small gate failures (formatting, a missing import, a type error with an obvious fix). Do not change behaviour.
3. Check every exit criterion against the code and the tests (name the test or file:line). A test that does not assert the
   criterion does not count. Set passed=true only if all gates pass and all criteria are met.
4. ${GSAP_RULES}
   A violation of any of these is a problem, not a nit.`,
    {label: `check:${inc.id}`, phase: 'Implement', schema: CHECK_SCHEMA, ...MODELS.checker})

  if (!check || !check.passed) {
    log(`Increment ${inc.id} failed its check; stopping`)
    return {mode, phase: ph.number, stoppedAt: inc.id, impl, check, done}
  }
  done.push({inc, tier, impl, check})
  log(`Increment ${inc.id} done: ${impl.files_changed.length} files, ${impl.tests_added.length} tests`)
}

// ---------------------------------------------------------------- review
phase('Review')
const DIFF_HOWTO = `The change is everything uncommitted in the working tree plus commits on this branch since ${base}:
run git diff ${base}...HEAD and git diff HEAD (and git status for new files). Older work is not part of the change. Read the changed files in full, not only the hunks.`

const REVIEW_LENSES = [
  {key: 'timing', lens: 'TIMING AND LIFECYCLE CORRECTNESS: the state on screen after action start, every frame, pause, resume, a seek forward and backward into, over and out of the action, a loop wrap, stop, switchTimeline, navigate and a deep link; the binding lifetime against runId; reverts in the wrong order; values that arrive while gsap is loading; a superseded attach or seek; Flip against a reconcile that has not settled; the position source state machine and seek idempotence. Trace the real code paths.'},
  {key: 'resources', lens: 'RESOURCES AND ISOLATION: tweens, timelines, contexts, ScrollTriggers, Flip animations, frame subscriptions, parameter targets and listeners not released on detach or destroy, also after a partial attach; per-frame allocation or work; page-global gsap state (registered plugins, effects, defaults, the ticker) changed in a way that leaks into another engine or into host code; the global window used instead of the factory window; inline styles left on elements; the 16 ms budget.'},
  {key: 'api', lens: 'API AND PROJECT RULES: gsap only behind a dynamic import and nowhere in the DOM-free entries or the published declarations; no GSAP file copied; exports in the entry the roadmap names; configurationKeys present and in the documented order; unsafe keys in vars refused; no code from configuration; resolver and operation errors name the JSON path or the operation; schema, generated metadata and committed READMEs in sync; lint conformance; TypeDoc on every public API; CHANGELOG and CLAUDE.md updated; tests named Given-When-Then and using the fixtures; no hand-edited generated files.'},
]

const reviews = await pipeline(
  REVIEW_LENSES,
  l => agent(`${IDEA}\n${RULES}\nDate: ${today}.\n${PHASE_TEXT}\n${DIFF_HOWTO}
You are a code reviewer. Do not modify any file. Your lens: ${l.lens}
Report only real defects with a concrete failure scenario; no style nits that the linters already catch.`,
    {label: `review:${l.key}`, phase: 'Review', schema: FINDINGS_SCHEMA, ...MODELS.reviewer}),
  (r, l) => r && r.findings.map(f => ({...f, lens: l.key})),
)
// No dedup by file:line: one line can carry several distinct defects. The verifier judges duplicates alike, the fixer merges them.
const findings = reviews.filter(Boolean).flat()
log(`Review: ${findings.length} findings`)

let confirmed = []
if (findings.length) {
  const v = await agent(`${RULES}\nDate: ${today}.\n${DIFF_HOWTO}
Reviewers reported these findings on the change. Your job is to REFUTE each one. Do not modify any file.
${findings.map((f, i) => `[${i}] (${f.lens}, ${f.severity}) ${f.file}:${f.line}: ${f.summary}\n    scenario: ${f.failure_scenario}`).join('\n')}
For each, read the code and the tests. "confirmed" only if you traced the failure through the real code from a valid configuration
or a documented API call; "refuted" if you found the guard, invariant or misread (cite file:line); "uncertain" otherwise.
Return one verdict per index.`,
    {label: 'review:verify', phase: 'Review', schema: VERDICTS_SCHEMA, ...MODELS.verifier})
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
    ? `Fix these confirmed review findings, each with a regression test written first (some may describe the same defect; fix it once):\n${confirmed.map((f, i) => `${i + 1}. ${f.file}:${f.line} ${f.summary}\n   scenario: ${f.failure_scenario}\n   suggested fix: ${f.fix}`).join('\n')}`
    : 'No review findings were confirmed. Only run the final checks below.'}
${GSAP_RULES}

While fixing, run only the specs you touch. Then the final checks, once:
1. ${GATES}
2. powershell.exe -Command "cd '${ROOT}' ; npm.cmd run test:published ; npm.cmd run check:types" (test:published builds first; the
   built package and its published declarations still work without gsap installed by the consumer).
Do not commit.`,
  {label: 'fix', phase: 'Fix', schema: FIX_SCHEMA, ...MODELS.fixer})

log(`Phase ${ph.number} finished: gates ${fix && fix.gates_passed ? 'green' : 'NOT green'}, published checks ${fix && fix.published_checks_passed ? 'ok' : 'NOT ok'}`)
return {
  mode,
  phase: ph.number,
  increments: done.map(d => ({id: d.inc.id, name: d.inc.name, tier: d.tier, tier_was_right: d.impl.tier_was_right, summary: d.impl.summary, files: d.impl.files_changed, tests: d.impl.tests_added, deviations: d.impl.deviations})),
  findings,
  confirmed,
  fix,
}
