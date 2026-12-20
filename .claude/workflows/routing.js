export const meta = {
  name: 'routing',
  description: 'Design (research, plans, critique, roadmap) or implement one roadmap phase of routing for linear Eligius presentations: named routes, deep links, browser back/forward',
  whenToUse: 'Feature work for routing in Eligius presentations. Run {mode: "design", date} first; the main agent writes specs/009-routing/ (research.md, plans.md, critiques.md, roadmap.md, roadmap.json, README.md) from the result. After the owner approves the roadmap, run {mode: "implement", date, phase: <one phase object from roadmap.json>} (or {mode: "implement", date, phaseNumber, phaseName, increments: [{id, name}]}) once per phase on the feature branch, then commit.',
  phases: [
    {title: 'Research', detail: 'design: 3 Sonnet code readers', model: 'sonnet'},
    {title: 'Plan', detail: 'design: 2 planners with opposite angles (minimal vs complete)'},
    {title: 'Critique', detail: 'design: 3 adversarial critics (navigation semantics, API and tooling, value and scope)'},
    {title: 'Roadmap', detail: 'design: 1 synthesizer writes the roadmap with structured phases and increments'},
    {title: 'Implement', detail: 'implement: per increment, one TDD implementer then one independent gate checker, sequential'},
    {title: 'Review', detail: 'implement: 3 reviewers with distinct lenses, then 1 verifier refutes their findings'},
    {title: 'Fix', detail: 'implement: 1 fixer applies confirmed findings and runs the full gates'},
  ],
}

const mode = (args && args.mode) || 'design'
const today = (args && args.date) || 'unknown date'
const ROOT = 'F:\\projects\\eligius\\eligius'
const SPEC_DIR = 'specs/009-routing'

const IDEA = `
THE FEATURE (from the project owner): routing for Eligius presentations, so a complex presentation has named, addressable
places that a URL can point to.

SCOPE (owner decision): LINEAR presentations only, where what is on screen is a function of the timeline position.
Goals: deep links (open a URL, land on that place) and browser back/forward between places. Branching presentations,
where user choices or variables must survive a deep link, are explicitly OUT of scope; at most note what a later
extension would need, and do not design for it.

OWNER DECISIONS (fixed; do not re-litigate, design within them):
D1. The URL holds the route NAME only (#/chapter-2), no seconds. Reload starts at the route. An exact-resume offset may
    come later as an offset from the route start; out of scope now.
D2. Hash URLs, not path URLs: no server rewrite rules, works for embedded and iframe presentations.
D3. Only navigation the user starts pushes a history entry (pushState). Playback crossing into the next route only
    replaces the current entry (replaceState), so Back does not step through every chapter that played.
D4. A route targets the start of a named timeline action (recommended, survives content edits) or a fixed position on a
    timeline (fallback). Both are allowed.

DESIGN SKETCH FROM THE BRAINSTORM (hypotheses, not decisions; verify, improve or reject them):
S1. A typed top-level "routes" array in IEngineConfiguration: {name, timelineUri, action?: string, position?: number},
    in the JSON schema, validated by ConfigurationResolver with a JSON path in every error (unknown timeline, unknown
    action on that timeline, duplicate name, position past the duration, both or neither of action/position).
    The empty placeholder "timelineFlow" (ITimelineFlow = Record<string, never>, src/configuration/types.ts) is removed.
S2. Engine API: engine.navigate(name) (switchTimeline when needed, then seek; through the transport queue),
    engine.currentRoute (the last route at or before the position on the current timeline, follows playback), a
    'routeChange' engine event forwarded to the eventbus, and a navigateToRoute operation for configuration buttons.
    The linter reports unknown route names, like E310 does for requestAction.
S3. URL sync as an opt-in adapter enabled through IEngineFactoryOptions (next to "input"), using the factory's window
    (iframes): read the hash on init and navigate after the init actions (unknown name: one warning, first route);
    user navigation pushes, playback crossing replaces (D3); popstate navigates without pushing; destroy removes every
    listener and leaves the URL alone. Only one engine per window may own the URL; the factory warns on a second.
S4. NavigationController builds its menu from "routes" (a label or translationKey and a "show in menu" flag per route)
    instead of its own navigation json. RoutingController (marked "work in progress, do not use") and the legacy
    request-video-url / videoUrlIndex / navigate-to-video-url path are removed.

WHAT EXISTS TODAY (verify):
- src/controllers/routing-controller.ts: untyped json (NavigationController format), #/<id>/<seconds> URLs, rewinds 3 s,
  pushState/replaceState/popstate, half on legacy video-url events.
- src/controllers/navigation-controller.ts and src/controllers/helper/navigation-data.ts: menu from navigation json,
  request-timeline-uri for entries with a timelineUri, autoNext.
- Engine: switchTimeline(uri, position), seek(position) with reconciliation of the actions covering the position,
  the transport command queue, request-timeline-uri / before-request-timeline-uri / timeline-current-timeline-change.
- EngineInputAdapter configured through IEngineFactoryOptions.input: the pattern for an opt-in window-level adapter.

HYPOTHESES TO TEST:
H1. For a linear presentation, seek reconciliation (plus init actions) rebuilds everything on screen when a deep link
    jumps into the middle, including controllers attached by timeline actions. Find what it does NOT rebuild.
H2. Navigating to the start of an action starts that action (boundary semantics at exactly action.start), also when
    several actions share that start and when the route is on another timeline.
H3. Tracking currentRoute during playback costs nothing measurable per tick (a binary search over sorted route
    positions, no allocation) and fits the 16 ms budget.
H4. navigate() and deep links behave correctly for every position source: RafPositionSource, VideoPositionSource
    (seek before metadata, blocked autoplay), ScrollPositionSource (a seek must scroll the page?) and KeyboardStepSource.
H5. Removing RoutingController, the navigation json and the legacy video-url path breaks nothing but Eligian, the only
    consumer, and the Eligian DSL can express routes declaratively.

Project constraints:
- The only consumer is Eligian (same author). Breaking API changes are allowed without shims; they ship as a MINOR
  version bump and are recorded in CHANGELOG.md.
- src/metadata.ts, src/configuration-api.ts and src/lint.ts must stay free of jquery and lottie-web, and so must every
  module reachable from src/configuration/configuration-resolver.ts. Route validation lives there, so it is DOM-free.
- Several engines can share a page, and EngineFactory takes a window (iframes): never touch the global window directly.
- Timeline tick processing must stay under 16 ms; long-running timelines must not accumulate memory or history entries.
- jsdom implements history.pushState/replaceState and location.hash but fires no popstate on its own: tests dispatch it.
`

const RULES = `
Working rules: repo root is ${ROOT}. Use Windows backslash paths with the file tools. Run npm through PowerShell with
npm.cmd exactly as CLAUDE.md says. Prefer the ts_* navigation tools for TypeScript questions, then read the files you
need in full. Cite claims with file:line. Do not commit, push or switch branches. Your final text IS the return value.
`

const GATES = `GATES (run in this order from the repo root, fix what fails, rerun until all pass):
powershell.exe -Command "cd '${ROOT}' ; npm.cmd run fix ; npm.cmd run typecheck ; npm.cmd run lint ; npm.cmd test -- --run"
If you added or changed an operation, controller, event or a configuration type, run npm.cmd run metadata and
npm.cmd run generate-schema BEFORE the gates, and regenerate the committed READMEs as CLAUDE.md step 7 of
"Adding an operation" says.`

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
            implication: {type: 'string', description: 'What this means for S1-S4: a hook point, a constraint, a conflict'},
          },
          required: ['topic', 'detail', 'implication'],
        },
      },
      hypothesis_verdicts: {type: 'string', description: 'Evidence for or against H1-H5 from this area, with citations'},
      hazards: {type: 'array', items: {type: 'string'}, description: 'Behaviour that is easy to get subtly wrong'},
      open_questions: {type: 'array', items: {type: 'string'}},
    },
    required: ['area', 'summary', 'findings', 'hypothesis_verdicts', 'hazards', 'open_questions'],
  }

  const PLAN_SCHEMA = {
    type: 'object',
    properties: {
      title: {type: 'string'},
      angle: {type: 'string'},
      pitch: {type: 'string', description: 'One paragraph'},
      goals: {type: 'array', items: {type: 'string'}},
      non_goals: {type: 'array', items: {type: 'string'}},
      api_design: {type: 'string', description: 'Markdown. Every new, changed or removed public type, method, event, operation, controller and factory option with its TypeScript signature, and where it is exported (index.ts, runtime.ts, metadata/lint/configuration-api entries)'},
      semantics: {type: 'string', description: 'Markdown. A table: for opening a deep link (valid, unknown, empty hash), user navigate(), playback crossing into the next route, a timeline loop wrap, seek, switchTimeline, stop, Back, Forward, a hand-edited hash, destroy, and each position source (raf, video, scroll, keyboard): what the engine does, what currentRoute reports, which history call happens (push, replace or none) and which events fire'},
      configuration_example: {type: 'string', description: 'Markdown. A complete JSON configuration fragment with routes on two timelines, a navigateToRoute button, the menu, and the host code that enables URL sync'},
      migration: {type: 'string', description: 'Markdown. What is removed or changed (RoutingController, navigation json, legacy video-url events, timelineFlow) and how Eligian migrates'},
      testing_strategy: {type: 'string', description: 'Markdown. How each piece is tested under jsdom (history and hash, dispatched popstate, fake timers, the frame scheduler fixture), with fixture changes and integration tests'},
      phases: {type: 'array', items: PHASE},
      risks: {type: 'array', items: {type: 'string'}},
      open_decisions: {type: 'array', items: {type: 'string'}},
    },
    required: ['title', 'angle', 'pitch', 'goals', 'non_goals', 'api_design', 'semantics', 'configuration_example', 'migration', 'testing_strategy', 'phases', 'risks', 'open_decisions'],
  }

  const ROADMAP_SCHEMA = {
    type: 'object',
    properties: {
      go_no_go: {type: 'string', description: '"go", "go with conditions" or "no-go", one sentence of reason'},
      decision_summary: {type: 'string', description: 'Markdown, under 300 words: what was taken from which plan, what the critics changed, what remains open'},
      roadmap_markdown: {type: 'string', description: `The COMPLETE roadmap in Markdown, ready to save as ${SPEC_DIR}/roadmap.md. Sections: Summary, Decision record (D1-D4 plus what the critics changed), Goals and non-goals, API design (signatures), Semantics table, Configuration example, Migration (including the Eligian hand-off), Testing strategy, Phased plan (each phase and increment exactly as in the phases field), Risks and mitigations, Open decisions for the owner. Cite file:line where it helps.`},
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
      key: 'navigation-today',
      brief: `AREA: the navigation and routing code that exists today, and who depends on it.
Read in full: src/controllers/routing-controller.ts, src/controllers/navigation-controller.ts, src/controllers/helper/navigation-data.ts,
their specs (src/test/unit/controllers/RoutingController.spec.ts, NavigationController.spec.ts, NavigationController.engine.spec.ts),
the events they use in src/eventbus/events/ (request-timeline-uri, before-request-timeline-uri, request-video-url, before-request-video-url,
navigate-to-video-url, push-history-state, request-current-navigation, highlight-navigation, timeline-current-timeline-change and any
other they touch), src/eventbus/request-video-uri-interceptor.ts or wherever the interceptors live, and the engine and adapter code that
handles request-timeline-uri. Check the README sections about navigation and routing.
Also check whether the Eligian repository exists locally at F:\\projects\\eligian; if it does, find how its DSL and code generator emit
NavigationController, RoutingController, the navigation json and timeline switching, and what a declarative "routes" block would need
in its grammar. If it is absent, say so.
Questions: what does each piece do exactly, which parts are legacy (video-url) and dead, what would removing RoutingController, the
navigation json and the legacy path break (list every reference), and what in NavigationController is worth keeping (keyboard support,
aria, autoNext, highlight)?`,
    },
    {
      key: 'engine-jumps',
      brief: `AREA: how the engine jumps to a place, and what a jump does and does not rebuild.
Read in full: the transport command queue, init, start, seek, switchTimeline, stop and destroy in src/eligius-engine.ts, the seek
reconciliation and range dispatch (how actions covering a position are started, what happens exactly at action.start, actions sharing
a start, backward jumps), how actions are looked up by name per timeline, how the position is reported per tick (_onTimeHandler or its
equivalent) and where a per-tick route lookup could hook in, the 'time', 'seekComplete', 'timelineChange' and 'timelineComplete' events,
src/adapters/engine-eventbus-adapter.ts, and every position source in src/timelineproviders/position-sources/ (raf, video, scroll,
keyboard): what seek means for each, seek before video metadata, blocked autoplay, whether a scroll source scrolls the page on seek.
Questions: test H1, H2, H3 and H4 with evidence. What state does a deep link into the middle of a linear presentation NOT rebuild
(globals, variables, controllers attached by earlier actions, event-action side effects, locale)? When can navigate() run relative to
init and start, and what should happen when it is called while a seek or switch is queued?`,
    },
    {
      key: 'config-tooling-adapters',
      brief: `AREA: configuration, validation, schema, linter, fluent API, adapters and entries.
Read in full: src/configuration/types.ts (IEngineConfiguration, ITimelineConfiguration, ITimelineFlow), src/configuration/configuration-resolver.ts
(how it validates and reports JSON paths), src/configuration/timeline-provider-overrides.ts, src/lint/ (lint-configuration.ts, rules.ts,
operation-lists.ts, lint-importer.ts, the E310 requestAction rule and how conformance.spec.ts keeps rules in sync), src/tools/schema-tools/
(how the schema is generated), src/configuration/api/ (ConfigurationFactory and editors: how a routes editor would look),
src/adapters/ (EngineInputAdapter and how IEngineFactoryOptions.input reaches it), src/engine-factory.ts (adapter wiring, the window it takes,
destroy), src/types.ts (IEngineFactoryOptions, IEligiusEngine, engine events), src/index.ts, src/runtime.ts, src/lint.ts, src/metadata.ts,
src/configuration-api.ts, tsdown.config.ts, and one existing operation with its metadata tags (src/operation/request-action.ts or start-action.ts)
as the model for a navigateToRoute operation.
Questions: exactly which files change to add a typed top-level "routes" array end to end (types, resolver validation with JSON paths,
schema, lint, fluent API, generated metadata, exports), and to remove timelineFlow? Where does a history adapter fit next to
EngineInputAdapter, how does it get the factory's window, and how would the factory detect a second URL-owning engine on one window?
What must stay out of the DOM-free entries?`,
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
Stay inside the owner decisions D1-D4 and the linear-only scope.
Every phase must be split into increments small enough for one implementer session each (half a day or less), ordered so each
increment leaves typecheck, lint and all tests green. Each increment names its spec files and Given-When-Then tests, written first.
Estimates are for one experienced developer with an AI coding assistant, in days.`

  const ANGLES = [
    {key: 'A', angle: 'MINIMAL. The smallest thing that gives deep links and back/forward: routes in the configuration with resolver validation, engine.navigate and currentRoute with a change event, and the opt-in history adapter. Remove RoutingController. Leave NavigationController and the legacy video-url path alone unless they block this, and argue why the navigateToRoute operation, lint rules, fluent API and menu integration can wait.'},
    {key: 'B', angle: 'COMPLETE. S1 through S4 as one coherent system: routes with schema, resolver validation, linter rules and a fluent API editor; navigate, currentRoute and routeChange on the engine and the eventbus; a navigateToRoute operation; the history adapter; NavigationController rebuilt on routes; RoutingController, the navigation json, the legacy video-url path and timelineFlow removed; README, CLAUDE.md, CHANGELOG and an Eligian hand-off. Order phases so deep links and back/forward work after phase 1 on their own.'},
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
=== PLAN A (minimal) ===
${planA ? JSON.stringify(planA, null, 1) : 'MISSING: planner A failed'}

=== PLAN B (complete) ===
${planB ? JSON.stringify(planB, null, 1) : 'MISSING: planner B failed'}
`

  // ---------------------------------------------------------------- critique
  phase('Critique')
  const LENSES = [
    {key: 'navigation', lens: 'NAVIGATION SEMANTICS. Find where a plan lands on the wrong place or corrupts history: deep link before init actions finish, unknown or empty hash, navigate() while a seek or switch is queued, two navigate() calls in a row, a route at exactly an action start shared by several actions, a route on another timeline, a timeline loop wrap, stop, timelineComplete, Back and Forward across timelines, a hand-edited hash, popstate causing a push (history loops), pushState on navigation the user did not start, host-page anchors and hashes that are not routes, two engines or an iframe on one page, destroy mid-navigation, and each position source (video seek before metadata, blocked autoplay, scroll). Check each plan\'s semantics table against the real engine code with file:line.'},
    {key: 'api', lens: 'API, TOOLING AND PROJECT RULES. Public API shape and naming against the project conventions, configuration types and JSON schema, resolver errors with JSON paths, linter rules and conformance, fluent API, generated metadata for the new operation and events, exports in index/runtime, DOM-free entries (metadata, configuration-api, lint and everything reachable from the resolver), window injection for iframes, the removal of RoutingController, the navigation json, the legacy video-url events and timelineFlow, Eligian impact, documentation (TypeDoc, README, CHANGELOG, CLAUDE.md), and whether each increment is testable under jsdom.'},
    {key: 'value', lens: 'VALUE AND SCOPE. The owner wants deep links and back/forward for linear presentations first. Attack anything that does not serve that, anything that quietly designs for branching, and every estimate and increment size. Say what to cut, what is missing for the stated goal, and which plan gets there with the least risk.'},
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
Rules: stay inside D1-D4 and the linear-only scope. Every fatal flaw a critic raised is either fixed in the design or argued down with
code evidence (open the files). Take the best of both plans. Phase 1 must deliver deep links and back/forward usable on their own.
Each increment must be self-contained, small (half a day or less), list the files and the tests to write first, and leave all gates
green. The roadmap_markdown and the phases field must agree exactly. Put every decision the owner must make before phase 1 in
open_decisions.`,
    {label: 'roadmap', phase: 'Roadmap', effort: 'high', schema: ROADMAP_SCHEMA})

  log(`Roadmap: ${roadmap ? `${roadmap.go_no_go}; ${roadmap.phases.length} phases` : 'synthesizer failed'}`)
  return {mode, specDir: SPEC_DIR, research: reports, plans, critiques, roadmap}
}

// ================================================================ implement mode
if (mode !== 'implement') return {error: `unknown mode "${mode}"; use "design" or "implement"`}

// Either the whole phase object from roadmap.json (args.phase), or, to keep the arguments small, its number, name and
// increment ids/names (args.phaseNumber, args.phaseName, args.increments): each agent then reads its increment's
// description, files, tests and exit criteria from roadmap.json itself.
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
      description: `Read increment ${i.id} of ${where} (description, files, tests, exit_criteria) and its section in ${SPEC_DIR}/roadmap.md. That text is your task.`,
      files: [`the files listed for increment ${i.id} in roadmap.json`],
      tests: [`the tests listed for increment ${i.id} in roadmap.json`],
      exit_criteria: `the exit_criteria of increment ${i.id} in roadmap.json`,
    })),
  }
}
if (!ph || !Array.isArray(ph.increments) || ph.increments.length === 0) {
  return {error: 'implement mode needs args.phase (one phase object from roadmap.json) or args.phaseNumber with args.increments [{id, name}]'}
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
  {key: 'navigation', lens: 'NAVIGATION CORRECTNESS: deep links before and after init, unknown and empty hashes, navigate() racing queued seeks and switches, routes at shared action starts and on other timelines, loop wraps, stop, timelineComplete, push vs replace exactly as D3 says, popstate never pushing, hashes that are not routes, Back/Forward across timelines, every position source. Trace the real code paths.'},
  {key: 'resources', lens: 'RESOURCES AND ISOLATION: listeners (popstate, hashchange, engine and eventbus) not removed on destroy or detach, the global window used instead of the factory window, two engines or an iframe on one page, per-tick allocation or work in the route lookup, history entries accumulating during playback, the 16 ms budget.'},
  {key: 'api', lens: 'API AND PROJECT RULES: exports in index.ts/runtime.ts, DOM-free entries untouched (nothing reachable from configuration-resolver.ts imports jquery or touches window), resolver errors name the JSON path, schema, generated metadata and committed READMEs in sync, lint conformance, TypeDoc on every public API, CHANGELOG and CLAUDE.md updated, tests named Given-When-Then and using the fixtures, no hand-edited generated files.'},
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
