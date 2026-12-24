/**
 * Recipe: morph the layout across jumps with GSAP's Flip plugin.
 *
 * A navigation rebuilds the screen at once: the actions the engine leaves end
 * and the actions at the target start. This recipe takes a picture of the
 * marked elements right before such a jump (`Flip.getState`) and, in the first
 * display frame after it, lets Flip animate them from where they were to
 * where they are now (`Flip.from`). So a menu click, a deep link, Back and
 * Forward move and resize the elements instead of snapping.
 *
 * This file is a recipe, not part of the Eligius API: copy it into your
 * project and change it as you like. It is published as
 * `node_modules/eligius/src/recipes/gsap/flip-jumps.ts`. It has no import
 * statement on purpose: you pass in Flip, and the engine is described by the
 * small interfaces below, which an Eligius engine fits.
 *
 * Mark the elements to morph with `data-flip-id`. Flip pairs an element of the
 * picture with the element that has the same id after the jump, also when it
 * is another element (one that an action removed and another action created).
 *
 * @example
 * ```ts
 * import {gsap} from 'gsap';
 * import {Flip} from 'gsap/Flip';
 * import {EngineFactory, EligiusResourceImporter} from 'eligius';
 * import {createFlipJumps} from './flip-jumps';
 *
 * gsap.registerPlugin(Flip);
 * const flip = createFlipJumps({
 *   Flip,
 *   vars: {duration: 0.5, ease: 'power2.inOut', absolute: true},
 * });
 * const factory = new EngineFactory(new EligiusResourceImporter(), window, {
 *   routeHistory: true,
 * });
 * const {engine, eventbus} = factory.createEngine(configuration);
 * const disconnect = flip.connect(engine);
 * // only when tweens or choreographies measure flipped elements, see below
 * eventbus.on('language-change', () => flip.finish());
 * await engine.init();
 * ```
 *
 * What to know:
 * - Only jumps are morphed (by default navigations and timeline switches,
 *   see `kinds`), never playback, a loop wrap, `stop()` or a position source
 *   that moves by itself (scroll, keyboard steps).
 * - A flip plays on the wall clock, not on the timeline position: it goes on
 *   while the engine is paused, and a `seek()` or `stop()` does not end it
 *   (call `finish()` first when it should).
 * - Flip and a `tween` operation must not animate the same element: both
 *   write its transform. Flip a wrapper and tween a child.
 * - Without `scale`, Flip animates the `width` and `height` of the wrapper. A
 *   `tween` or choreography that is built meanwhile measures its child
 *   (`offsetWidth`, `width: 'auto'`) at the size of that moment, and keeps the
 *   value after the flip. That happens when its action starts during a flip
 *   (playback goes on), and after a `language-change`, when Eligius builds
 *   them all again. For the language call `finish()` on that event, as in the
 *   example. For playback set `scale: true`, with which `offsetWidth` is the
 *   final one all the time, or animate to percentages.
 * - A flip leaves the inline styles as they would be without it, also when it
 *   is finished early. While it runs, Flip owns the transform of its elements,
 *   and their `width` and `height` unless `scale` is set: what other code
 *   writes to those is lost, and to `opacity` with `fade`, `onEnter` or
 *   `onLeave`. Other properties keep what other code writes.
 * - Elements in a flex or grid layout, or that push each other away in another
 *   way, need `absolute: true` or `scale: true` in `vars`. Otherwise the size
 *   of one that animates moves the others, and they do not start where they
 *   were. Flip measures places on the page: something above the elements that
 *   changes its height during the jump shifts them too.
 * - The picture is taken before the end operations of the actions that are
 *   left, and the flip starts when the start operations at the target have
 *   begun. Elements that an asynchronous start operation adds later appear
 *   without a morph, and a slow end operation can show a half-changed layout
 *   before the flip starts.
 * - At the natural end of a timeline, actions that end at or before its
 *   duration have ended before `timeline-complete`, so also before the picture
 *   of a navigation that this event starts. To morph from the last layout into
 *   the next chapter, leave out the end of the action that shows it: the
 *   navigation then ends it after the picture was taken.
 * - Elements that are gone after the jump just disappear. For an exit
 *   animation pass `onLeave` in `vars`.
 * - Connect before `engine.init()` to morph a deep link from the initial
 *   layout, or after the first navigation has settled to let it snap.
 *
 * The recipe also has two operations, to morph a change that the
 * configuration makes without a jump. Register them with the importer and put
 * them around the operations that change the layout, in one operation list:
 *
 * @example
 * ```ts
 * const importer = new EligiusResourceImporter({operations: flip.operations});
 * ```
 *
 * @example
 * ```json
 * [
 *   {"id": "o1", "systemName": "selectElement", "operationData": {"selector": "#cards"}},
 *   {"id": "o2", "systemName": "captureFlipState", "operationData": {}},
 *   {"id": "o3", "systemName": "toggleClass", "operationData": {"className": "grid"}},
 *   {"id": "o4", "systemName": "playFlip", "operationData": {"duration": 0.5}}
 * ]
 * ```
 *
 * What to know about the pair (see {@link TFlipOperations}):
 * - Every operation between the two must be synchronous.
 * - In the start operations of a timeline action the list also runs when a
 *   jump enters the action. The pair does nothing then, so the change snaps,
 *   or is part of the flip of that jump. This needs `connect(engine)`.
 */

/**
 * The part of an Eligius jump (`IJump`) the recipe reads.
 */
export interface IJumpLike {
  /** Identifies the jump: `jumpStart` and `jumpEnd` of one jump carry it */
  readonly id: number;
  /** What moves the position: `seek()`, `navigate()` or a timeline switch */
  readonly kind: 'seek' | 'navigate' | 'switch';
}

/**
 * The part of an Eligius engine (`IEligiusEngine`) the recipe uses.
 */
export interface IJumpEngineLike {
  /**
   * Subscribes to an engine event and returns a function that removes the
   * handler. `jumpStart` is emitted while the DOM is still as it was;
   * `jumpEnd` when the jump has settled (`completed` true) or gave up.
   */
  on(event: 'jumpStart', handler: (jump: IJumpLike) => void): () => void;
  on(
    event: 'jumpEnd',
    handler: (jump: IJumpLike, completed: boolean) => void
  ): () => void;
  on(event: 'destroyed', handler: () => void): () => void;
  /**
   * Subscribes to display frames and returns a function that removes the
   * handler. The engine delivers no frame while a jump moves the position.
   */
  onFrame(
    handler: () => void,
    options?: {phase?: 'update' | 'render' | 'overlay'}
  ): () => void;
  /** Asks for one frame while nothing plays */
  requestFrame(): void;
  /**
   * The root element of the engine, as a jQuery object or an array. The
   * elements to flip are looked up inside it.
   */
  readonly engineRoot: ArrayLike<Element>;
}

/**
 * The part of the animation `Flip.from` returns (a GSAP timeline) that the
 * recipe uses.
 */
export interface IFlipAnimationLike {
  /**
   * `progress(1)` jumps to the end, where Flip removes what it added
   */
  progress(value: number): unknown;
  /** The length in seconds */
  duration(): number;
  /** Adds a callback at a position in seconds, by default at the end */
  call(callback: () => void, params?: unknown[], position?: number): unknown;
  /** Stops the animation and releases its targets */
  kill(): unknown;
}

/**
 * The part of GSAP's Flip plugin the recipe uses. Pass the real plugin, after
 * `gsap.registerPlugin(Flip)`.
 */
export interface IFlipLike {
  /** Records position and size of the elements; returns the state */
  getState(targets: Element[]): object;
  /** Animates from a recorded state to the current layout */
  from(state: object, vars?: Record<string, unknown>): IFlipAnimationLike;
  /** Jumps the flips that animate these elements to their end */
  killFlipsOf(targets: Element[]): void;
}

/**
 * Options of {@link createFlipJumps}.
 */
export interface IFlipJumpsOptions {
  /** GSAP's Flip plugin, registered with `gsap.registerPlugin(Flip)` */
  Flip: IFlipLike;
  /**
   * Selects the elements to flip, inside the engine root. Defaults to
   * `'[data-flip-id]'`.
   */
  selector?: string;
  /**
   * The kinds of jump to morph. Defaults to `['navigate', 'switch']`:
   * navigations (menu, deep link, Back, Forward) and timeline switches. Add
   * `'seek'` to also morph every `engine.seek()`, for example when a
   * scrubber should not snap.
   */
  kinds?: readonly IJumpLike['kind'][];
  /**
   * The vars for `Flip.from`, such as `duration`, `ease`, `absolute`,
   * `scale`, `nested`, `onEnter` and `onLeave`. `targets` is set by the
   * recipe, and `props` has no effect, because the picture only holds places
   * and sizes. Defaults to Flip's own defaults. The `playFlip` operation uses
   * them too, with its own `duration` and `ease` on top.
   */
  vars?: Readonly<Record<string, unknown>>;
}

/**
 * The part of the operation scope (`this` inside an Eligius operation) the
 * recipe uses.
 */
export interface IFlipOperationScopeLike {
  /** The services of the engine that runs the operation */
  readonly services: {
    /** Registers a callback that runs when the engine is destroyed */
    onDispose(callback: () => void): unknown;
  };
}

/**
 * An operation written by the host, for the `operations` of
 * `EligiusResourceImporter` or `createImporter`. It fits Eligius' own
 * `TOperation`.
 */
export type THostOperation = (
  this: IFlipOperationScopeLike,
  operationData: Record<string, any>
) => Record<string, any>;

/**
 * The operation pair of the recipe: it morphs what the operations between the
 * two change.
 *
 * Every operation between the two must be synchronous. During an asynchronous
 * one the browser already shows the changed layout, the flip then jumps back
 * to the picture, and a jump can start before `playFlip` runs.
 *
 * A type alias on purpose: an interface does not fit the `Record` of
 * operations that the importers take.
 */
export type TFlipOperations = {
  /**
   * Takes the picture. Operation data:
   * - `selectedElement`: from an earlier operation such as `selectElement`;
   *   required
   * - `selector` (optional): the elements to flip, inside
   *   `selectedElement`. Defaults to `'[data-flip-id]'`, whatever the
   *   `selector` option of {@link createFlipJumps} is. Removed afterwards
   *
   * Stores what `Flip.getState` returned as `flipState`, or `null` when
   * nothing matches and while a jump of a connected engine that contains
   * `selectedElement` is in progress: from `jumpStart`, of any kind, until it
   * has ended, and for a jump the recipe morphs until its flip has started or
   * its picture was dropped. So in the start operations of a timeline action,
   * which also run when a seek enters the action again, the pair flips during
   * playback only.
   */
  captureFlipState: THostOperation;
  /**
   * Starts the flip. Operation data, all of it removed afterwards:
   * - `flipState`: from `captureFlipState`. Nothing happens when it is
   *   `null` or missing
   * - `duration` (seconds) and `ease` (optional): replace those of the
   *   `vars` option
   *
   * The selector is queried again inside the elements that were selected when
   * the picture was taken, so elements may be replaced and another element
   * may be selected between the two. The list does not wait for the flip,
   * which plays on the wall clock and is finished when the engine is
   * destroyed.
   */
  playFlip: THostOperation;
};

/**
 * What {@link createFlipJumps} returns.
 */
export interface IFlipJumps {
  /**
   * Starts morphing the jumps of `engine`. Connecting an engine that is
   * connected already changes nothing and returns the same function.
   *
   * @param engine - An Eligius engine; call this before or after `init()`
   * @returns A function that disconnects the engine: it finishes a running
   * flip and removes every listener. It runs by itself when the engine is
   * destroyed, and calling it again does nothing
   */
  connect(engine: IJumpEngineLike): () => void;
  /**
   * Finishes every flip that runs now, of all engines and of `playFlip`: the
   * elements are at once where the flip would have brought them. A flip that
   * is still to start, in the frame after a jump, starts as usual.
   *
   * Call it when something is about to measure the elements, such as on the
   * `language-change` event, after which Eligius builds the tweens and
   * choreographies again in the next frame.
   */
  finish(): void;
  /**
   * The operations `captureFlipState` and `playFlip`, for the `operations`
   * of the resource importer. Also connect the engine when the list can run
   * during a jump.
   */
  operations: TFlipOperations;
}

/** An engine the recipe is connected to */
interface IFlipConnection {
  readonly disconnect: () => void;
  /** Whether a jump is in progress and `element` is inside the engine root */
  isJumping(element: Element): boolean;
}

/** Where the elements were at one moment */
interface IFlipPicture {
  /** What `Flip.getState` returned */
  readonly state: object;
  readonly elements: readonly Element[];
}

/** The picture taken before a jump, until the frame that uses or drops it */
interface IFlipCapture {
  readonly picture: IFlipPicture;
  /** The id of the last jump that started since the picture was taken */
  lastId: number;
  /** Whether that jump has reached its target */
  completed: boolean;
}

/** Where the elements of a `flipState` were found, to look them up again */
interface IFlipOrigin {
  readonly picture: IFlipPicture;
  readonly roots: ArrayLike<Element>;
  readonly selector: string;
}

/** A flip that was started, until it has ended */
interface IRunningFlip {
  /** Jumps to the end and stops; does nothing once the flip has ended */
  finish(): void;
}

/** The inline style of an element at one moment */
interface IInlineStyle {
  readonly text: string;
  /** The value and the priority (`'important'` or `''`) of each property */
  readonly properties: ReadonlyMap<string, readonly [string, string]>;
}

/** Where GSAP keeps the last flip of an element */
interface IFlippedElement {
  _flip?: unknown;
}

/** GSAP writes these for every transform */
const TRANSFORM_PROPERTIES = [
  'transform',
  'transform-origin',
  'translate',
  'rotate',
  'scale',
];

/** The elements matching `selector` inside `roots`, each one once */
function query(roots: ArrayLike<Element>, selector: string): Element[] {
  const elements = new Set<Element>();
  for (let i = 0; i < roots.length; i++) {
    roots[i]
      ?.querySelectorAll(selector)
      .forEach(element => elements.add(element));
  }
  return Array.from(elements);
}

/** Flip only animates elements that have inline styles */
function styleOf(element: Element): CSSStyleDeclaration {
  return (element as HTMLElement).style;
}

function readStyle(element: Element): IInlineStyle {
  const style = styleOf(element);
  const properties = new Map<string, readonly [string, string]>();
  for (const name of Array.from(style)) {
    properties.set(name, [
      style.getPropertyValue(name),
      style.getPropertyPriority(name),
    ]);
  }
  return {text: style.cssText, properties};
}

function writeStyleText(element: Element, text: string): void {
  const style = styleOf(element);
  if (style.cssText === text) {
    return;
  }
  style.cssText = text;
  // GSAP keeps the transform it has read on the element. Tell it to read
  // again, as Flip does when it restores a style.
  const cache = (element as {_gsap?: {uncache?: unknown}})._gsap;
  if (cache) {
    cache.uncache = 1;
  }
}

/** Writes to `element` what other code changed between two moments */
function applyChanges(
  element: Element,
  from: IInlineStyle,
  to: IInlineStyle,
  ignored: ReadonlySet<string>
): void {
  const style = styleOf(element);
  const names = new Set([...from.properties.keys(), ...to.properties.keys()]);
  names.forEach(name => {
    const [oldValue, oldPriority] = from.properties.get(name) ?? ['', ''];
    const [value, priority] = to.properties.get(name) ?? ['', ''];
    if (
      !ignored.has(name) &&
      (value !== oldValue || priority !== oldPriority)
    ) {
      // an empty value removes the property
      style.setProperty(name, value, priority);
    }
  });
}

/**
 * GSAP folds the `translate`, `rotate` and `scale` of an element, also those
 * of a class, into an inline `transform`. Flip does that after it has measured
 * an element it sees for the first time, and so takes it to be elsewhere. This
 * folds them before the measurement that counts.
 */
function foldTransforms(Flip: IFlipLike, elements: Element[]): void {
  const unfolded = elements.filter(element => {
    const style = element.ownerDocument.defaultView?.getComputedStyle(element);
    return [style?.translate, style?.rotate, style?.scale].some(
      value => value && value !== 'none'
    );
  });
  if (unfolded.length > 0) {
    Flip.getState(unfolded);
  }
}

/**
 * Takes a picture without a trace: the elements get back the inline styles that
 * GSAP folds. The jump that follows may remove the class a `translate` came
 * from, so the element must not keep it.
 */
function takePicture(Flip: IFlipLike, elements: Element[]): IFlipPicture {
  // First, because a running flip gives its elements their styles back
  Flip.killFlipsOf(elements);
  const authored = elements.map(element => ({
    element,
    text: styleOf(element).cssText,
  }));
  foldTransforms(Flip, elements);
  const state = Flip.getState(elements);
  authored.forEach(({element, text}) => writeStyleText(element, text));
  return {state, elements};
}

/**
 * Starts a flip that leaves the inline styles as they would be without it.
 * Flip itself puts back what it found when it started, which loses
 * `!important`, folded transforms and what other code wrote meanwhile, such as
 * the opacity of a `tween` operation.
 *
 * @param onEnd - Called when the flip has reached its end, also by `finish`
 */
function startFlip(
  Flip: IFlipLike,
  picture: IFlipPicture,
  vars: Record<string, unknown> & {targets: Element[]},
  onEnd: () => void
): IRunningFlip {
  const {targets} = vars;
  // First, because an element that was not in the picture may still be in
  // another flip, whose styles are not its own
  Flip.killFlipsOf(targets);
  const before = targets.map(element => ({element, style: readStyle(element)}));
  foldTransforms(Flip, targets);
  const flip = Flip.from(picture.state, vars);
  const flipped = before.map(({element, style}) => {
    const started = readStyle(element);
    return {element, before: style, started, last: started};
  });
  let hasEnded = false;

  // What Flip changes while it runs; the rest it only sets at its start
  const animated = new Set(TRANSFORM_PROPERTIES);
  if (!vars.scale) {
    animated.add('width').add('height');
  }
  if (vars.fade || vars.onEnter || vars.onLeave) {
    animated.add('opacity');
  }

  const duration = flip.duration();
  if (duration > 0) {
    // Right before the end, because there Flip overwrites the changes
    flip.call(
      () => {
        flipped.forEach(item => {
          item.last = readStyle(item.element);
        });
      },
      [],
      Math.max(0, duration - 0.0001)
    );
  }
  flip.call(() => {
    hasEnded = true;
    flipped.forEach(item => {
      writeStyleText(item.element, item.before.text);
      applyChanges(item.element, item.started, item.last, animated);
    });
    // GSAP keeps the flip on its targets and on the elements of the picture
    // they replaced. The flip holds both, and each of those its own last flip:
    // as long as anything holds one of them, everything that was flipped
    // before or after it would stay in memory.
    [...targets, ...picture.elements].forEach(element => {
      const holder = element as IFlippedElement;
      if (holder._flip === flip) {
        delete holder._flip;
      }
    });
    onEnd();
  });

  return {
    finish() {
      if (!hasEnded) {
        flip.progress(1);
        flip.kill();
      }
    },
  };
}

/**
 * Creates a recipe object that morphs the layout across the jumps of the
 * engines it is connected to. See the top of this file.
 *
 * How it works, per connected engine:
 * - `jumpStart` of a listed kind: a flip that still runs is finished, and the
 *   elements matching `selector` inside the engine root are recorded with
 *   `Flip.getState`. Without a match nothing happens.
 * - `jumpEnd` of that jump: one frame handler in the `overlay` phase waits for
 *   the next display frame. The engine holds its frames while a jump moves
 *   the position, and bound tweens render in the `update` phase, so Flip
 *   measures the finished layout.
 * - That frame: when the jump completed, the selector is queried again and
 *   `Flip.from(state, {...vars, targets})` starts. (Without `targets` Flip
 *   would animate the elements of the picture, which may be gone.) When the
 *   jump gave up, the picture is dropped.
 * - The end of a flip: the elements get back the inline styles from before it,
 *   with what other code changed meanwhile.
 * - A jump that starts before that frame keeps the picture: quick clicks, and
 *   navigations that supersede each other, give one flip from the first
 *   picture to the last layout.
 *
 * @param options - Flip, and optionally the selector, the kinds and the vars
 * @returns The recipe object; connect it to an engine
 */
export function createFlipJumps(options: IFlipJumpsOptions): IFlipJumps {
  const {Flip} = options;
  const selector = options.selector ?? '[data-flip-id]';
  const kinds = options.kinds ?? ['navigate', 'switch'];
  const vars = options.vars ?? {};
  const connections = new Map<IJumpEngineLike, IFlipConnection>();
  /** The flips of jumps and of `playFlip` that still run, of every engine */
  const runningFlips = new Set<IRunningFlip>();

  function start(
    picture: IFlipPicture,
    flipVars: Record<string, unknown> & {targets: Element[]},
    onEnd: () => void
  ): IRunningFlip {
    const flip = startFlip(Flip, picture, flipVars, () => {
      runningFlips.delete(flip);
      onEnd();
    });
    runningFlips.add(flip);
    return flip;
  }

  function connect(engine: IJumpEngineLike): () => void {
    const existing = connections.get(engine);
    if (existing) {
      return existing.disconnect;
    }

    /** The last jump of any kind that started, until it ends */
    let jumpId: number | undefined;
    let capture: IFlipCapture | undefined;
    let running: IRunningFlip | undefined;
    let removeFrameHandler: (() => void) | undefined;
    let connected = true;

    function finishFlip(): void {
      const flip = running;
      running = undefined;
      flip?.finish();
    }

    function cancelFrame(): void {
      const remove = removeFrameHandler;
      removeFrameHandler = undefined;
      remove?.();
    }

    /** The first frame after the last jump: use the picture, or drop it */
    function onFrame(): void {
      const held = capture;
      // cleared first, so a Flip that throws leaves nothing behind
      capture = undefined;
      cancelFrame();
      if (!held?.completed) {
        return;
      }
      const targets = query(engine.engineRoot, selector);
      if (targets.length > 0) {
        running = start(held.picture, {...vars, targets}, () => {
          running = undefined;
        });
      }
    }

    function onJumpStart(jump: IJumpLike): void {
      jumpId = jump.id;
      if (!kinds.includes(jump.kind)) {
        return;
      }
      if (capture) {
        // No frame was delivered since the picture was taken, so it still is
        // what was on screen before the first of these jumps. Its frame, if
        // one is waiting, waits for this jump.
        capture.lastId = jump.id;
        capture.completed = false;
        cancelFrame();
        return;
      }
      // the next picture starts from the layout the running flip leads to
      finishFlip();
      const elements = query(engine.engineRoot, selector);
      if (elements.length > 0) {
        capture = {
          picture: takePicture(Flip, elements),
          lastId: jump.id,
          completed: false,
        };
      }
    }

    function onJumpEnd(jump: IJumpLike, completed: boolean): void {
      if (jump.id === jumpId) {
        jumpId = undefined;
      }
      // A jump that was superseded may end after the jump that superseded it
      // has started: only the last one decides.
      if (!capture || jump.id !== capture.lastId) {
        return;
      }
      capture.completed = completed;
      if (!removeFrameHandler) {
        // Never keyed on the cause of the frame: whatever frame comes first
        // after the jump shows the new layout.
        removeFrameHandler = engine.onFrame(onFrame, {phase: 'overlay'});
        engine.requestFrame();
      }
    }

    function disconnect(): void {
      if (!connected) {
        return;
      }
      connected = false;
      connections.delete(engine);
      for (const remove of removeListeners) {
        remove();
      }
      cancelFrame();
      capture = undefined;
      finishFlip();
    }

    const removeListeners = [
      engine.on('jumpStart', onJumpStart),
      engine.on('jumpEnd', onJumpEnd),
      engine.on('destroyed', disconnect),
    ];
    connections.set(engine, {
      disconnect,
      isJumping(element) {
        // the picture is held until the frame that starts the flip
        return (
          (jumpId !== undefined || capture !== undefined) &&
          Array.from(engine.engineRoot).some(root => root.contains(element))
        );
      },
    });
    return disconnect;
  }

  /** For every `flipState` in operation data, where its elements came from */
  const origins = new WeakMap<object, IFlipOrigin>();
  /** The flips of `playFlip` that still run, per engine services */
  const played = new WeakMap<object, Set<IRunningFlip>>();

  function isJumping(elements: ArrayLike<Element>): boolean {
    return Array.from(connections.values()).some(connection =>
      Array.from(elements).some(element => connection.isJumping(element))
    );
  }

  /** The flips of one engine; they are finished when it is destroyed */
  function getPlayed({services}: IFlipOperationScopeLike): Set<IRunningFlip> {
    const existing = played.get(services);
    if (existing) {
      return existing;
    }
    const flips = new Set<IRunningFlip>();
    services.onDispose(() => flips.forEach(flip => flip.finish()));
    played.set(services, flips);
    return flips;
  }

  const operations: TFlipOperations = {
    captureFlipState(operationData) {
      const roots: ArrayLike<Element> | undefined =
        operationData.selectedElement;
      const flipSelector: string = operationData.selector ?? '[data-flip-id]';
      delete operationData.selector;
      if (!roots) {
        throw new Error(
          'captureFlipState: there is no selectedElement. Run an operation such as selectElement first.'
        );
      }

      operationData.flipState = null;
      const elements = isJumping(roots) ? [] : query(roots, flipSelector);
      if (elements.length > 0) {
        const picture = takePicture(Flip, elements);
        origins.set(picture.state, {picture, roots, selector: flipSelector});
        operationData.flipState = picture.state;
      }
      return operationData;
    },

    playFlip(operationData) {
      const {flipState, duration, ease} = operationData;
      delete operationData.flipState;
      delete operationData.duration;
      delete operationData.ease;
      if (!flipState) {
        return operationData;
      }

      const origin = origins.get(flipState);
      if (!origin) {
        throw new Error(
          'playFlip: flipState was not made by the captureFlipState operation of the same recipe object.'
        );
      }
      const targets = query(origin.roots, origin.selector);
      if (targets.length > 0) {
        const flips = getPlayed(this);
        const flipVars = {
          ...vars,
          ...(duration !== undefined && {duration}),
          ...(ease !== undefined && {ease}),
          targets,
        };
        const flip = start(origin.picture, flipVars, () => flips.delete(flip));
        flips.add(flip);
      }
      return operationData;
    },
  };

  return {
    connect,
    finish: () => runningFlips.forEach(flip => flip.finish()),
    operations,
  };
}
