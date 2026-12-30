import {CanvasController} from '@controllers/canvas-controller.ts';
import {LottieController} from '@controllers/lottie-controller.ts';
import {PinnedLabelController} from '@controllers/pinned-label-controller.ts';
import type {
  IProjectedPoint,
  IRenderer,
  IRendererContext,
  TProjectionAnchor,
} from '@controllers/types.ts';
import type {IEventbus} from '@eventbus/index.ts';
import {createImporter, EligiusResourceImporter} from '@importer/index.ts';
import {addControllerToElement} from '@operation/add-controller-to-element.ts';
import {animateParameter} from '@operation/animate-parameter.ts';
import {getControllerInstance} from '@operation/get-controller-instance.ts';
import {getElementControllers} from '@operation/helper/get-element-data.ts';
import {removeControllerFromElement} from '@operation/remove-controller-from-element.ts';
import {selectElement} from '@operation/select-element.ts';
import {setParameter} from '@operation/set-parameter.ts';
import {
  type IFake2DContext,
  type IFakeContexts,
  type IFakeWebGLContext,
  installFakeContexts,
} from '@test/fixtures/canvas-factory.ts';
import {
  CANVAS_SCENE_TEMPLATES,
  createCanvasSceneConfiguration,
  GLOBE_SHADER_NAME,
  ISS_LABEL_TEXT,
  POINT_ANCHOR,
  POINT_LABEL_STYLE,
  SET_ZOOM_EVENT,
  SET_ZOOM_VALUE,
  zoomValue,
} from '@test/fixtures/canvas-scene-configuration.ts';
import {
  createManualFrameScheduler,
  type IManualFrameScheduler,
} from '@test/fixtures/frame-scheduler-factory.ts';
import {
  stubIntersectionObserver,
  stubMatchMedia,
  stubResizeObserver,
} from '@test/fixtures/observer-factory.ts';
import {DomContainerProvider} from '@timelineproviders/container-providers/dom-container-provider.ts';
import {SimplePlaylist} from '@timelineproviders/playlist/simple-playlist.ts';
import {RafPositionSource} from '@timelineproviders/position-sources/raf-position-source.ts';
import {applyOperation} from '@util/apply-operation.ts';
import {ParameterRegistry} from '@util/parameter-registry.ts';
import $ from 'jquery';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';
import {EngineFactory} from '@/engine-factory.ts';
import type {
  IEngineFactoryResult,
  IFrameInfo,
  IResourceImporter,
  TFrameCause,
  TParameterValue,
} from '@/types.ts';

/**
 * Canvas rendering end to end (008 phase 3): a factory-built engine (real
 * EngineFactory, resource importer, ConfigurationResolver and
 * RafPositionSource) attaches a LottieController, two CanvasControllers and
 * two PinnedLabelControllers in one init action, animates a renderer
 * parameter from a timeline action and sets it from an event action.
 *
 * Ticks come from the real `animationInterval`, driven by fake timers, a
 * mocked `performance.now` and a `requestAnimationFrame` stub that runs the
 * tick at once. Display frames come from the manual frame scheduler passed as
 * `engineOptions.frameScheduler`, so every frame runs when the test flushes
 * it, at the current fake time. jsdom has no canvas, no layout and no
 * observers: the canvas and observer fixtures stand in, and every canvas
 * measures 400 by 300 CSS pixels at a device pixel ratio of 2.
 */

const TICK = 100;
const CANVAS_WIDTH = 400;
const CANVAS_HEIGHT = 300;
const PIXEL_RATIO = 2;

/** The named anchor `ISS` moves along x with the position the Globe rendered. */
const ISS_Y = 150;
function issX(position: number): number {
  return 100 + 30 * position;
}

type TLogEntry =
  | {
      kind: 'setParameter';
      who: string;
      name: string;
      value: TParameterValue;
    }
  | {
      kind: 'render';
      who: string;
      position: number;
      deltaTime: number;
      cause: TFrameCause;
    }
  | {kind: 'transform'; who: string; value: string};

/** setParameter, render and label transform writes, in call order. */
let log: TLogEntry[] = [];

/** When set, every Globe setup waits for it. */
let globeSetupGate: Promise<void> | null = null;

/**
 * A WebGL2 renderer with one parameter, `cameraDistance`, that projects world
 * points (`[x, y, z]`, visible when z > 0) and the named anchor `ISS`, which
 * moves with the rendered position. Every projection of an instance is
 * shifted by its `offset`, 50 px per instance created before it, so two
 * engines' labels can be told apart.
 */
class Globe implements IRenderer<WebGL2RenderingContext> {
  static instances: Globe[] = [];

  readonly contextType = 'webgl2';
  readonly parameterNames = ['cameraDistance'];
  readonly offset: number;
  context: IRendererContext<WebGL2RenderingContext> | null = null;
  setupCompleted = false;
  disposeCount = 0;
  projectCount = 0;
  private _issX = issX(0);

  constructor(readonly eventbus: IEventbus) {
    this.offset = Globe.instances.length * 50;
    Globe.instances.push(this);
  }

  async setup(context: IRendererContext<WebGL2RenderingContext>) {
    this.context = context;
    if (globeSetupGate) {
      await globeSetupGate;
    }
    this.setupCompleted = true;
  }

  render(frame: IFrameInfo): void {
    this._issX = issX(frame.position);
    log.push({
      kind: 'render',
      who: 'Globe',
      position: frame.position,
      deltaTime: frame.deltaTime,
      cause: frame.cause,
    });
    this.context?.context.drawArrays(4, 0, 3);
  }

  setParameter(name: string, value: TParameterValue): void {
    log.push({kind: 'setParameter', who: 'Globe', name, value});
  }

  project(anchor: TProjectionAnchor, out: IProjectedPoint): boolean {
    this.projectCount++;
    if (anchor === 'ISS') {
      out.x = this._issX + this.offset;
      out.y = ISS_Y;
      out.visible = true;
      return true;
    }
    if (Array.isArray(anchor)) {
      out.x = anchor[0] + this.offset;
      out.y = anchor[1];
      out.visible = (anchor[2] ?? 0) > 0;
      return true;
    }
    return false;
  }

  dispose(): void {
    this.disposeCount++;
  }
}

/** A canvas 2D renderer that draws a bar as wide as the position. */
class Sketch implements IRenderer<CanvasRenderingContext2D> {
  static instances: Sketch[] = [];

  readonly contextType = '2d';
  context: CanvasRenderingContext2D | null = null;
  disposeCount = 0;

  constructor(readonly eventbus: IEventbus) {
    Sketch.instances.push(this);
  }

  setup(context: IRendererContext<CanvasRenderingContext2D>): void {
    this.context = context.context;
  }

  render(frame: IFrameInfo): void {
    log.push({
      kind: 'render',
      who: 'Sketch',
      position: frame.position,
      deltaTime: frame.deltaTime,
      cause: frame.cause,
    });
    this.context?.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    this.context?.fillRect(0, 0, frame.position * 10, 10);
  }

  dispose(): void {
    this.disposeCount++;
  }
}

function createDefaultImporter(): IResourceImporter {
  return new EligiusResourceImporter({
    renderers: {Globe, Sketch},
    templates: {...CANVAS_SCENE_TEMPLATES},
  });
}

function createMinimalImporter(): IResourceImporter {
  return createImporter({
    operations: {
      selectElement,
      getControllerInstance,
      addControllerToElement,
      animateParameter,
      setParameter,
    },
    providers: {RafPositionSource, DomContainerProvider, SimplePlaylist},
    controllers: {CanvasController, PinnedLabelController, LottieController},
    renderers: {Globe, Sketch},
    templates: {...CANVAS_SCENE_TEMPLATES},
  });
}

/** The transform PinnedLabelController writes for a projected point. */
function labelTransform(x: number, y: number): string {
  const round = (value: number) =>
    Math.round(value * PIXEL_RATIO) / PIXEL_RATIO;
  return `translate(${round(x)}px, ${round(y)}px) translate(-50%, -50%)`;
}

/**
 * Logs every `transform` written to the element's inline style, and still
 * applies it: an own accessor in front of the CSSStyleDeclaration one.
 */
function spyOnTransform(element: HTMLElement, who: string): void {
  const {style} = element;
  let prototype: object | null = Object.getPrototypeOf(style);
  let descriptor: PropertyDescriptor | undefined;
  while (prototype && !descriptor) {
    descriptor = Object.getOwnPropertyDescriptor(prototype, 'transform');
    prototype = Object.getPrototypeOf(prototype);
  }
  if (!descriptor?.get || !descriptor.set) {
    throw new Error('CSSStyleDeclaration has no transform accessor');
  }
  const {get, set} = descriptor;
  Object.defineProperty(style, 'transform', {
    configurable: true,
    get: () => get.call(style),
    set: (value: string) => {
      log.push({kind: 'transform', who, value});
      set.call(style, value);
    },
  });
}

/** Lets the promise chains of dispatched actions finish. */
async function settle() {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
}

describe('Canvas rendering (integration)', () => {
  let now: number;
  let manual: IManualFrameScheduler;
  let contexts: IFakeContexts;
  let engineFactory: EngineFactory | undefined;
  let results: IEngineFactoryResult[];
  let roots: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    now = 10_000; // the page has been open for 10 s
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    // animationInterval anchors to document.timeline when there is one
    Object.defineProperty(document, 'timeline', {
      value: undefined,
      configurable: true,
    });
    // ticks only: the frame scheduler below delivers the display frames
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        callback(now);
        return 1;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    contexts = installFakeContexts();
    stubResizeObserver();
    stubIntersectionObserver();
    stubMatchMedia({pixelRatio: PIXEL_RATIO});
    // jsdom does no layout: every canvas is 400 by 300 CSS pixels
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(
      function (this: Element) {
        return this instanceof HTMLCanvasElement ? CANVAS_WIDTH : 0;
      }
    );
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
      function (this: Element) {
        return this instanceof HTMLCanvasElement ? CANVAS_HEIGHT : 0;
      }
    );
    log = [];
    globeSetupGate = null;
    Globe.instances = [];
    Sketch.instances = [];
    manual = createManualFrameScheduler();
    engineFactory = undefined;
    results = [];
    roots = [];
  });

  afterEach(async () => {
    for (const result of results) {
      await result.destroy().catch(() => {});
    }
    engineFactory?.destroy();
    for (const root of roots) {
      $(`#${root}`).remove();
    }
    Reflect.deleteProperty(document, 'timeline');
    vi.useRealTimers();
  });

  /** Creates an engine for the scene in a new root element, without init. */
  function createScene(
    rootId = 'canvas-root',
    importer: IResourceImporter = createDefaultImporter()
  ): IEngineFactoryResult {
    $(`<div id="${rootId}"></div>`).appendTo(document.body);
    roots.push(rootId);
    engineFactory ??= new EngineFactory(importer, window, {
      engineOptions: {frameScheduler: manual.scheduler},
    });
    const result = engineFactory.createEngine(
      createCanvasSceneConfiguration(rootId)
    );
    results.push(result);
    return result;
  }

  /** Creates the scene, runs init and spies on the labels' transforms. */
  async function initScene(
    rootId = 'canvas-root',
    importer?: IResourceImporter
  ): Promise<IEngineFactoryResult> {
    const result = createScene(rootId, importer);
    await result.engine.init();
    spyOnTransform(label(rootId, 'point'), `${rootId}:point`);
    spyOnTransform(label(rootId, 'iss'), `${rootId}:iss`);
    return result;
  }

  function label(rootId: string, which: 'point' | 'iss'): HTMLElement {
    return $(`#${rootId} .label-${which}`)[0];
  }

  function canvasOf(rootId: string, host: 'globe' | 'sketch') {
    return $(`#${rootId} .${host} > canvas.eligius-canvas`)[0] as
      | HTMLCanvasElement
      | undefined;
  }

  /** Advances the fake clock; ticks that fall due run, then their actions. */
  async function advance(ms: number) {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
    await settle();
  }

  /**
   * Runs the pending display frame at the current time.
   *
   * @returns The log entries of that frame
   */
  function flushFrame(): TLogEntry[] {
    const before = log.length;
    manual.flush(now);
    return log.slice(before);
  }

  /** Advances `count` steps of `ms`, flushing a frame after each. */
  async function play(count: number, ms: number): Promise<TLogEntry[][]> {
    const frames: TLogEntry[][] = [];
    for (let i = 0; i < count; i++) {
      await advance(ms);
      frames.push(flushFrame());
    }
    return frames;
  }

  function renders(who: string, entries: TLogEntry[] = log) {
    return entries.filter(
      (entry): entry is Extract<TLogEntry, {kind: 'render'}> =>
        entry.kind === 'render' && entry.who === who
    );
  }

  test("given Globe attached in an init action, when engine.init() resolves, then setup has completed, saw options.fragmentShader equal to the registered template source, and the renderer was constructed with the engine's eventbus", async () => {
    // given
    const result = createScene();

    // when
    await result.engine.init();

    // then
    expect(Globe.instances).toHaveLength(1);
    const [globe] = Globe.instances;
    expect(globe.setupCompleted).toBe(true);
    expect(globe.context?.options.fragmentShader).toBe(
      CANVAS_SCENE_TEMPLATES[GLOBE_SHADER_NAME]
    );
    expect(globe.context?.options.fragmentShader).toBe('void main() {}');
    expect(globe.eventbus).toBe(result.eventbus);
    expect(globe.context?.eventbus).toBe(result.eventbus);
    expect(globe.context?.services).toBe(result.services);
  });

  test("given the init action with a Lottie, two canvases and two labels, then the Lottie registered 'intro', Globe registered 'globe', the Sketch canvas registered no parameter target and has the default maxPixelRatio, and each label is placed from its own anchor", async () => {
    // given
    const register = vi.spyOn(ParameterRegistry.prototype, 'register');

    // when
    const result = await initScene();
    flushFrame();

    // then: only the Lottie and the Globe registered a target
    expect(register.mock.calls.map(([name]) => name)).toEqual([
      'intro',
      'globe',
    ]);
    const registry = result.services.getParameterRegistry();
    expect(registry.find('intro')).toBeDefined();
    expect(registry.find('globe')).toBeDefined();
    // the Sketch canvas inherited neither the label's target nor the
    // Globe's maxPixelRatio of 1
    const [sketchController] = getElementControllers(
      $('#canvas-root .sketch')
    ) as CanvasController[];
    expect(sketchController).toBeInstanceOf(CanvasController);
    expect(sketchController.operationData).toMatchObject({
      renderer: 'Sketch',
      maxPixelRatio: 2,
    });
    expect(sketchController.operationData?.target).toBeUndefined();
    expect(sketchController.operationData?.rendererOptions).toEqual({});
    expect(canvasOf('canvas-root', 'sketch')?.width).toBe(
      CANVAS_WIDTH * PIXEL_RATIO
    );
    expect(canvasOf('canvas-root', 'globe')?.width).toBe(CANVAS_WIDTH);
    // each label from its own anchor
    const point = label('canvas-root', 'point');
    const iss = label('canvas-root', 'iss');
    expect(point.style.transform).toBe(
      labelTransform(POINT_ANCHOR[0], POINT_ANCHOR[1])
    );
    expect(iss.style.transform).toBe(labelTransform(issX(0), ISS_Y));
    expect(point.style.visibility).toBe('visible');
    expect(iss.style.visibility).toBe('visible');
    expect(iss.textContent).toBe(ISS_LABEL_TEXT);
  });

  test("given animateParameter on 'globe' over [2, 6), when frames at 3 and 4 are flushed, then each frame logs setParameter, then render, then the label transform writes", async () => {
    // given
    const {engine} = await initScene();
    flushFrame();
    await engine.start();
    flushFrame();

    // when
    const atThree = (await play(30, TICK)).at(-1);
    const atFour = (await play(10, TICK)).at(-1);

    // then
    expect(engine.position).toBeCloseTo(4, 9);
    for (const [position, entries] of [
      [3, atThree],
      [4, atFour],
    ] as const) {
      expect(entries).toEqual([
        {
          kind: 'setParameter',
          who: 'Globe',
          name: 'cameraDistance',
          value: expect.closeTo(zoomValue(position), 9),
        },
        expect.objectContaining({
          kind: 'render',
          who: 'Globe',
          position: expect.closeTo(position, 9),
        }),
        expect.objectContaining({
          kind: 'render',
          who: 'Sketch',
          position: expect.closeTo(position, 9),
        }),
        {
          kind: 'transform',
          who: 'canvas-root:iss',
          value: labelTransform(issX(position), ISS_Y),
        },
      ]);
    }
  });

  test("given the label on anchor 'ISS', when frames at changing positions are flushed, then its transform follows the moving anchor in the same frame as each render", async () => {
    // given
    const {engine} = await initScene();
    flushFrame();
    await engine.start();
    flushFrame();

    // when: frames between and on ticks, before the ramp starts
    const frames = await play(12, 37);

    // then
    expect(frames).toHaveLength(12);
    let previous = Number.NaN;
    for (const entries of frames) {
      const [render] = renders('Globe', entries);
      expect(render).toBeDefined();
      expect(render.position).not.toBe(previous);
      previous = render.position;
      const transforms = entries.filter(
        entry => entry.kind === 'transform' && entry.who === 'canvas-root:iss'
      );
      expect(transforms).toEqual([
        {
          kind: 'transform',
          who: 'canvas-root:iss',
          value: labelTransform(issX(render.position), ISS_Y),
        },
      ]);
      expect(entries.indexOf(transforms[0])).toBeGreaterThan(
        entries.indexOf(render)
      );
    }
    // the frames moved on between ticks too: the label shows the last
    // rendered position, not the last tick's engine.position
    expect(previous).toBeGreaterThan(engine.position);
    expect(label('canvas-root', 'iss').style.transform).toBe(
      labelTransform(issX(previous), ISS_Y)
    );
  });

  test("given a paused engine, when the event action's setParameter runs and one frame is flushed, then Globe renders exactly once more and the labels are projected again", async () => {
    // given
    const {engine, eventbus} = await initScene();
    flushFrame();
    await engine.start();
    flushFrame();
    await play(10, TICK);
    engine.pause();
    await settle();
    flushFrame();
    expect(manual.pending()).toBe(0);
    const [globe] = Globe.instances;
    const globeRenders = renders('Globe').length;
    const projections = globe.projectCount;

    const before = log.length;

    // when
    eventbus.broadcast(SET_ZOOM_EVENT as any, []);
    await settle();
    expect(manual.pending()).toBe(1);
    flushFrame();

    // then: the write reached the renderer at once, the frame drew it
    expect(log.slice(before, before + 2)).toEqual([
      {
        kind: 'setParameter',
        who: 'Globe',
        name: 'cameraDistance',
        value: SET_ZOOM_VALUE,
      },
      expect.objectContaining({
        kind: 'render',
        who: 'Globe',
        position: engine.position,
        cause: 'invalidate',
      }),
    ]);
    expect(renders('Globe')).toHaveLength(globeRenders + 1);
    expect(globe.projectCount).toBe(projections + 2);
    // nothing more follows
    await advance(TICK);
    flushFrame();
    expect(renders('Globe')).toHaveLength(globeRenders + 1);
    expect(manual.pending()).toBe(0);
  });

  test("given a paused engine with visible labels on 'globe', when removeControllerFromElement detaches the Globe CanvasController and the requested frame is flushed, then both labels are hidden", async () => {
    // given
    const {engine, eventbus, services} = await initScene();
    flushFrame();
    await engine.start();
    flushFrame();
    await play(10, TICK);
    engine.pause();
    await settle();
    flushFrame();
    expect(manual.pending()).toBe(0);
    const point = label('canvas-root', 'point');
    const iss = label('canvas-root', 'iss');
    expect(point.style.visibility).toBe('visible');
    expect(iss.style.visibility).toBe('visible');

    // when
    applyOperation(
      removeControllerFromElement,
      {
        selectedElement: $('#canvas-root .globe'),
        controllerName: 'CanvasController',
      },
      {currentIndex: -1, operations: [], eventbus, services}
    );

    // then
    expect(canvasOf('canvas-root', 'globe')).toBeUndefined();
    expect(services.getParameterRegistry().find('globe')).toBeUndefined();
    expect(manual.pending()).toBe(1);
    flushFrame();
    expect(point.style.visibility).toBe('hidden');
    expect(iss.style.visibility).toBe('hidden');
    expect(engine.playState).toBe('paused');
  });

  test('given a playing scene, when requestFrame() is called between two frames, then the next frame has deltaTime equal to the wall delta', async () => {
    // given
    const {engine} = await initScene();
    flushFrame();
    await engine.start();
    flushFrame();
    await play(5, TICK / 5);

    // when
    await advance(10);
    engine.requestFrame();
    await advance(10);
    const entries = flushFrame();

    // then
    const [render] = renders('Globe', entries);
    expect(render).toMatchObject({cause: 'frame'});
    expect(render.deltaTime).toBeCloseTo(0.02, 9);
  });

  test('given a playing scene, when pause() is called and three more frames are flushed, then exactly one more render happens, at engine.position', async () => {
    // given: playing inside the ramp, between two ticks
    const {engine} = await initScene();
    flushFrame();
    await engine.start();
    flushFrame();
    await play(30, TICK);
    await play(2, TICK / 5);
    await advance(TICK / 5);
    const globeRenders = renders('Globe').length;

    // when
    engine.pause();
    await settle();
    const frames: TLogEntry[][] = [flushFrame()];
    for (let i = 0; i < 2; i++) {
      await advance(16);
      frames.push(flushFrame());
    }

    // then
    expect(engine.position).toBeCloseTo(3.06, 9);
    const after = renders('Globe').slice(globeRenders);
    expect(after).toEqual([
      expect.objectContaining({
        position: engine.position,
        cause: 'pause',
      }),
    ]);
    expect(renders('Globe', frames[0])).toHaveLength(1);
  });

  test('given the Sketch renderer, when the engine plays, then its fake 2D context records one draw per changed frame', async () => {
    // given
    const {engine} = await initScene();
    flushFrame();
    await engine.start();
    flushFrame();
    const sketchCanvas = canvasOf('canvas-root', 'sketch')!;
    const context2d = contexts.contextFor(sketchCanvas, '2d') as IFake2DContext;
    expect(context2d).toBe(Sketch.instances[0].context);
    context2d.fillRect.mockClear();

    // when: ten frames that move on, each followed by one at the same time
    const positions: number[] = [];
    for (let i = 0; i < 10; i++) {
      await advance(30);
      flushFrame();
      positions.push(engine.position);
      flushFrame();
    }

    // then
    expect(context2d.fillRect).toHaveBeenCalledTimes(10);
    const widths = context2d.fillRect.mock.calls.map(([, , width]) => width);
    for (let i = 1; i < widths.length; i++) {
      expect(widths[i]).toBeGreaterThan(widths[i - 1]);
    }
    expect(
      renders('Sketch')
        .slice(-10)
        .map(entry => entry.cause)
    ).toEqual(Array(10).fill('frame'));
    expect(positions.at(-1)).toBeGreaterThan(0);
  });

  test("given destroy() while Globe's setup is still pending in the init action, when setup resolves, then no later operation of that init action ran (no label attached), dispose ran once and engine.init() rejects", async () => {
    // given
    let releaseSetup!: () => void;
    globeSetupGate = new Promise<void>(resolve => {
      releaseSetup = resolve;
    });
    const labelAttach = vi.spyOn(PinnedLabelController.prototype, 'attach');
    const result = createScene();
    const init = result.engine.init();
    const initOutcome = init.then(
      () => 'resolved',
      (error: unknown) => error
    );
    for (let i = 0; i < 50 && !Globe.instances[0]?.context; i++) {
      await vi.advanceTimersByTimeAsync(0);
      await settle();
    }
    const [globe] = Globe.instances;
    expect(Globe.instances).toHaveLength(1);
    expect(globe.context).not.toBeNull();
    expect(globe.setupCompleted).toBe(false);

    // when
    const destroyed = result.destroy();
    releaseSetup();
    const outcome = await initOutcome;
    await destroyed;
    results = [];

    // then
    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toBe(
      'EligiusEngine.init(): the engine was destroyed before it completed'
    );
    expect(labelAttach).not.toHaveBeenCalled();
    expect(Sketch.instances).toHaveLength(0);
    expect(globe.disposeCount).toBe(1);
    expect(globe.context?.canvas.parentNode).toBeNull();
    expect(log).toEqual([]);
  });

  test("given destroy(), then both renderers' dispose ran once, loseContext ran for the webgl2 context only, both canvases are gone and the labels' inline styles are restored", async () => {
    // given
    const result = await initScene();
    flushFrame();
    await result.engine.start();
    await play(5, TICK);
    const globeCanvas = canvasOf('canvas-root', 'globe')!;
    const sketchCanvas = canvasOf('canvas-root', 'sketch')!;
    const point = label('canvas-root', 'point');
    const iss = label('canvas-root', 'iss');
    expect(point.style.position).toBe('absolute');
    const webgl = contexts.contextFor(
      globeCanvas,
      'webgl2'
    ) as IFakeWebGLContext;

    // when
    await result.destroy();
    results = [];

    // then
    expect(Globe.instances.map(globe => globe.disposeCount)).toEqual([1]);
    expect(Sketch.instances.map(sketch => sketch.disposeCount)).toEqual([1]);
    expect(webgl.loseContextExtension.loseContext).toHaveBeenCalledTimes(1);
    expect(contexts.contextFor(sketchCanvas)?.fakeType).toBe('2d');
    expect(contexts.contextFor(sketchCanvas, 'webgl')).toBeUndefined();
    expect(contexts.contextFor(sketchCanvas, 'webgl2')).toBeUndefined();
    expect(globeCanvas.parentNode).toBeNull();
    expect(sketchCanvas.parentNode).toBeNull();
    expect(point.style.cssText).toBe(POINT_LABEL_STYLE);
    expect(iss.style.cssText).toBe('');
  });

  test("given two engines on one page, each with a CanvasController target 'globe' and a label, then each label is placed from its own engine's renderer, and destroying one engine releases only its own canvas and context", async () => {
    // given
    const first = await initScene('canvas-a');
    const second = await initScene('canvas-b');
    flushFrame();
    const [globeA, globeB] = Globe.instances;
    expect(globeA.eventbus).toBe(first.eventbus);
    expect(globeB.eventbus).toBe(second.eventbus);
    expect(globeB.offset).toBe(50);

    // then: each label from its own renderer
    expect(label('canvas-a', 'point').style.transform).toBe(
      labelTransform(POINT_ANCHOR[0], POINT_ANCHOR[1])
    );
    expect(label('canvas-b', 'point').style.transform).toBe(
      labelTransform(POINT_ANCHOR[0] + 50, POINT_ANCHOR[1])
    );
    expect(label('canvas-a', 'iss').style.transform).toBe(
      labelTransform(issX(0), ISS_Y)
    );
    expect(label('canvas-b', 'iss').style.transform).toBe(
      labelTransform(issX(0) + 50, ISS_Y)
    );
    const canvasA = canvasOf('canvas-a', 'globe')!;
    const canvasB = canvasOf('canvas-b', 'globe')!;
    const webglA = contexts.contextFor(canvasA, 'webgl2') as IFakeWebGLContext;
    const webglB = contexts.contextFor(canvasB, 'webgl2') as IFakeWebGLContext;

    // when
    await first.destroy();
    results = [second];

    // then
    expect(globeA.disposeCount).toBe(1);
    expect(globeB.disposeCount).toBe(0);
    expect(canvasA.parentNode).toBeNull();
    expect(canvasB.isConnected).toBe(true);
    expect(canvasOf('canvas-b', 'sketch')?.isConnected).toBe(true);
    expect(webglA.loseContextExtension.loseContext).toHaveBeenCalledTimes(1);
    expect(webglB.loseContextExtension.loseContext).not.toHaveBeenCalled();
    // the second engine still renders and places its labels
    await second.engine.start();
    const frames = await play(3, TICK);
    const renderedB = frames.flat().filter(entry => entry.kind === 'render');
    expect(renderedB.length).toBeGreaterThan(0);
    expect(label('canvas-b', 'iss').style.transform).toBe(
      labelTransform(issX(second.engine.position) + 50, ISS_Y)
    );
    expect(second.services.getParameterRegistry().find('globe')).toBeDefined();
  });

  test('given createImporter({operations, providers, controllers: {CanvasController, PinnedLabelController, LottieController}, renderers: {Globe, Sketch}, templates}), when the same configuration plays, then the same draws happen', async () => {
    // given: the scene played with the EligiusResourceImporter
    async function playScene(importer: IResourceImporter) {
      log = [];
      Globe.instances = [];
      Sketch.instances = [];
      const result = await initScene('canvas-root', importer);
      flushFrame();
      await result.engine.start();
      flushFrame();
      await play(30, 90);
      const globe = Globe.instances[0];
      const sketchContext = Sketch.instances[0].context as unknown as
        | IFake2DContext
        | undefined;
      const played = {
        log: log.map(entry =>
          entry.kind === 'render'
            ? {
                ...entry,
                position: entry.position.toFixed(9),
                deltaTime: entry.deltaTime.toFixed(9),
              }
            : entry
        ),
        draws: [
          (globe.context?.context as unknown as IFakeWebGLContext | undefined)
            ?.drawArrays.mock.calls.length,
          sketchContext?.fillRect.mock.calls,
        ],
      };
      await result.destroy();
      results = [];
      $('#canvas-root').remove();
      return played;
    }
    const reference = await playScene(createDefaultImporter());
    engineFactory?.destroy();
    engineFactory = undefined;

    // when
    const minimal = await playScene(createMinimalImporter());

    // then
    expect(reference.log.length).toBeGreaterThan(30);
    expect(reference.log.some(entry => entry.kind === 'setParameter')).toBe(
      true
    );
    expect(minimal).toEqual(reference);
  });
});
