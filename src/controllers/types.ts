import type {IEventbus} from '@eventbus/types.ts';
import type {TOperationData} from '@operation/types.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {IFrameInfo, IParameterTarget, TParameterValue} from '@/types.ts';

export interface IController<T extends TOperationData> {
  name: string;
  init(operationData: T): void;
  /**
   * Starts the controller.
   *
   * @param eventbus - The engine's eventbus
   * @param services - The engine's services, for looking up actions, classes
   * and the engine root
   */
  attach(eventbus: IEventbus, services: IEngineServices): Promise<any> | void;
  detach(eventbus: IEventbus): void;
}

/*
 * Renderer contract.
 *
 * A host renderer (raw WebGL or WebGL2, canvas 2D, or a library such as
 * three.js that creates its own context) is registered under `renderers` with
 * the resource importer and attached by name through `CanvasController`.
 * These are types only; Eligius takes no WebGL library dependency.
 */

/**
 * The context a renderer asks `CanvasController` for. `'none'` means the
 * renderer creates its own context on the canvas (three.js, PixiJS).
 */
export type TCanvasContextType = '2d' | 'webgl' | 'webgl2' | 'none';

/** A canvas context `CanvasController` can create for a renderer. */
export type TCanvasContext =
  | CanvasRenderingContext2D
  | WebGLRenderingContext
  | WebGL2RenderingContext;

/**
 * The size of a renderer's canvas. There is one object per attachment, updated
 * in place before {@link IRenderer.resize} is called.
 */
export interface ICanvasSize {
  /** `canvas.width` in device pixels: `max(1, round(cssWidth * pixelRatio))`. */
  readonly width: number;
  /** `canvas.height` in device pixels: `max(1, round(cssHeight * pixelRatio))`. */
  readonly height: number;
  /** `canvas.clientWidth`: the host element's padding box, in CSS pixels. */
  readonly cssWidth: number;
  /** `canvas.clientHeight`: the host element's padding box, in CSS pixels. */
  readonly cssHeight: number;
  /** `min(devicePixelRatio || 1, maxPixelRatio)`. */
  readonly pixelRatio: number;
}

/**
 * What `CanvasController` passes to {@link IRenderer.setup} and
 * {@link IRenderer.contextRestored}.
 *
 * @typeParam TContext - The context type the renderer asked for, `null` for
 * `contextType: 'none'`
 */
export interface IRendererContext<
  TContext extends TCanvasContext | null = TCanvasContext | null,
> {
  /** The canvas `CanvasController` created inside the host element. */
  readonly canvas: HTMLCanvasElement;
  /** The created context; `null` for `contextType: 'none'`. */
  readonly context: TContext;
  /** The context type the renderer asked for. */
  readonly contextType: TCanvasContextType;
  /** The canvas size. Live: updated in place on every resize. */
  readonly size: Readonly<ICanvasSize>;
  /**
   * The configured `rendererOptions`, with `template:` and `json:`
   * placeholders resolved. NOT sanitised: a renderer that inserts any of it
   * into the DOM must sanitise it itself.
   */
  readonly options: Readonly<Record<string, unknown>>;
  /** The engine's services. */
  readonly services: IEngineServices;
  /** The engine's eventbus. */
  readonly eventbus: IEventbus;
  /** Aborted when the controller detaches. */
  readonly signal: AbortSignal;
}

/**
 * Where a pinned label sits: a world point the renderer understands (for
 * example `[x, y, z]`), or the name of an anchor the renderer resolves itself
 * (for example `'ISS'`, a moving object).
 */
export type TProjectionAnchor = readonly number[] | string;

/**
 * The out-parameter of a projection. The caller reuses it: never keep it.
 */
export interface IProjectedPoint {
  /** CSS pixels from the canvas' top-left corner. */
  x: number;
  /** CSS pixels from the canvas' top-left corner. */
  y: number;
  /**
   * `false` when the point is behind the camera, occluded or clipped. The
   * renderer decides.
   */
  visible: boolean;
}

/**
 * A host renderer, registered under `renderers` with the resource importer and
 * constructed by `CanvasController` with `new Renderer(eventbus)`.
 *
 * `setup`, `render` and `dispose` must be prototype methods (class methods, not
 * arrow-function fields), because registration checks the prototype.
 * Inherited methods count.
 *
 * @typeParam TContext - The context type the renderer asks for, `null` for
 * `contextType: 'none'`
 *
 * @example
 * ```ts
 * class GlobeRenderer implements IRenderer<WebGL2RenderingContext> {
 *   readonly parameterNames = ['cameraDistance'];
 *   private gl!: WebGL2RenderingContext;
 *
 *   setup({context}: IRendererContext<WebGL2RenderingContext>) {
 *     this.gl = context;
 *   }
 *   render(frame: IFrameInfo) {
 *     this.gl.clear(this.gl.COLOR_BUFFER_BIT);
 *   }
 *   dispose() {}
 * }
 *
 * const importer = new EligiusResourceImporter({
 *   renderers: {Globe: GlobeRenderer},
 * });
 * ```
 */
export interface IRenderer<
  TContext extends TCanvasContext | null = TCanvasContext | null,
> {
  /**
   * The context to create. Defaults to `'webgl2'`. Read once after
   * construction. `'none'`: the renderer (three.js, PixiJS) creates its own
   * context on `context.canvas`.
   */
  readonly contextType?: TCanvasContextType;
  /** Passed to `getContext`. */
  readonly contextAttributes?:
    | WebGLContextAttributes
    | CanvasRenderingContext2DSettings;
  /**
   * `true`: render every delivered frame. Default: render only frames in
   * which something changed (the position, a transport jump, a parameter
   * write or a resize).
   */
  readonly continuous?: boolean;
  /**
   * When given together with {@link setParameter}, the parameter registry
   * accepts only these names, with a "did you mean" hint for others.
   */
  readonly parameterNames?: readonly string[];
  /**
   * Prepares the renderer: compile shaders, load textures. Awaited by the
   * controller's attach, so an init action and `engine.init()` wait for it.
   * There is no timeout: a load that never settles holds `engine.init()`.
   *
   * @param context - The canvas, its context, size and options
   */
  setup(context: IRendererContext<TContext>): void | Promise<void>;
  /**
   * Draws one frame. Synchronous. The frame object is reused: never keep it.
   *
   * @param frame - The current frame
   */
  render(frame: IFrameInfo): void;
  /** Releases everything. Called exactly once for every `setup` call, after that setup settled. */
  dispose(): void;
  /**
   * Called after the canvas size changed, in the frame that renders the new
   * size, right before {@link render}; after a setup or a context restore
   * during which the size changed, once before the next frame.
   *
   * @param size - The new size, the same object as {@link IRendererContext.size}
   */
  resize?(size: Readonly<ICanvasSize>): void;
  /**
   * Writes one parameter, called by the parameter registry. Not called while
   * `CanvasController` restores a lost context; once the restore succeeded,
   * it receives the latest value of every written parameter again.
   *
   * @param name - The parameter name
   * @param value - The new value
   */
  setParameter?(name: string, value: TParameterValue): void;
  /**
   * Writes where `anchor` appears in the picture the last `render()` drew.
   *
   * Must not throw for an unknown name, and must not allocate.
   *
   * Motion: `CanvasController` increments its target's `projectionVersion`
   * after every render, resize, visibility change, context loss and restore,
   * and pinned labels re-project whenever it changes. A named anchor that moves
   * is therefore followed in the same frame as the render that draws it, with
   * no extra work in the renderer. An anchor that moves without a render is not
   * visible anyway.
   *
   * @param anchor - A world point or the name of an anchor
   * @param out - Receives the projected point; ignored when this returns `false`
   * @returns `false` when the renderer cannot resolve the anchor (an unknown
   * name, or a point it cannot use)
   */
  project?(anchor: TProjectionAnchor, out: IProjectedPoint): boolean;
  /** Called when the context is lost. */
  contextLost?(): void;
  /**
   * Called when the context is restored. Without it, the controller calls
   * `dispose()` and then `setup()` again for `'2d'`, `'webgl'` and
   * `'webgl2'`, and nothing for `'none'`.
   *
   * @param context - The canvas and its restored context
   */
  contextRestored?(context: IRendererContext<TContext>): void | Promise<void>;
}

/**
 * What `CanvasController` registers with the parameter registry under its
 * `target` name, for pinned labels to project through.
 */
export interface IProjectionTarget extends IParameterTarget {
  /** The `CanvasController`'s host element; pinned labels must be inside it. */
  readonly element: Element;
  /** Incremented after every render, resize, visibility change, context loss and restore. */
  readonly projectionVersion: number;
  /**
   * Projects an anchor, see {@link IRenderer.project}.
   *
   * @param anchor - A world point or the name of an anchor
   * @param out - Receives the projected point
   * @returns `false` when the renderer has no `project` method or does not
   * know the anchor
   */
  project(anchor: TProjectionAnchor, out: IProjectedPoint): boolean;
}

/*
 * Structural lottie-web types.
 *
 * lottie-web is an optional peer dependency, so the public declarations must
 * not import from it: a consumer without lottie-web would fail with TS2307,
 * and with `skipLibCheck` every lottie typed member would silently become
 * `any`. These types mirror the parts of lottie-web's own types that the public
 * API exposes (`LottieController.animationItem` and the `renderer` setting).
 * They are structurally identical to lottie-web's types, so values move freely
 * between the two. Only `lottie-controller.ts` imports lottie-web, for its
 * implementation.
 */

/** A start and end frame. Mirrors lottie-web's `AnimationSegment`. */
export type TLottieAnimationSegment = [number, number];

/** Playback direction: forward or backward. Mirrors lottie-web's `AnimationDirection`. */
export type TLottieAnimationDirection = 1 | -1;

/** The events a lottie animation emits. Mirrors lottie-web's `AnimationEventName`. */
export type TLottieAnimationEventName =
  | 'drawnFrame'
  | 'enterFrame'
  | 'loopComplete'
  | 'complete'
  | 'segmentStart'
  | 'destroy'
  | 'config_ready'
  | 'data_ready'
  | 'DOMLoaded'
  | 'error'
  | 'data_failed'
  | 'loaded_images';

/** Mirrors lottie-web's `AnimationEventCallback`. */
export type TLottieAnimationEventCallback<T = any> = (args: T) => void;

/** Payload of the `complete` event. Mirrors lottie-web's `BMCompleteEvent`. */
export interface ILottieCompleteEvent {
  direction: number;
  type: 'complete';
}

/** Payload of the `loopComplete` event. Mirrors lottie-web's `BMCompleteLoopEvent`. */
export interface ILottieCompleteLoopEvent {
  currentLoop: number;
  direction: number;
  totalLoops: number;
  type: 'loopComplete';
}

/** Payload of the `destroy` event. Mirrors lottie-web's `BMDestroyEvent`. */
export interface ILottieDestroyEvent {
  type: 'destroy';
}

/** Payload of the `enterFrame` and `drawnFrame` events. Mirrors lottie-web's `BMEnterFrameEvent`. */
export interface ILottieEnterFrameEvent {
  /** The current time in frames. */
  currentTime: number;
  direction: number;
  /** The total number of frames. */
  totalTime: number;
  type: 'enterFrame';
}

/** Payload of the `segmentStart` event. Mirrors lottie-web's `BMSegmentStartEvent`. */
export interface ILottieSegmentStartEvent {
  firstFrame: number;
  totalFrames: number;
  type: 'segmentStart';
}

/** The payload of each lottie animation event. Mirrors lottie-web's `AnimationEvents`. */
export interface ILottieAnimationEvents {
  DOMLoaded: undefined;
  complete: ILottieCompleteEvent;
  config_ready: undefined;
  data_failed: undefined;
  data_ready: undefined;
  destroy: ILottieDestroyEvent;
  drawnFrame: ILottieEnterFrameEvent;
  enterFrame: ILottieEnterFrameEvent;
  error: undefined;
  loaded_images: undefined;
  loopComplete: ILottieCompleteLoopEvent;
  segmentStart: ILottieSegmentStartEvent;
}

/**
 * A loaded lottie animation, as created by `LottieController`. Mirrors
 * lottie-web's `AnimationItem`.
 */
export interface ILottieAnimationItem {
  name: string;
  isLoaded: boolean;
  currentFrame: number;
  currentRawFrame: number;
  firstFrame: number;
  totalFrames: number;
  frameRate: number;
  frameMult: number;
  playSpeed: number;
  playDirection: number;
  playCount: number;
  isPaused: boolean;
  autoplay: boolean;
  loop: boolean | number;
  renderer: any;
  animationID: string;
  assetsPath: string;
  timeCompleted: number;
  segmentPos: number;
  isSubframeEnabled: boolean;
  segments: TLottieAnimationSegment | TLottieAnimationSegment[];
  play(name?: string): void;
  stop(name?: string): void;
  togglePause(name?: string): void;
  destroy(name?: string): void;
  pause(name?: string): void;
  goToAndStop(value: number | string, isFrame?: boolean, name?: string): void;
  goToAndPlay(value: number | string, isFrame?: boolean, name?: string): void;
  includeLayers(data: any): void;
  setSegment(init: number, end: number): void;
  resetSegments(forceFlag: boolean): void;
  hide(): void;
  show(): void;
  resize(width?: number, height?: number): void;
  setSpeed(speed: number): void;
  setDirection(direction: TLottieAnimationDirection): void;
  setLoop(isLooping: boolean): void;
  playSegments(
    segments: TLottieAnimationSegment | TLottieAnimationSegment[],
    forceFlag?: boolean
  ): void;
  setSubframe(useSubFrames: boolean): void;
  getDuration(inFrames?: boolean): number;
  triggerEvent<T extends TLottieAnimationEventName>(
    name: T,
    args: ILottieAnimationEvents[T]
  ): void;
  addEventListener<T extends TLottieAnimationEventName>(
    name: T,
    callback: TLottieAnimationEventCallback<ILottieAnimationEvents[T]>
  ): () => void;
  removeEventListener<T extends TLottieAnimationEventName>(
    name: T,
    callback?: TLottieAnimationEventCallback<ILottieAnimationEvents[T]>
  ): void;
}

/** Mirrors lottie-web's `FilterSizeConfig`. */
export interface ILottieFilterSizeConfig {
  width: string;
  height: string;
  x: string;
  y: string;
}

/** Settings shared by all renderers. Mirrors lottie-web's `BaseRendererConfig`. */
export interface ILottieBaseRendererConfig {
  imagePreserveAspectRatio?: string;
  className?: string;
}

/** SVG renderer settings. Mirrors lottie-web's `SVGRendererConfig`. */
export interface ILottieSVGRendererConfig extends ILottieBaseRendererConfig {
  title?: string;
  description?: string;
  preserveAspectRatio?: string;
  progressiveLoad?: boolean;
  hideOnTransparent?: boolean;
  viewBoxOnly?: boolean;
  viewBoxSize?: string;
  focusable?: boolean;
  filterSize?: ILottieFilterSizeConfig;
}

/** Canvas renderer settings. Mirrors lottie-web's `CanvasRendererConfig`. */
export interface ILottieCanvasRendererConfig extends ILottieBaseRendererConfig {
  clearCanvas?: boolean;
  context?: CanvasRenderingContext2D;
  progressiveLoad?: boolean;
  preserveAspectRatio?: string;
  dpr?: number;
}

/** HTML renderer settings. Mirrors lottie-web's `HTMLRendererConfig`. */
export interface ILottieHTMLRendererConfig extends ILottieBaseRendererConfig {
  hideOnTransparent?: boolean;
}

/** The renderer settings a `LottieController` accepts. */
export type TLottieRendererConfig =
  | ILottieSVGRendererConfig
  | ILottieCanvasRendererConfig
  | ILottieHTMLRendererConfig;
