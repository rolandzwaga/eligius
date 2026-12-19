import type {
  ICanvasSize,
  IProjectedPoint,
  IRenderer,
  IRendererContext,
  TCanvasContextType,
  TProjectionAnchor,
} from '@controllers/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {type Mock, type MockInstance, vi} from 'vitest';
import type {IFrameInfo, TParameterValue} from '@/types.ts';

/**
 * Helpers for testing code that creates canvas contexts and drives host
 * renderers under jsdom. jsdom has no canvas implementation (without the
 * optional `canvas` package `getContext` logs "Not implemented" and returns
 * `null`), no WebGL and never fires context loss events; these helpers fill
 * those gaps.
 */

/** The context types the fakes stand in for. */
export type TFakeContextType = Exclude<TCanvasContextType, 'none'>;

/** The `WEBGL_lose_context` extension of a fake WebGL context. */
export interface IFakeLoseContextExtension {
  /** Marks the context lost; `isContextLost()` returns `true` afterwards. */
  loseContext: Mock<() => void>;
  /** Clears the lost mark. */
  restoreContext: Mock<() => void>;
}

/** A recording fake of `CanvasRenderingContext2D`. */
export interface IFake2DContext {
  readonly fakeType: '2d';
  readonly canvas: HTMLCanvasElement;
  /** The attributes passed to the `getContext` call that created it. */
  readonly attributes: unknown;
  clearRect: Mock<CanvasRenderingContext2D['clearRect']>;
  fillRect: Mock<CanvasRenderingContext2D['fillRect']>;
  drawImage: Mock<(...args: unknown[]) => void>;
  setTransform: Mock<(...args: unknown[]) => void>;
}

/** A recording fake of `WebGLRenderingContext` or `WebGL2RenderingContext`. */
export interface IFakeWebGLContext {
  readonly fakeType: 'webgl' | 'webgl2';
  readonly canvas: HTMLCanvasElement;
  /** The attributes passed to the `getContext` call that created it. */
  readonly attributes: unknown;
  viewport: Mock<(x: number, y: number, w: number, h: number) => void>;
  clear: Mock<(mask: number) => void>;
  drawArrays: Mock<(mode: number, first: number, count: number) => void>;
  /** Returns `true` between `loseContext()` and `restoreContext()`. */
  isContextLost: Mock<() => boolean>;
  /**
   * Returns the context's one {@link IFakeLoseContextExtension} for
   * `'WEBGL_lose_context'` and `null` for any other name.
   */
  getExtension: Mock<(name: string) => IFakeLoseContextExtension | null>;
  /** The same object `getExtension('WEBGL_lose_context')` returns. */
  readonly loseContextExtension: IFakeLoseContextExtension;
}

/** Any fake context. */
export type TFakeContext = IFake2DContext | IFakeWebGLContext;

/** What {@link installFakeContexts} returns. */
export interface IFakeContexts {
  /** The spy on `HTMLCanvasElement.prototype.getContext`. */
  getContextSpy: MockInstance<(type: string, attributes?: unknown) => unknown>;
  /**
   * The fake created for a canvas.
   *
   * @param canvas - The canvas
   * @param type - The context type; without it, the first fake created for
   * the canvas
   * @returns the fake, or `undefined` when none was created
   */
  contextFor(
    canvas: HTMLCanvasElement,
    type?: TFakeContextType
  ): TFakeContext | undefined;
  /**
   * Makes the next `getContext(type)` call, on any canvas, return `null`.
   * Calls of other types are not affected.
   *
   * @param type - The context type that fails once
   */
  failNext(type: TFakeContextType): void;
}

/**
 * Spies on `HTMLCanvasElement.prototype.getContext` so that it returns one
 * recording fake per (canvas, type): asking again for the same type returns
 * the same fake. Unknown types return `null`. Call it in the test or a
 * `beforeEach`; `restoreMocks` restores the prototype after each test.
 *
 * The fakes are typed loosely: cast them to the interface you assert on, or
 * use the result of {@link IFakeContexts.contextFor}.
 *
 * @returns the spy, a lookup for the created fakes and `failNext`
 */
export function installFakeContexts(): IFakeContexts {
  const fakes = new WeakMap<HTMLCanvasElement, Map<string, TFakeContext>>();
  const failing = new Set<TFakeContextType>();

  const getContextSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(function (
      this: HTMLCanvasElement,
      type: string,
      attributes?: unknown
    ) {
      if (!isFakeContextType(type)) {
        return null;
      }
      if (failing.delete(type)) {
        return null;
      }
      let perCanvas = fakes.get(this);
      if (!perCanvas) {
        perCanvas = new Map();
        fakes.set(this, perCanvas);
      }
      let fake = perCanvas.get(type);
      if (!fake) {
        fake =
          type === '2d'
            ? create2DContext(this, attributes)
            : createWebGLContext(this, type, attributes);
        perCanvas.set(type, fake);
      }
      return fake as unknown as RenderingContext;
    } as HTMLCanvasElement['getContext']) as unknown as IFakeContexts['getContextSpy'];

  return {
    getContextSpy,
    contextFor(canvas, type) {
      const perCanvas = fakes.get(canvas);
      if (!perCanvas) {
        return undefined;
      }
      return type ? perCanvas.get(type) : perCanvas.values().next().value;
    },
    failNext(type) {
      failing.add(type);
    },
  };
}

function isFakeContextType(type: string): type is TFakeContextType {
  return type === '2d' || type === 'webgl' || type === 'webgl2';
}

function create2DContext(
  canvas: HTMLCanvasElement,
  attributes: unknown
): IFake2DContext {
  return {
    fakeType: '2d',
    canvas,
    attributes,
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    setTransform: vi.fn(),
  };
}

function createWebGLContext(
  canvas: HTMLCanvasElement,
  type: 'webgl' | 'webgl2',
  attributes: unknown
): IFakeWebGLContext {
  let lost = false;
  const loseContextExtension: IFakeLoseContextExtension = {
    loseContext: vi.fn(() => {
      lost = true;
    }),
    restoreContext: vi.fn(() => {
      lost = false;
    }),
  };
  return {
    fakeType: type,
    canvas,
    attributes,
    viewport: vi.fn(),
    clear: vi.fn(),
    drawArrays: vi.fn(),
    isContextLost: vi.fn(() => lost),
    getExtension: vi.fn((name: string) =>
      name === 'WEBGL_lose_context' ? loseContextExtension : null
    ),
    loseContextExtension,
  };
}

/**
 * Dispatches a cancelable `'webglcontextlost'` event on the canvas
 * (`'contextlost'` for `'2d'`), the way the browser reports a lost context.
 *
 * @param canvas - The canvas
 * @param type - The context type the canvas uses
 * @returns the dispatched event, to assert `defaultPrevented`
 */
export function fireContextLost(
  canvas: HTMLCanvasElement,
  type: TFakeContextType
): Event {
  return dispatchCancelable(
    canvas,
    type === '2d' ? 'contextlost' : 'webglcontextlost'
  );
}

/**
 * Dispatches a cancelable `'webglcontextrestored'` event on the canvas
 * (`'contextrestored'` for `'2d'`).
 *
 * @param canvas - The canvas
 * @param type - The context type the canvas uses
 * @returns the dispatched event
 */
export function fireContextRestored(
  canvas: HTMLCanvasElement,
  type: TFakeContextType
): Event {
  return dispatchCancelable(
    canvas,
    type === '2d' ? 'contextrestored' : 'webglcontextrestored'
  );
}

function dispatchCancelable(target: HTMLCanvasElement, type: string): Event {
  const EventClass = target.ownerDocument.defaultView?.Event ?? Event;
  const event = new EventClass(type, {cancelable: true});
  target.dispatchEvent(event);
  return event;
}

/**
 * Defines `clientWidth` and `clientHeight` on one element (own, configurable
 * getters), because jsdom does no layout and reports 0. Call it again to
 * resize; `vi.spyOn(element, 'clientWidth', 'get')` counts layout reads.
 *
 * @param element - The element
 * @param width - The client width in CSS pixels
 * @param height - The client height in CSS pixels
 */
export function setElementSize(
  element: Element,
  width: number,
  height: number
): void {
  Object.defineProperty(element, 'clientWidth', {
    configurable: true,
    get: () => width,
  });
  Object.defineProperty(element, 'clientHeight', {
    configurable: true,
    get: () => height,
  });
}

/** The optional {@link IRenderer} hooks a recording renderer can leave out. */
export type TOptionalRendererHook =
  | 'resize'
  | 'setParameter'
  | 'project'
  | 'contextLost'
  | 'contextRestored';

/** The recorded renderer methods. */
export type TRendererMethod =
  | 'setup'
  | 'render'
  | 'dispose'
  | TOptionalRendererHook;

/** Options for {@link createRecordingRendererClass}. */
export interface IRecordingRendererOptions {
  /** Set as the instances' `contextType`; absent when left out. */
  contextType?: TCanvasContextType;
  /** Set as the instances' `contextAttributes`; absent when left out. */
  contextAttributes?: WebGLContextAttributes | CanvasRenderingContext2DSettings;
  /** Set as the instances' `continuous`; absent when left out. */
  continuous?: boolean;
  /** Set as the instances' `parameterNames`; absent when left out. */
  parameterNames?: readonly string[];
  /**
   * `true`: every `setup` call returns a new pending promise, exposed as the
   * instance's `setupDeferred` until the next `setup` call.
   */
  deferredSetup?: boolean;
  /** Optional hooks deleted from the prototype. */
  omit?: readonly TOptionalRendererHook[];
  /**
   * Answers `project`. Wins over `anchors`. Default: writes
   * `{x: 0, y: 0, visible: true}` and returns `true`.
   */
  projector?: (anchor: TProjectionAnchor, out: IProjectedPoint) => boolean;
  /**
   * Named anchors: `project` writes their `[x, y]` (visible) and returns
   * `true`, and returns `false` for any other name. Points use the default.
   */
  anchors?: Record<string, readonly [number, number]>;
}

/** A pending promise and the functions that settle it. */
export interface IDeferred {
  promise: Promise<void>;
  resolve(): void;
  reject(reason: unknown): void;
}

/** One entry of a recording renderer class's shared call log. */
export interface IRendererCall {
  method: TRendererMethod;
  renderer: IRecordingRenderer;
  args: unknown[];
}

/** The spies behind a recording renderer's methods. */
export interface IRecordingRendererSpies {
  setup: Mock<(context: IRendererContext) => void | Promise<void>>;
  render: Mock<(frame: IFrameInfo) => void>;
  dispose: Mock<() => void>;
  resize: Mock<(size: Readonly<ICanvasSize>) => void>;
  setParameter: Mock<(name: string, value: TParameterValue) => void>;
  project: Mock<(anchor: TProjectionAnchor, out: IProjectedPoint) => boolean>;
  contextLost: Mock<() => void>;
  contextRestored: Mock<(context: IRendererContext) => void | Promise<void>>;
}

/** An instance of a class made by {@link createRecordingRendererClass}. */
export interface IRecordingRenderer extends IRenderer<any> {
  /** The eventbus the renderer was constructed with. */
  readonly eventbus: IEventbus;
  /**
   * One spy per method. The prototype method calls the spy, so change
   * behaviour with `spies.render.mockImplementation(...)`; a hook left out
   * with `omit` is never called, its spy stays unused.
   */
  readonly spies: IRecordingRendererSpies;
  /** The last `setup` call's promise when `deferredSetup` is set. */
  setupDeferred: IDeferred | undefined;
}

/** A class made by {@link createRecordingRendererClass}. */
export interface IRecordingRendererClass {
  new (eventbus: IEventbus): IRecordingRenderer;
  readonly prototype: IRecordingRenderer;
  /** Every instance, in construction order. */
  readonly instances: IRecordingRenderer[];
  /** Every method call of every instance, in call order. */
  readonly calls: IRendererCall[];
}

/**
 * Creates a renderer class that records every call. `setup`, `render`,
 * `dispose` and the optional hooks are prototype methods (registration checks
 * the prototype, so `vi.fn` instance fields would be rejected) that append to
 * the class's shared `calls` log and delegate to the instance's `spies`.
 * Each call creates a new class, with its own `instances` and `calls`.
 *
 * @param options - Renderer properties, deferred setup, omitted hooks and the
 * projector
 * @returns the class, to register under `renderers`
 */
export function createRecordingRendererClass(
  options: IRecordingRendererOptions = {}
): IRecordingRendererClass {
  const instances: IRecordingRenderer[] = [];
  const calls: IRendererCall[] = [];
  const projector = options.projector ?? createProjector(options.anchors);

  function record<K extends TRendererMethod>(
    renderer: RecordingRenderer,
    method: K,
    args: Parameters<IRecordingRendererSpies[K]>
  ): ReturnType<IRecordingRendererSpies[K]> {
    calls.push({method, renderer, args});
    const spy = renderer.spies[method] as unknown as (
      ...args: unknown[]
    ) => ReturnType<IRecordingRendererSpies[K]>;
    return spy(...args);
  }

  class RecordingRenderer implements IRecordingRenderer {
    static readonly instances = instances;
    static readonly calls = calls;

    readonly spies: IRecordingRendererSpies;
    setupDeferred: IDeferred | undefined;

    constructor(readonly eventbus: IEventbus) {
      if (options.contextType !== undefined) {
        Object.assign(this, {contextType: options.contextType});
      }
      if (options.contextAttributes !== undefined) {
        Object.assign(this, {contextAttributes: options.contextAttributes});
      }
      if (options.continuous !== undefined) {
        Object.assign(this, {continuous: options.continuous});
      }
      if (options.parameterNames !== undefined) {
        Object.assign(this, {parameterNames: options.parameterNames});
      }
      this.spies = {
        setup: vi.fn(() => {
          if (!options.deferredSetup) {
            return undefined;
          }
          this.setupDeferred = createDeferred();
          return this.setupDeferred.promise;
        }),
        render: vi.fn(),
        dispose: vi.fn(),
        resize: vi.fn(),
        setParameter: vi.fn(),
        project: vi.fn(projector),
        contextLost: vi.fn(),
        contextRestored: vi.fn(),
      };
      instances.push(this);
    }

    setup(context: IRendererContext): void | Promise<void> {
      return record(this, 'setup', [context]);
    }

    render(frame: IFrameInfo): void {
      record(this, 'render', [frame]);
    }

    dispose(): void {
      record(this, 'dispose', []);
    }

    resize(size: Readonly<ICanvasSize>): void {
      record(this, 'resize', [size]);
    }

    setParameter(name: string, value: TParameterValue): void {
      record(this, 'setParameter', [name, value]);
    }

    project(anchor: TProjectionAnchor, out: IProjectedPoint): boolean {
      return record(this, 'project', [anchor, out]);
    }

    contextLost(): void {
      record(this, 'contextLost', []);
    }

    contextRestored(context: IRendererContext): void | Promise<void> {
      return record(this, 'contextRestored', [context]);
    }
  }

  for (const hook of options.omit ?? []) {
    delete (RecordingRenderer.prototype as Partial<IRecordingRenderer>)[hook];
  }

  return RecordingRenderer as unknown as IRecordingRendererClass;
}

function createProjector(
  anchors: IRecordingRendererOptions['anchors']
): (anchor: TProjectionAnchor, out: IProjectedPoint) => boolean {
  return (anchor, out) => {
    if (typeof anchor === 'string' && anchors) {
      const point = Object.hasOwn(anchors, anchor) ? anchors[anchor] : null;
      if (!point) {
        return false;
      }
      out.x = point[0];
      out.y = point[1];
      out.visible = true;
      return true;
    }
    out.x = 0;
    out.y = 0;
    out.visible = true;
    return true;
  };
}

function createDeferred(): IDeferred {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}
