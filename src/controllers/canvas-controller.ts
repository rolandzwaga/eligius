import {BaseController} from '@controllers/base-controller.ts';
import {DetachedDuringAttachError} from '@controllers/helper/detached-during-attach-error.ts';
import type {
  ICanvasSize,
  IProjectedPoint,
  IProjectionTarget,
  IRenderer,
  IRendererContext,
  TCanvasContext,
  TCanvasContextType,
  TProjectionAnchor,
} from '@controllers/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {checkShape, describeKind} from '@importer/registration-shape.ts';
import {lookupNamedEntry} from '@operation/helper/lookup-named-entry.ts';
import {isPlainObject} from '@util/guards/is-plain-object.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {IFrameInfo, TParameterValue, TRendererClass} from '@/types.ts';

export interface ICanvasControllerOperationData {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * Name of a renderer class registered under `renderers` with
   * `EligiusResourceImporter` or `createImporter`.
   * @required
   */
  renderer: string;
  /**
   * When given, the controller registers a parameter target under this name,
   * so `setParameter`, `animateParameter` and `PinnedLabelController` can
   * address the renderer. Unique per engine.
   */
  target?: string;
  /**
   * Passed to the renderer's `setup` as `options`. Defaults to `{}`.
   */
  rendererOptions?: Record<string, unknown>;
  /**
   * The highest device pixel ratio the canvas backing store uses. A positive
   * finite number, default 2.
   *
   * @unit=none
   * @above=0
   * @otherwise=throws
   */
  maxPixelRatio?: number;
  /**
   * When true, the renderer also renders while the canvas is off screen.
   * Default false.
   */
  renderWhenHidden?: boolean;
}

const DEFAULT_MAX_PIXEL_RATIO = 2;
/** Decision 22: a renderer that declares no context gets WebGL2. */
const DEFAULT_CONTEXT_TYPE: TCanvasContextType = 'webgl2';
const CONTEXT_TYPES: readonly TCanvasContextType[] = [
  '2d',
  'webgl',
  'webgl2',
  'none',
];

/**
 * `'setting-up'` until the renderer's setup settled. Only a `'ready'` or
 * `'failed'` renderer is disposed by detach; a detach during setup leaves
 * the dispose to the attach that is still awaiting it.
 */
type TRendererState = 'setting-up' | 'ready' | 'failed';

type TMutableCanvasSize = {-readonly [K in keyof ICanvasSize]: ICanvasSize[K]};

/**
 * Describes a rejected value without ever printing configured data, except
 * numbers, which say what is wrong with them.
 */
function describeValue(value: unknown): string {
  return typeof value === 'number' ? String(value) : describeKind(value);
}

/**
 * This controller draws a canvas inside the selected element with a host
 * renderer: raw WebGL or WebGL2, canvas 2D, or a library such as three.js
 * that creates its own context. The renderer is a class registered under
 * `renderers` with the resource importer and named by the `renderer`
 * property; the renderer declares the context it needs (`contextType`,
 * default `'webgl2'`), so the configuration only names it.
 *
 * `rendererOptions` is passed to the renderer's `setup`, `maxPixelRatio`
 * caps the device pixel ratio of the canvas backing store (default 2), and
 * `renderWhenHidden` keeps rendering while the canvas is off screen (default
 * false). With a `target` name the renderer can be driven by the
 * `setParameter` and `animateParameter` operations, and pinned labels can
 * use its projection.
 *
 * **Rendering.** The renderer is driven from the engine's frame clock, in
 * the default `'render'` phase, so animated parameters (written in the
 * `'update'` phase) are applied before it draws. By default a frame is
 * drawn only when something changed: the position moved, a transport frame
 * arrived (`start`, `pause`, `seek`, `switch`, `stop`, `loop`,
 * `complete`, `gap`, `subscribe` or `invalidate`), a parameter was
 * written through the target, the setup finished or the canvas was
 * resized. A paused engine therefore redraws after `setParameter`, and a
 * still one costs nothing. A renderer that animates on its own (particles,
 * a shader with a time uniform) declares `continuous: true` and is drawn
 * on every delivered frame. Nothing is drawn while the canvas has no CSS
 * size.
 *
 * **Size and pixel ratio.** The backing store is the canvas' CSS size times
 * the device pixel ratio, capped at `maxPixelRatio`, and at least 1 by 1.
 * The canvas is measured at attach, by a `ResizeObserver` on the canvas (or
 * on `timeline-resize` where the browser has none), and when the device
 * pixel ratio changes (a `(resolution: Ndppx)` media query). Layout is read
 * only then, never while drawing a frame. When the size changed, a frame is
 * requested, so a paused engine redraws too. That frame sets the backing
 * store, updates the size object `setup` received in place and calls the
 * renderer's `resize` with it, right before `render`, so the canvas is never
 * shown cleared. A resize while `setup` or a context restore runs, or while
 * the context is lost, updates the backing store and the size object at
 * once; `resize` is then called once when the renderer is ready again,
 * before its next frame. A `resize` that throws is reported like a render
 * error, once until a `resize` succeeds.
 *
 * **Off screen.** Unless `renderWhenHidden` is true, an
 * `IntersectionObserver` watches the canvas (where the browser has one), and
 * nothing is drawn while it is off screen. When it scrolls back into view a
 * frame is requested and drawn, also while the engine is paused.
 *
 * **Context loss.** The controller listens on the canvas for
 * `webglcontextlost` and `webglcontextrestored` (context types `'webgl'`,
 * `'webgl2'` and `'none'`, where a library's own WebGL context fires them)
 * or `contextlost` and `contextrestored` (`'2d'`). On a WebGL loss it calls
 * `preventDefault()`, without which the browser never restores a WebGL
 * context; a 2D loss is left alone, because canceling it stops the browser
 * from restoring the 2D context. On any loss it calls the renderer's
 * `contextLost`, stops drawing and requests a frame, so pinned labels are
 * hidden also while the engine is paused. On a restore it awaits the
 * renderer's `contextRestored` with the same context object `setup`
 * received. A `'2d'`, `'webgl'` or `'webgl2'` renderer without
 * `contextRestored` is disposed and set up again instead, because every
 * resource it created is gone; a `'none'` renderer is never disposed there,
 * because its library restores its own resources. Parameter writes through
 * the target while that runs are not forwarded. Once it settled, the
 * renderer's `resize` is called when the size changed meanwhile, the latest
 * value of every parameter written through the target is passed to its
 * `setParameter` again, and drawing resumes. An error in `contextLost` or in
 * the restore is reported like a render error; after a failed restore nothing
 * is drawn until the next successful restore.
 *
 * **Render errors.** A `render` that throws is caught. The error is
 * reported, wrapped in "CanvasController: renderer '<name>' threw in
 * render" with the original as `cause`, through the eventbus's
 * `reportError` (source `'CanvasController'`), or `console.error` when
 * the eventbus has none. Rendering is then suspended: plain `'frame'`
 * frames are skipped until a frame with another cause (a seek, a pause, an
 * invalidate while paused), a resize, a parameter write through the target,
 * the canvas coming back on screen or a context restore, which tries
 * `render` again, also while the engine plays. Further throws are not
 * reported until a `render` succeeds, so a renderer that keeps failing
 * under an animated parameter reports once. The frame handler never throws,
 * so the frame clock never drops it.
 *
 * **Target and anchors.** With `target`, an {@link IProjectionTarget} is
 * registered with the engine's parameter registry once the setup finished,
 * and unregistered on detach. Its parameters are the renderer's
 * `parameterNames` (any name when it declares none); a renderer without
 * `setParameter` has no parameters, so every write fails. Its `project`
 * passes an anchor through unchanged to the renderer's `project`: a world
 * point the renderer understands, such as `[x, y, z]`, or the name of an
 * anchor it resolves itself, such as `'ISS'`. It returns `false` when
 * the renderer has no `project` or does not know the anchor. A point
 * outside the canvas' CSS box is reported not visible, and so is every
 * point while the renderer is not ready. `projectionVersion` is
 * incremented after every render, so pinned labels follow moving anchors.
 *
 * Attach it in an init action, so the renderer is set up before the
 * timeline starts: the attach resolves only after the renderer's `setup`
 * settled, so the init action, and `engine.init()`, wait for shader
 * compilation and texture loads. There is no timeout; a load that never
 * settles holds `engine.init()`.
 *
 * The canvas (class `eligius-canvas`) is prepended to the selected element
 * and fills its padding box, so positioned siblings such as labels paint
 * above it. A selected element whose computed position is `static` becomes
 * `position: relative` while the controller is attached. Detaching disposes
 * the renderer, loses a WebGL context the controller created, removes the
 * canvas and restores the element's inline position.
 *
 * @example
 * ```typescript
 * class GlobeRenderer implements IRenderer<WebGL2RenderingContext> {
 *   readonly contextType = 'webgl2';
 *
 *   setup(context: IRendererContext<WebGL2RenderingContext>): void {
 *     // compile shaders, upload buffers
 *   }
 *
 *   render(frame: IFrameInfo): void {
 *     // draw for frame.position
 *   }
 *
 *   dispose(): void {
 *     // release GL resources
 *   }
 * }
 *
 * const importer = new EligiusResourceImporter({
 *   renderers: {Globe: GlobeRenderer},
 * });
 * ```
 *
 * ```json
 * {
 *   "initActions": [{
 *     "name": "SetupGlobe",
 *     "startOperations": [
 *       {"systemName": "selectElement", "operationData": {"selector": "#globe"}},
 *       {"systemName": "getControllerInstance", "operationData": {"systemName": "CanvasController"}},
 *       {"systemName": "addControllerToElement", "operationData": {"renderer": "Globe", "target": "globe"}}
 *     ]
 *   }]
 * }
 * ```
 */
export class CanvasController extends BaseController<ICanvasControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys = [
    'renderer',
    'target',
    'rendererOptions',
    'maxPixelRatio',
    'renderWhenHidden',
  ] as const satisfies readonly (keyof ICanvasControllerOperationData)[];

  name = 'CanvasController';

  /** Incremented by every attach and detach, so a settling setup knows whether its attachment still exists. */
  private _generation = 0;
  private _abortController: AbortController | null = null;
  private _renderer: IRenderer | null = null;
  private _rendererState: TRendererState | null = null;
  private _canvas: HTMLCanvasElement | null = null;
  private _context: TCanvasContext | null = null;
  private _contextType: TCanvasContextType | null = null;
  /** The host whose inline position was changed, `null` when it was not. */
  private _host: HTMLElement | null = null;
  private _previousPosition: string | null = null;
  private _size: TMutableCanvasSize | null = null;
  /**
   * A measured size not applied yet: while the renderer draws, the backing
   * store and `resize` wait for the next frame, so the canvas is never
   * cleared without being redrawn in the same frame.
   */
  private _pendingSize: ICanvasSize | null = null;
  /** The size the renderer last saw in `setup` or `resize`. */
  private _rendererSize: ICanvasSize | null = null;
  /**
   * The latest value of every parameter written through the target, replayed
   * to the renderer after a context restore.
   */
  private _parameterValues = new Map<string, TParameterValue>();
  private _eventbus: IEventbus | null = null;
  private _services: IEngineServices | null = null;
  /** Something changed that the next frame must draw. */
  private _dirty = false;
  /** Set from a context loss until a restore succeeded. */
  private _contextLost = false;
  /** Counts context losses, so a restore knows whether another loss happened while it ran. */
  private _lossCount = 0;
  /** A restore event arrived while the renderer was not ready; runs once it is. */
  private _restorePending = false;
  /** Set while the `IntersectionObserver` reports the canvas off screen. */
  private _offScreen = false;
  /** What `setup` received, passed again to `contextRestored` and a repeated `setup`. */
  private _rendererContext: IRendererContext | null = null;
  /**
   * Set after a render threw, until a transport frame, a resize, a parameter
   * write, coming back on screen or a restore.
   */
  private _renderSuspended = false;
  /** Set after a render error was reported, until a render succeeds. */
  private _renderErrorReported = false;
  /** Set after `resize` threw, until a `resize` call succeeds. */
  private _resizeFailing = false;
  /** Never reset, so a target kept across attachments never sees it go back. */
  private _projectionVersion = 0;
  /** Disconnects the resize observer and removes the media query listener. */
  private _releases: (() => void)[] = [];

  /**
   * Validates the operation data and stores a copy with the defaults
   * `rendererOptions` `{}`, `maxPixelRatio` 2 and `renderWhenHidden` false.
   *
   * @param operationData - The selected element and the renderer settings
   * @throws Error when `renderer` is not a non-empty string, when `target`
   * is given and is not a non-empty string, when `rendererOptions` is given
   * and is not a plain object, or when `maxPixelRatio` is given and is not a
   * positive finite number
   */
  init(operationData: ICanvasControllerOperationData): void {
    const {renderer, target, rendererOptions, maxPixelRatio, renderWhenHidden} =
      operationData;

    if (typeof renderer !== 'string' || renderer.length === 0) {
      throw new Error(
        `CanvasController: renderer must be the non-empty name of a class registered under renderers, got ${renderer === '' ? 'an empty string' : describeValue(renderer)}.`
      );
    }
    if (
      target !== undefined &&
      (typeof target !== 'string' || target.length === 0)
    ) {
      throw new Error(
        `CanvasController: target must be a non-empty string when given, got ${target === '' ? 'an empty string' : describeValue(target)}.`
      );
    }
    if (rendererOptions !== undefined && !isPlainObject(rendererOptions)) {
      throw new Error(
        `CanvasController: rendererOptions must be a plain object when given, got ${describeValue(rendererOptions)}.`
      );
    }
    if (
      maxPixelRatio !== undefined &&
      (typeof maxPixelRatio !== 'number' ||
        !Number.isFinite(maxPixelRatio) ||
        maxPixelRatio <= 0)
    ) {
      throw new Error(
        `CanvasController: maxPixelRatio must be a positive finite number when given, got ${describeValue(maxPixelRatio)}.`
      );
    }

    this.operationData = {
      ...operationData,
      rendererOptions: rendererOptions ?? {},
      maxPixelRatio: maxPixelRatio ?? DEFAULT_MAX_PIXEL_RATIO,
      renderWhenHidden: renderWhenHidden ?? false,
    };
  }

  /**
   * The renderer of the current attachment, `null` outside an attachment.
   */
  get renderer(): IRenderer | null {
    return this._renderer;
  }

  /**
   * The canvas of the current attachment, `null` outside an attachment.
   */
  get canvas(): HTMLCanvasElement | null {
    return this._canvas;
  }

  /**
   * Looks up the renderer class, creates the canvas and its context inside
   * the selected element, and resolves once the renderer's `setup` has
   * settled, so an init action, and `engine.init()`, wait for shader
   * compilation and texture loads.
   *
   * There is no timeout: a `setup` that never settles holds the init action,
   * and with it `engine.init()`, forever.
   *
   * The canvas (class `eligius-canvas`) is the first child of the selected
   * element and fills its padding box. A host whose computed position is
   * `static` is made `position: relative` while attached, so the canvas and
   * absolutely positioned children share its origin.
   *
   * The size observers (see "Size and pixel ratio" in the class
   * documentation) are installed before `setup` runs, so a resize during
   * `setup` is not missed: when the size changed by the time `setup`
   * resolved, the renderer's `resize` is called once before the first frame.
   *
   * Once `setup` resolved, the controller subscribes to the engine's frames
   * (`'render'` phase), registers the `target` (when given) with the
   * parameter registry and requests a frame, so the first picture is drawn
   * also while the engine is paused.
   *
   * @param eventbus - The engine's eventbus, passed to the renderer's
   * constructor and `setup`, and used to report render errors
   * @param services - The engine's services, used to look up the renderer
   * class, passed to `setup`, and used for frames and the parameter target
   * @returns a promise that resolves after the renderer's `setup` resolved
   * @throws Error (as a rejection) when no element is selected, the renderer
   * name is not provided or is not a renderer class, its `contextType` is
   * unknown, the context cannot be created, its `setup` rejects, the
   * controller is detached before `setup` settled (which the engine does not
   * report), or a parameter target
   * named `target` is already registered
   */
  async attach(eventbus: IEventbus, services: IEngineServices): Promise<void> {
    this.beginAttach(eventbus);
    const generation = ++this._generation;
    const abortController = new AbortController();
    this._abortController = abortController;

    const data = this.operationData;
    if (!data) {
      throw new Error('CanvasController: attach called before init');
    }
    const host = data.selectedElement?.[0];
    if (!host) {
      throw new Error('CanvasController: no element selected');
    }
    const document = host.ownerDocument;
    const win = document.defaultView;

    const renderer = createRenderer(data.renderer, eventbus, services);

    const contextType = renderer.contextType ?? DEFAULT_CONTEXT_TYPE;
    if (!isContextType(contextType)) {
      throw new Error(
        `CanvasController: renderer '${data.renderer}' declares an unknown contextType ${describeContextType(contextType)}. Use one of ${CONTEXT_TYPES.map(type => `'${type}'`).join(', ')}.`
      );
    }

    if (win?.getComputedStyle(host).position === 'static') {
      this._host = host;
      this._previousPosition = host.style.position;
      host.style.position = 'relative';
    }

    const canvas = document.createElement('canvas');
    canvas.className = 'eligius-canvas';
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';

    const context =
      contextType === 'none'
        ? null
        : createContext(canvas, contextType, renderer.contextAttributes);
    if (contextType !== 'none' && !context) {
      throw new Error(
        `CanvasController: could not create a '${contextType}' context for renderer '${data.renderer}'. The browser or device may not support it.`
      );
    }

    host.prepend(canvas);
    this._canvas = canvas;
    this._context = context;
    this._contextType = contextType;

    const size: TMutableCanvasSize = {
      width: canvas.width,
      height: canvas.height,
      cssWidth: 0,
      cssHeight: 0,
      pixelRatio: 1,
    };
    this._size = size;
    const initial = this._measure();
    if (initial) {
      this._applySize(initial);
    }
    this._rendererSize = {...size};
    // Installed before setup, so a resize during setup is not missed.
    this._observeSize(canvas, eventbus, win, generation);
    this._observeVisibility(canvas, win, generation);
    this._listenForContextLoss(
      canvas,
      contextType,
      abortController.signal,
      generation
    );

    const rendererContext: IRendererContext = {
      canvas,
      context,
      contextType,
      size,
      options: data.rendererOptions ?? {},
      services,
      eventbus,
      signal: abortController.signal,
    };

    this._eventbus = eventbus;
    this._services = services;
    this._renderer = renderer;
    this._rendererContext = rendererContext;
    this._rendererState = 'setting-up';
    let failed = false;
    let setupError: unknown;
    try {
      await renderer.setup(rendererContext);
    } catch (error) {
      failed = true;
      setupError = error;
    }

    if (generation !== this._generation) {
      // Detached, or attached again, while setup ran: this attachment's
      // detach skipped the renderer, so it is disposed here, after setup
      // settled.
      try {
        renderer.dispose();
      } catch (error) {
        console.error(
          `CanvasController: disposing renderer '${data.renderer}' after its attachment ended threw`,
          error
        );
      }
      if (!this.isAttached) {
        throw new DetachedDuringAttachError(
          'CanvasController: detached before renderer setup finished',
          failed ? {cause: setupError} : undefined
        );
      }
      return;
    }

    if (failed) {
      this._rendererState = 'failed';
      throw setupError;
    }
    this._rendererState = 'ready';
    this._dirty = true;
    // Resized while setup ran: setup saw the new size in the size object, but
    // a renderer that sizes its drawing buffer or camera in resize gets one
    // call before the first frame.
    this._syncRendererSize(renderer, size);

    this.addFrameListener(services, this._handleFrame);
    if (data.target !== undefined) {
      this.addParameterTarget(
        services,
        data.target,
        this._createProjectionTarget(renderer, host, generation)
      );
    }
    this._invalidate();
    if (this._contextLost && this._restorePending) {
      // lost and restored while setup ran
      void this._restore(generation);
    }
  }

  /**
   * Releases the attachment: aborts the renderer's signal, removes listeners,
   * frame subscriptions and the parameter target, disposes the renderer once
   * its `setup` has settled, loses a WebGL context this controller created,
   * removes the canvas and restores the host's inline position. Then it
   * requests one frame, so pinned labels on its target hide also while the
   * engine is paused.
   *
   * Idempotent and safe after a partial attach. Every step runs even when an
   * earlier one throws. A renderer whose `setup` or context restore is still
   * running is disposed once that settled.
   *
   * @param eventbus - The engine's eventbus
   * @throws the first error of a step, or an `AggregateError` when several
   * steps threw
   */
  override detach(eventbus: IEventbus): void {
    this._generation++;
    const errors: unknown[] = [];
    const run = (step: () => void): void => {
      try {
        step();
      } catch (error) {
        errors.push(error);
      }
    };

    const abortController = this._abortController;
    const renderer = this._renderer;
    const rendererState = this._rendererState;
    const canvas = this._canvas;
    const context = this._context;
    const contextType = this._contextType;
    const host = this._host;
    const previousPosition = this._previousPosition;
    const releases = this._releases;
    const services = this._services;

    this._releases = [];
    this._abortController = null;
    this._renderer = null;
    this._rendererState = null;
    this._canvas = null;
    this._context = null;
    this._contextType = null;
    this._host = null;
    this._previousPosition = null;
    this._size = null;
    this._pendingSize = null;
    this._rendererSize = null;
    this._parameterValues.clear();
    this._eventbus = null;
    this._services = null;
    this._dirty = false;
    this._rendererContext = null;
    this._contextLost = false;
    this._lossCount = 0;
    this._restorePending = false;
    this._offScreen = false;
    this._renderSuspended = false;
    this._renderErrorReported = false;
    this._resizeFailing = false;

    run(() => abortController?.abort());
    run(() => super.detach(eventbus));
    for (const release of releases) {
      run(release);
    }
    if (renderer && (rendererState === 'ready' || rendererState === 'failed')) {
      run(() => renderer.dispose());
    }
    if (context && (contextType === 'webgl' || contextType === 'webgl2')) {
      run(() =>
        (context as WebGLRenderingContext)
          .getExtension('WEBGL_lose_context')
          ?.loseContext()
      );
    }
    run(() => canvas?.remove());
    if (host && previousPosition !== null) {
      run(() => {
        host.style.position = previousPosition;
      });
    }
    // The target is unregistered now. One frame lets the remaining frame
    // subscribers see that, so pinned labels hide also while the engine is
    // paused, stopped or not started.
    try {
      services?.requestFrame();
    } catch {
      // the engine was destroyed
    }

    if (errors.length === 1) {
      throw errors[0];
    }
    if (errors.length > 1) {
      throw new AggregateError(
        errors,
        `CanvasController: ${errors.length} steps of detach threw`
      );
    }
  }

  /**
   * Draws the frame unless nothing changed since the last render (see the
   * redraw rule in the class documentation) or the canvas cannot be drawn.
   * Never throws.
   */
  private _handleFrame(frame: IFrameInfo): void {
    const renderer = this._renderer;
    const size = this._size;
    if (
      !renderer ||
      !size ||
      this._rendererState !== 'ready' ||
      this._contextLost
    ) {
      return;
    }
    const pendingSize = this._pendingSize;
    if (pendingSize) {
      // applied right before render, so the cleared canvas is redrawn in
      // the same frame
      this._applySize(pendingSize);
    }
    this._syncRendererSize(renderer, size);
    if (this._offScreen || size.cssWidth === 0 || size.cssHeight === 0) {
      return;
    }
    if (this._renderSuspended) {
      if (frame.cause === 'frame') {
        return;
      }
      this._renderSuspended = false;
    }
    if (
      !renderer.continuous &&
      !this._dirty &&
      frame.cause === 'frame' &&
      frame.positionDelta === 0
    ) {
      return;
    }
    try {
      renderer.render(frame);
    } catch (error) {
      this._renderSuspended = true;
      if (!this._renderErrorReported) {
        this._renderErrorReported = true;
        this._report('threw in render', error);
      }
      return;
    }
    this._renderErrorReported = false;
    this._dirty = false;
    this._projectionVersion++;
  }

  /**
   * The parameter and projection target of one attachment. Once that
   * attachment ended, `project` reports every point not visible and
   * `setParameter` does nothing. A write while the renderer is being
   * restored is only recorded; the restore replays the latest value of every
   * written parameter.
   */
  private _createProjectionTarget(
    renderer: IRenderer,
    host: HTMLElement,
    generation: number
  ): IProjectionTarget {
    const hasSetParameter = typeof renderer.setParameter === 'function';
    const getVersion = (): number => this._projectionVersion;
    /** The size while this attachment can project, `null` otherwise. */
    const getProjectableSize = (): ICanvasSize | null =>
      generation === this._generation &&
      this._rendererState === 'ready' &&
      !this._contextLost
        ? this._size
        : null;
    const write = (name: string, value: TParameterValue): void => {
      if (!hasSetParameter || generation !== this._generation) {
        return;
      }
      this._parameterValues.set(name, value);
      if (this._rendererState === 'ready') {
        renderer.setParameter?.(name, value);
      }
      this._dirty = true;
      this._renderSuspended = false;
    };
    return {
      parameterNames: hasSetParameter ? renderer.parameterNames : [],
      element: host,
      get projectionVersion(): number {
        return getVersion();
      },
      setParameter: write,
      project(anchor: TProjectionAnchor, out: IProjectedPoint): boolean {
        if (typeof renderer.project !== 'function') {
          return false;
        }
        const size = getProjectableSize();
        if (!size) {
          out.visible = false;
          return true;
        }
        if (!renderer.project(anchor, out)) {
          return false;
        }
        if (
          !(out.x >= 0 && out.x <= size.cssWidth) ||
          !(out.y >= 0 && out.y <= size.cssHeight)
        ) {
          out.visible = false;
        }
        return true;
      },
    };
  }

  /**
   * Skips rendering while the canvas is off screen, unless `renderWhenHidden`
   * is set or the window has no `IntersectionObserver`. The disconnect joins
   * `_releases`.
   */
  private _observeVisibility(
    canvas: HTMLCanvasElement,
    win: (Window & typeof globalThis) | null,
    generation: number
  ): void {
    if (
      this.operationData?.renderWhenHidden ||
      typeof win?.IntersectionObserver !== 'function'
    ) {
      return;
    }
    const observer = new win.IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      if (entry && generation === this._generation) {
        this._setOnScreen(entry.isIntersecting);
      }
    });
    observer.observe(canvas);
    this._releases.push(() => observer.disconnect());
  }

  /**
   * Follows the canvas' visibility. Every change increments the projection
   * version; becoming visible marks the canvas dirty, ends a render
   * suspension and, once the renderer is ready, asks for a frame.
   */
  private _setOnScreen(onScreen: boolean): void {
    if (onScreen !== this._offScreen) {
      return;
    }
    this._offScreen = !onScreen;
    this._projectionVersion++;
    if (onScreen) {
      this._dirty = true;
      this._renderSuspended = false;
      if (this._rendererState === 'ready') {
        this._invalidate();
      }
    }
  }

  /**
   * Listens for the loss and restore of the canvas' context. The listeners
   * are removed by the attachment's abort signal.
   */
  private _listenForContextLoss(
    canvas: HTMLCanvasElement,
    contextType: TCanvasContextType,
    signal: AbortSignal,
    generation: number
  ): void {
    const [lost, restored] =
      contextType === '2d'
        ? ['contextlost', 'contextrestored']
        : ['webglcontextlost', 'webglcontextrestored'];
    canvas.addEventListener(
      lost,
      event => {
        if (generation === this._generation) {
          this._handleContextLost(event);
        }
      },
      {signal}
    );
    canvas.addEventListener(
      restored,
      () => {
        if (generation !== this._generation || !this._contextLost) {
          return;
        }
        if (this._rendererState === 'ready') {
          void this._restore(generation);
        } else {
          this._restorePending = true;
        }
      },
      {signal}
    );
  }

  /**
   * Stops rendering, tells the renderer and asks for a frame, so frame
   * consumers such as pinned labels see the loss also while paused. A
   * `webglcontextlost` is canceled, because WebGL only restores a context
   * whose loss was canceled; a 2D `contextlost` is not, because canceling it
   * stops the browser from restoring. An error in `contextLost` is reported.
   */
  private _handleContextLost(event: Event): void {
    if (event.type === 'webglcontextlost') {
      event.preventDefault();
    }
    this._contextLost = true;
    this._lossCount++;
    this._projectionVersion++;
    const renderer = this._renderer;
    if (typeof renderer?.contextLost === 'function') {
      try {
        renderer.contextLost();
      } catch (error) {
        this._report('threw in contextLost', error);
      }
    }
    this._invalidate();
  }

  /**
   * Restores the renderer after a context restore: its `contextRestored`, or
   * for a renderer without one `dispose` and `setup` again (never for
   * `'none'`). Rendering resumes when that succeeded and the context was not
   * lost again meanwhile: the renderer's `resize` is called when the size
   * changed since it last saw it, the latest value of every parameter written
   * through the target is passed to its `setParameter` again, and a frame is
   * requested. A failure is reported and keeps rendering off. When the
   * attachment ended meanwhile, the renderer is disposed here, because
   * detach skipped it. Never rejects.
   */
  private async _restore(generation: number): Promise<void> {
    const renderer = this._renderer;
    const context = this._rendererContext;
    if (!renderer || !context) {
      return;
    }
    const lossCount = this._lossCount;
    this._rendererState = 'setting-up';
    this._restorePending = false;
    let step = 'contextRestored';
    let failed = false;
    let restoreError: unknown;
    try {
      if (typeof renderer.contextRestored === 'function') {
        await renderer.contextRestored(context);
      } else if (context.contextType !== 'none') {
        // every resource the renderer created died with the context
        step = 'dispose';
        renderer.dispose();
        step = 'setup';
        this._rendererSize = {...context.size};
        await renderer.setup(context);
      }
    } catch (error) {
      failed = true;
      restoreError = error;
    }

    if (generation !== this._generation) {
      try {
        renderer.dispose();
      } catch (error) {
        console.error(
          `CanvasController: disposing renderer '${this.operationData?.renderer}' after its attachment ended threw`,
          error
        );
      }
      return;
    }

    // ready again even after a failure, so detach disposes the renderer
    this._rendererState = 'ready';
    if (failed) {
      this._report(`threw in ${step}`, restoreError);
    }
    if (failed || lossCount !== this._lossCount) {
      if (this._restorePending) {
        void this._restore(generation);
      }
      return;
    }
    this._contextLost = false;
    this._renderSuspended = false;
    const size = this._size;
    if (size) {
      // resized while the context was lost or the restore ran
      this._syncRendererSize(renderer, size);
    }
    this._replayParameters(renderer);
    this._dirty = true;
    this._projectionVersion++;
    this._invalidate();
  }

  /**
   * Passes the latest value of every parameter written through the target to
   * the renderer again: a repeated `setup` reset them, and writes during the
   * restore were not forwarded. An error is reported and the replay goes on.
   */
  private _replayParameters(renderer: IRenderer): void {
    if (typeof renderer.setParameter !== 'function') {
      return;
    }
    for (const [name, value] of this._parameterValues) {
      try {
        renderer.setParameter(name, value);
      } catch (error) {
        this._report(`threw in setParameter for '${name}'`, error);
      }
    }
  }

  /**
   * Installs what measures the canvas again: a `ResizeObserver` on the
   * canvas, or the `timeline-resize` event when the window has none, and a
   * media query for the current device pixel ratio. The releases join
   * `_releases`; the `timeline-resize` listener is removed by
   * `super.detach`.
   */
  private _observeSize(
    canvas: HTMLCanvasElement,
    eventbus: IEventbus,
    win: (Window & typeof globalThis) | null,
    generation: number
  ): void {
    const onResize = (): void => this._handleResize(generation);
    if (typeof win?.ResizeObserver === 'function') {
      const observer = new win.ResizeObserver(onResize);
      observer.observe(canvas);
      this._releases.push(() => observer.disconnect());
    } else {
      this.addListener(eventbus, 'timeline-resize', onResize);
    }
    if (win && typeof win.matchMedia === 'function') {
      this._watchPixelRatio(win, generation, onResize);
    }
  }

  /**
   * Listens for a change of the device pixel ratio (a window moved to
   * another screen, a browser zoom). A `(resolution: Ndppx)` query only
   * reports leaving N, so after each change the listener moves to a query
   * for the new ratio.
   */
  private _watchPixelRatio(
    win: Window,
    generation: number,
    onResize: () => void
  ): void {
    let query: MediaQueryList | null = null;
    const onChange = (): void => {
      query?.removeEventListener('change', onChange);
      query = null;
      if (generation !== this._generation) {
        return;
      }
      watch();
      onResize();
    };
    const watch = (): void => {
      query = win.matchMedia(`(resolution: ${win.devicePixelRatio || 1}dppx)`);
      query.addEventListener('change', onChange);
    };
    watch();
    this._releases.push(() => {
      query?.removeEventListener('change', onChange);
      query = null;
    });
  }

  /**
   * Measures the canvas again. When its size changed, marks the canvas dirty
   * and ends a render suspension. While the renderer draws (ready, context
   * not lost), the new size waits for the next frame, which applies it and
   * calls `resize` right before `render`, and a frame is requested: assigning
   * the backing store here would clear the canvas, and an observer callback
   * runs after that frame's drawing, so the browser would paint it blank.
   * Otherwise (setup or restore running, context lost) nothing is on the
   * canvas to keep, so the size is applied at once and `resize` follows when
   * the renderer is ready again.
   */
  private _handleResize(generation: number): void {
    if (generation !== this._generation) {
      return;
    }
    const measured = this._measure();
    if (!measured) {
      return;
    }
    this._dirty = true;
    this._renderSuspended = false;
    if (this._rendererState === 'ready' && !this._contextLost) {
      this._pendingSize = measured;
      this._invalidate();
      return;
    }
    this._applySize(measured);
  }

  /**
   * Reads the canvas' CSS size, the only layout read of this controller
   * (never in the frame path), and computes the backing store size.
   *
   * @returns the measured size, or `null` when it equals the size waiting to
   * be applied or, without one, the current size
   */
  private _measure(): ICanvasSize | null {
    const canvas = this._canvas;
    const size = this._size;
    if (!canvas || !size) {
      return null;
    }
    const pixelRatio = Math.min(
      canvas.ownerDocument.defaultView?.devicePixelRatio || 1,
      this.operationData?.maxPixelRatio ?? DEFAULT_MAX_PIXEL_RATIO
    );
    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    const measured: ICanvasSize = {
      width: Math.max(1, Math.round(cssWidth * pixelRatio)),
      height: Math.max(1, Math.round(cssHeight * pixelRatio)),
      cssWidth,
      cssHeight,
      pixelRatio,
    };
    return isSameSize(this._pendingSize ?? size, measured) ? null : measured;
  }

  /**
   * Sets the backing store and updates the shared size object in place.
   * `canvas.width` and `canvas.height` are assigned only when they change,
   * because assigning clears the canvas. Increments the projection version.
   */
  private _applySize(measured: ICanvasSize): void {
    this._pendingSize = null;
    const canvas = this._canvas;
    const size = this._size;
    if (!canvas || !size) {
      return;
    }
    if (canvas.width !== measured.width) {
      canvas.width = measured.width;
    }
    if (canvas.height !== measured.height) {
      canvas.height = measured.height;
    }
    Object.assign(size, measured);
    this._projectionVersion++;
  }

  /**
   * Calls the renderer's `resize` when the size changed since `setup` or the
   * last `resize` call.
   */
  private _syncRendererSize(renderer: IRenderer, size: ICanvasSize): void {
    const rendererSize = this._rendererSize;
    if (rendererSize && isSameSize(size, rendererSize)) {
      return;
    }
    this._rendererSize = {...size};
    this._resizeRenderer(renderer, size);
  }

  /**
   * Calls the renderer's `resize`, when it has one. A throw is reported
   * once, wrapped like a render error; later throws are not reported again
   * until a `resize` succeeds.
   */
  private _resizeRenderer(renderer: IRenderer, size: ICanvasSize): void {
    if (typeof renderer.resize !== 'function') {
      return;
    }
    try {
      renderer.resize(size);
      this._resizeFailing = false;
    } catch (error) {
      if (!this._resizeFailing) {
        this._resizeFailing = true;
        this._report('threw in resize', error);
      }
    }
  }

  /**
   * Asks the engine for a frame. After `engine.destroy()` the services
   * throw, and a canvas outside the engine container is not detached by the
   * destroy, so that error is ignored.
   */
  private _invalidate(): void {
    try {
      this._services?.requestFrame();
    } catch {
      // the engine was destroyed
    }
  }

  /**
   * Reports a renderer error through the eventbus's `reportError`, or
   * `console.error` when the eventbus has none.
   */
  private _report(what: string, error: unknown): void {
    const wrapped = new Error(
      `CanvasController: renderer '${this.operationData?.renderer}' ${what}`,
      {cause: error}
    );
    const eventbus = this._eventbus;
    if (eventbus?.reportError) {
      eventbus.reportError(wrapped, {source: 'CanvasController'});
    } else {
      console.error(wrapped);
    }
  }
}

/**
 * Looks up the renderer class, checks its shape before constructing it and
 * constructs it with the eventbus.
 */
function createRenderer(
  name: string,
  eventbus: IEventbus,
  services: IEngineServices
): IRenderer {
  const RendererClass = lookupNamedEntry(
    'CanvasController',
    name,
    systemName => services.getImport(systemName),
    'renderer'
  );
  const problem = checkShape('renderer', RendererClass);
  if (problem) {
    throw new Error(
      `CanvasController: '${name}' is not a renderer: ${problem} Register renderer classes under renderers.`
    );
  }
  return new (RendererClass as TRendererClass)(eventbus);
}

function isSameSize(a: ICanvasSize, b: ICanvasSize): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.cssWidth === b.cssWidth &&
    a.cssHeight === b.cssHeight &&
    a.pixelRatio === b.pixelRatio
  );
}

function isContextType(value: unknown): value is TCanvasContextType {
  return (CONTEXT_TYPES as readonly unknown[]).includes(value);
}

function describeContextType(value: unknown): string {
  return typeof value === 'string' ? `'${value}'` : describeKind(value);
}

function createContext(
  canvas: HTMLCanvasElement,
  contextType: Exclude<TCanvasContextType, 'none'>,
  attributes: IRenderer['contextAttributes']
): TCanvasContext | null {
  switch (contextType) {
    case '2d':
      return canvas.getContext(
        '2d',
        attributes as CanvasRenderingContext2DSettings | undefined
      );
    case 'webgl':
      return canvas.getContext(
        'webgl',
        attributes as WebGLContextAttributes | undefined
      );
    case 'webgl2':
      return canvas.getContext(
        'webgl2',
        attributes as WebGLContextAttributes | undefined
      );
  }
}
