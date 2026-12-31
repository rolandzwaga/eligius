/**
 * Checks that the published declaration files type-check in consumer projects.
 *
 * For each scenario this creates a throwaway consumer project in the OS temp
 * directory, installs the built package into its `node_modules/eligius` (a copy
 * of `package.json` and `dist/`), adds only the dependencies the scenario
 * allows, and runs `tsc --noEmit` with `skipLibCheck: false`, so the
 * `.d.mts` files themselves are checked.
 *
 * - `metadata` and `configuration-api` must work WITHOUT lottie-web, jquery and
 *   `@types/jquery`.
 * - The main entry must work with `@types/jquery` and WITHOUT lottie-web and gsap.
 * - The runtime entry must work with `@types/jquery` and WITHOUT lottie-web and
 *   gsap, and must not expose the fluent API or `EligiusResourceImporter`.
 * - All entries together, with `@types/jquery`, must not conflict.
 * - The Flip recipe (`src/recipes`, to be copied into a host project) must
 *   compile on its own, also with the options `tsc --init` switches on.
 *
 * Each scenario runs once with `moduleResolution: NodeNext` and once with
 * `moduleResolution: Bundler`. The consumers set `types: []`, so a global type
 * is only visible when the declarations reference it explicitly.
 *
 * Usage: `npm run build && npm run check:types` (add `-- --keep` to keep the
 * fixture projects for inspection).
 */
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const distDir = path.join(repoRoot, 'dist');
const require = createRequire(path.join(repoRoot, 'package.json'));
const tscPath = require.resolve('typescript/lib/tsc.js');

/** Resolves to `true` only when T is `any`. */
const IS_ANY = 'type IsAny<T> = 0 extends 1 & T ? true : false;';

const metadataConsumer = `
import {
  ctrlmetadata,
  eventmetadata,
  metadata,
  PARAMETER_TYPES,
} from 'eligius/metadata';
import type {
  IControllerMetadata,
  IEventMetadata,
  IOperationMetadata,
  TParameterTypes,
} from 'eligius/metadata';

${IS_ANY}
type DataOf<M> = M extends IOperationMetadata<infer T> ? T : never;
type CtrlDataOf<M> = M extends IControllerMetadata<infer T> ? T : never;

const addClass = metadata.addClass();
const category: string = addClass.category;
const lottie = ctrlmetadata.LottieController();
const event: IEventMetadata = eventmetadata.timelineSeekRequest();
const parameterType: TParameterTypes = 'ParameterType:className';
const parameterTypes: readonly TParameterTypes[] = PARAMETER_TYPES;

// The jQuery and lottie typed members must keep a real type, not collapse to any
type Selected = DataOf<typeof addClass>['selectedElement'];
type Renderer = CtrlDataOf<typeof lottie>['renderer'];
const selectedIsTyped: IsAny<Selected> = false;
const rendererIsTyped: IsAny<Renderer> = false;

export {
  category,
  event,
  parameterType,
  parameterTypes,
  selectedIsTyped,
  rendererIsTyped,
};
`;

const configurationApiConsumer = `
import {ConfigurationFactory} from 'eligius/configuration-api';
import type {
  IEngineConfiguration,
  IResolvedRoute,
  TRouteConfiguration,
} from 'eligius/configuration-api';

const factory = new ConfigurationFactory();
factory
  .init('en-US')
  .setContainerSelector('#app')
  .addTimeline('main', 'animation', 60, false, '#timeline');
factory
  .createTimelineAction('main', 'ShowTitle')
  .addDuration(0.5, 3)
  .addStartOperation('selectElement', {selector: '#title'})
  .next()
  .end();

const config: IEngineConfiguration = factory.getConfiguration();

// Routes (4.5.0): an action route or a position route, never both
const routes: TRouteConfiguration[] = [
  {name: 'intro', timelineUri: 'main', action: 'ShowTitle'},
  {name: 'chapter-2', timelineUri: 'main', position: 20},
];
config.routes = routes;
// @ts-expect-error a route has an action or a position, not both
const both: TRouteConfiguration = {name: 'x', timelineUri: 'main', action: 'A', position: 1};
const resolved: IResolvedRoute = {name: 'intro', timelineUri: 'main', position: 0.5, menu: true};
// Route menu fields (4.5.0): optional in configuration, menu always set once resolved
const menuRoute: TRouteConfiguration = {name: 'hidden', timelineUri: 'main', position: 2, label: 'Hidden', translationKey: 'menu.hidden', menu: false};
// @ts-expect-error a resolved route always has menu
const noMenu: IResolvedRoute = {name: 'x', timelineUri: 'main', position: 0};

export {config, both, resolved, menuRoute, noMenu};
`;

const mainConsumer = `
import {
  EligiusResourceImporter,
  EngineFactory,
  LottieController,
  VideoPositionSource,
} from 'eligius';
import type {
  IAddClassOperationData,
  IChoreography,
  IChoreographyContext,
  IGsapAnimation,
  IGsapCore,
  ILottieControllerMetadata,
  INavigateOptions,
  INavigateToRouteOperationData,
  IResolvedRoute,
  TChoreographyClass,
  TRouteChangeCause,
  TRouteHistoryMode,
  VideoPositionSourceConfig,
} from 'eligius';
import {navigateToRoute, RouteHistoryAdapter} from 'eligius';

${IS_ANY}

declare const element: JQuery<HTMLElement>;
const data: IAddClassOperationData = {selectedElement: element, className: 'a'};

const factory = new EngineFactory(new EligiusResourceImporter(), window);
const controller = new LottieController();
controller.animationItem?.play();
controller.animationItem?.goToAndStop(10, true);

// The jQuery and lottie typed members must keep a real type, not collapse to any
const selectedIsTyped: IsAny<IAddClassOperationData['selectedElement']> = false;
const itemIsTyped: IsAny<LottieController['animationItem']> = false;
const rendererIsTyped: IsAny<ILottieControllerMetadata['renderer']> = false;
const renderer: ILottieControllerMetadata['renderer'] = {
  preserveAspectRatio: 'xMidYMid meet',
  progressiveLoad: true,
};

// VideoPositionSource type-checks without any media player library, and 'options'
// is gone from its configuration (4.0.0)
const videoConfig: VideoPositionSourceConfig = {selector: '#video', sources: [{src: '/a.mp4', type: 'video/mp4'}], poster: '/p.jpg'};
const video = new VideoPositionSource(videoConfig);
// @ts-expect-error 'options' was removed in 4.0.0
const withOptions: VideoPositionSourceConfig = {selector: '#video', sources: [], options: {}};

// Routes (4.5.0)
declare const configuration: Parameters<EngineFactory['createEngine']>[0];
const routedFactory = new EngineFactory(new EligiusResourceImporter(), window, {
  routeHistory: {prefix: '#!/'},
});
const {engine} = routedFactory.createEngine(configuration);
const navigateOptions: INavigateOptions = {history: 'none', play: true};
const navigated: Promise<void> = engine.navigate('intro', navigateOptions);
const current: IResolvedRoute | undefined = engine.currentRoute;
const all: readonly IResolvedRoute[] = engine.routes;
const navigationPending: boolean = engine.navigationPending;
const pushNavigationPending: boolean = engine.pushNavigationPending;
engine.on('routeChange', (route, previous, cause: TRouteChangeCause, history: TRouteHistoryMode) => {
  void [route?.position, previous?.name, cause, history];
});
const adapter = new RouteHistoryAdapter(engine, window, {prefix: '#/'});
const routeData: INavigateToRouteOperationData = {routeName: 'intro'};
const routeOperation: typeof navigateToRoute = navigateToRoute;

// Choreographies (4.7.0) type-check without gsap, and 'gsap' is not any
class ChartIntro implements IChoreography {
  build({gsap, element, elements, options, duration}: IChoreographyContext): IGsapAnimation {
    return gsap
      .timeline()
      .from(elements, {opacity: 0, duration: duration ?? 1})
      .to(element, {backgroundColor: String(options.color), duration: 0.4});
  }
}
// A host that emits declarations has to be able to name the inferred type
export class FadeIn implements IChoreography {
  build({gsap, elements}: IChoreographyContext) {
    return gsap.timeline().from(elements, {opacity: 0, duration: 1});
  }
}
class NoResult {
  build(): void {}
}
const gsapIsTyped: IsAny<IChoreographyContext['gsap']> = false;
const defaultGsap: IGsapCore | undefined = undefined;
const choreographyClass: TChoreographyClass = ChartIntro;
const choreographyImporter = new EligiusResourceImporter({choreographies: {ChartIntro}});
const choreographyNames: string[] = choreographyImporter.getChoreographyNames();
// @ts-expect-error build must return an animation
const badImporter = new EligiusResourceImporter({choreographies: {NoResult}});

export {
  data,
  factory,
  selectedIsTyped,
  itemIsTyped,
  rendererIsTyped,
  renderer,
  video,
  withOptions,
  navigated,
  current,
  all,
  navigationPending,
  pushNavigationPending,
  adapter,
  routeData,
  routeOperation,
  gsapIsTyped,
  defaultGsap,
  choreographyClass,
  choreographyNames,
  badImporter,
};
`;

const runtimeConsumer = `
import {
  addClass,
  createImporter,
  DomContainerProvider,
  EngineFactory,
  LabelController,
  RafPositionSource,
  selectElement,
  SimplePlaylist,
} from 'eligius/runtime';
import type {
  IChoreography,
  IChoreographyContext,
  IImporterResources,
  IResourceImporter,
  IRouteHistoryOptions,
} from 'eligius/runtime';
import {navigateToRoute, RouteHistoryAdapter} from 'eligius/runtime';

${IS_ANY}

// Choreographies (4.7.0) type-check without gsap
export class ChartIntro implements IChoreography {
  build({gsap, element}: IChoreographyContext) {
    return gsap.timeline().to(element, {opacity: 0, duration: 1});
  }
}

const resources: IImporterResources = {
  operations: {selectElement, addClass, navigateToRoute},
  controllers: {LabelController},
  providers: {RafPositionSource, DomContainerProvider, SimplePlaylist},
  templates: {layout: '<div></div>'},
  choreographies: {ChartIntro},
};
const importer: IResourceImporter = createImporter(resources);
const factory = new EngineFactory(importer, window, {routeHistory: true});
const names: string[] = importer.getOperationNames();
const choreographyNames: string[] | undefined = importer.getChoreographyNames?.();
const historyOptions: IRouteHistoryOptions = {prefix: '#!/'};
const adapterClass: typeof RouteHistoryAdapter = RouteHistoryAdapter;

// The runtime entry must not expose the fluent API or the default importer
// @ts-expect-error ConfigurationFactory is only exported by 'eligius'
import {ConfigurationFactory} from 'eligius/runtime';
// @ts-expect-error EligiusResourceImporter is only exported by 'eligius'
import {EligiusResourceImporter} from 'eligius/runtime';

const selectedIsTyped: IsAny<Parameters<typeof addClass>[0]['selectedElement']> = false;

export {
  factory,
  names,
  ConfigurationFactory,
  EligiusResourceImporter,
  selectedIsTyped,
  historyOptions,
  adapterClass,
  choreographyNames,
};
`;

const messagesConsumer = `
import {readMessageEnvelope, type TMessageEnvelope} from 'eligius/messages';

const read = readMessageEnvelope({}, [{name: 'vote', argumentTypes: ['string']}]);
export const envelope: TMessageEnvelope | undefined =
  'refused' in read ? undefined : read;
// @ts-expect-error the messages entry does not expose the engine
import {EngineFactory} from 'eligius/messages';
export type _ = typeof EngineFactory;
`;

const lintConsumer = `
import {lintConfiguration, findFlowControlProblems} from 'eligius/lint';
import type {
  IEngineConfiguration,
  ILintDiagnostic,
  ILintOptions,
  IResolvedRoute,
  TLintSeverity,
  TRouteConfiguration,
} from 'eligius/lint';

declare const configuration: IEngineConfiguration;
const options: ILintOptions = {customOperations: ['trackEvent'], templates: ['layout']};
const diagnostics: ILintDiagnostic[] = lintConfiguration(configuration, options);
const severity: TLintSeverity | undefined = diagnostics[0]?.severity;
const problems = findFlowControlProblems(['when', 'endForEach']);
const index: number = problems[0].index;
// Routes (4.5.0): the route types are self-contained in the DOM-free entry
const route: TRouteConfiguration = {name: 'intro', timelineUri: 'main', position: 0};
const withRoutes: IEngineConfiguration = {...configuration, routes: [route]};
const resolvedPosition: IResolvedRoute['position'] = 0;

// @ts-expect-error the linter does not expose the engine
import {EngineFactory} from 'eligius/lint';

export {diagnostics, severity, index, EngineFactory, withRoutes, resolvedPosition};
`;

const allEntriesConsumer = `
import {LottieController} from 'eligius';
import {ConfigurationFactory} from 'eligius/configuration-api';
import {createImporter, clearGlobals as clearRuntimeGlobals} from 'eligius/runtime';
import {clearGlobals} from 'eligius';
import {ctrlmetadata, metadata, type IOperationMetadata} from 'eligius/metadata';

type DataOf<M> = M extends IOperationMetadata<infer T> ? T : never;

// A real jQuery object fits the structural jQuery type of the DOM-free entries
declare const element: JQuery<HTMLElement>;
const fromMetadata: DataOf<ReturnType<typeof metadata.addClass>> = {
  selectedElement: element,
  className: 'a',
};

// Both entries expose the same functions
const sameClear: typeof clearGlobals = clearRuntimeGlobals;

export {LottieController, ConfigurationFactory, ctrlmetadata, fromMetadata, createImporter, sameClear};
`;

type TScenario = {
  name: string;
  source: string;
  lib: string[];
  /** Packages copied from the repo's node_modules into the fixture */
  packages: string[];
  /** Also reports the types that a consumer that emits declarations cannot name */
  declaration?: boolean;
  /** Options on top of `strict` */
  compilerOptions?: Record<string, boolean>;
};

const scenarios: TScenario[] = [
  {
    name: 'metadata, no jquery, no lottie-web',
    source: metadataConsumer,
    lib: ['ES2022', 'DOM'],
    packages: [],
  },
  {
    name: 'configuration-api, no jquery, no lottie-web',
    source: configurationApiConsumer,
    lib: ['ES2022', 'DOM'],
    packages: [],
  },
  {
    name: 'messages, no jquery, no lottie-web',
    source: messagesConsumer,
    lib: ['ES2022'],
    packages: [],
  },
  {
    name: 'lint, no jquery, no lottie-web',
    source: lintConsumer,
    lib: ['ES2022', 'DOM'],
    packages: [],
  },
  {
    name: 'main, @types/jquery, no lottie-web',
    source: mainConsumer,
    declaration: true,
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    packages: ['@types/jquery'],
  },
  {
    name: 'runtime, @types/jquery, no lottie-web',
    source: runtimeConsumer,
    declaration: true,
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    packages: ['@types/jquery'],
  },
  {
    name: 'all entries, @types/jquery, no lottie-web',
    source: allEntriesConsumer,
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    packages: ['@types/jquery'],
  },
  {
    name: 'Flip recipe copied into a project, no gsap',
    source: fs.readFileSync(
      path.join(repoRoot, 'src', 'recipes', 'gsap', 'flip-jumps.ts'),
      'utf8'
    ),
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    packages: [],
    compilerOptions: {
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      isolatedModules: true,
      verbatimModuleSyntax: true,
    },
  },
];

const moduleResolutions = [
  {module: 'NodeNext', moduleResolution: 'NodeNext'},
  {module: 'ESNext', moduleResolution: 'Bundler'},
  // Older consumers: resolves subpaths through package.json typesVersions
  {module: 'ESNext', moduleResolution: 'Node10'},
];

function installEligius(nodeModules: string) {
  const target = path.join(nodeModules, 'eligius');
  fs.mkdirSync(target, {recursive: true});
  fs.copyFileSync(
    path.join(repoRoot, 'package.json'),
    path.join(target, 'package.json')
  );
  fs.cpSync(distDir, path.join(target, 'dist'), {
    recursive: true,
    filter: source => !source.endsWith('.map'),
  });
}

function createFixture(
  root: string,
  scenario: TScenario,
  resolution: (typeof moduleResolutions)[number]
): string {
  const dir = fs.mkdtempSync(path.join(root, 'consumer-'));
  const nodeModules = path.join(dir, 'node_modules');
  installEligius(nodeModules);
  for (const pkg of scenario.packages) {
    fs.cpSync(
      path.join(repoRoot, 'node_modules', pkg),
      path.join(nodeModules, pkg),
      {recursive: true}
    );
  }
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({name: 'consumer', private: true, type: 'module'}, null, 2)
  );
  fs.writeFileSync(
    path.join(dir, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          ...resolution,
          target: 'ES2022',
          lib: scenario.lib,
          strict: true,
          ...scenario.compilerOptions,
          noEmit: true,
          declaration: scenario.declaration ?? false,
          skipLibCheck: false,
          types: [],
        },
        files: ['index.ts'],
      },
      null,
      2
    )
  );
  fs.writeFileSync(path.join(dir, 'index.ts'), scenario.source);
  return dir;
}

function main(): number {
  const missing = [
    'index',
    'runtime',
    'metadata',
    'configuration-api',
    'lint',
    'messages',
  ].filter(entry => !fs.existsSync(path.join(distDir, `${entry}.d.mts`)));
  if (missing.length) {
    console.error(
      `Missing declarations for ${missing.join(', ')} in dist/. Run 'npm run build' first.`
    );
    return 1;
  }

  const keep = process.argv.includes('--keep');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eligius-dist-types-'));
  let failures = 0;

  try {
    for (const scenario of scenarios) {
      for (const resolution of moduleResolutions) {
        const label = `${scenario.name} [${resolution.moduleResolution}]`;
        const dir = createFixture(root, scenario, resolution);
        const result = spawnSync(
          process.execPath,
          [tscPath, '-p', dir, '--pretty', 'false'],
          {encoding: 'utf8'}
        );
        if (result.status === 0) {
          console.log(`PASS  ${label}`);
        } else {
          failures++;
          console.error(`FAIL  ${label}`);
          console.error(`${result.stdout}${result.stderr}`.trim());
        }
      }
    }
  } finally {
    if (keep) {
      console.log(`Fixtures kept in ${root}`);
    } else {
      fs.rmSync(root, {recursive: true, force: true});
    }
  }

  return failures ? 1 : 0;
}

process.exitCode = main();
