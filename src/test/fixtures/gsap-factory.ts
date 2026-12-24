import type {ITweenLayer} from '@util/gsap/tween-registry.ts';
import {vi} from 'vitest';
import type {IJumpEngineLike, IJumpLike} from '@/recipes/gsap/flip-jumps.ts';

/**
 * A tween layer that records what the tween registry asks of it, see
 * {@link createRecordingTweenLayer}.
 */
export interface IRecordingTweenLayer extends ITweenLayer {
  render: ReturnType<typeof vi.fn<ITweenLayer['render']>>;
  revert: ReturnType<typeof vi.fn<ITweenLayer['revert']>>;
  /** The times `render` was called with, in call order */
  readonly times: number[];
  /** Whether `revert` was called */
  readonly reverted: boolean;
}

/**
 * Creates a tween layer without GSAP for specs of the tween registry
 * (`src/util/gsap/tween-registry.ts`). `render` and `revert` are `vi.fn()`
 * mocks; `times` lists the times `render` received and `reverted` says whether
 * `revert` was called. Like a real layer, it does not check that `render` is
 * left alone after `revert`: assert that on `times`.
 *
 * To make a call fail, replace the implementation:
 * `layer.render.mockImplementation(() => { throw new Error('boom'); })`. Such
 * a call is not added to `times`.
 *
 * @returns The layer, never rendered and not reverted
 */
export function createRecordingTweenLayer(): IRecordingTweenLayer {
  const times: number[] = [];
  let reverted = false;
  return {
    times,
    get reverted() {
      return reverted;
    },
    render: vi.fn<ITweenLayer['render']>(time => {
      times.push(time);
    }),
    revert: vi.fn<ITweenLayer['revert']>(() => {
      reverted = true;
    }),
  };
}

/**
 * What the fake Flip saw of one element at the moment of a call, see
 * {@link createFakeFlip}.
 */
export interface IFakeFlipElement {
  /** The element itself; compare by identity */
  readonly element: Element;
  /** Its `data-flip-id` attribute at the call, `null` without one */
  readonly flipId: string | null;
  /** Its `class` attribute at the call */
  readonly className: string;
  /** Its inline style text at the call */
  readonly style: string;
  /** Its text at the call */
  readonly text: string;
  /** Its parent at the call */
  readonly parent: Element | null;
  /** Whether it was in a document at the call */
  readonly connected: boolean;
}

/** The state the fake `Flip.getState` returns */
export interface IFakeFlipState {
  /** The targets as they were when `getState` was called */
  readonly elements: readonly IFakeFlipElement[];
  /** The second argument of `getState` */
  readonly vars: unknown;
}

/** The animation the fake `Flip.from` returns */
export interface IFakeFlipAnimation {
  /** Records the call; `progress(1)` makes {@link finished} true */
  progress: ReturnType<typeof vi.fn<(value: number) => unknown>>;
  /** The `duration` of the vars, else 0.5 */
  duration: ReturnType<typeof vi.fn<() => number>>;
  /** Keeps a callback for `progress(1)`, which runs them in time order */
  call: ReturnType<
    typeof vi.fn<
      (callback: () => void, params?: unknown[], position?: number) => unknown
    >
  >;
  /** Records the call and makes {@link killed} true */
  kill: ReturnType<typeof vi.fn<() => unknown>>;
  /**
   * The `progress` and `kill` calls, in order, for example
   * `['progress(1)', 'kill()']`
   */
  readonly calls: readonly string[];
  /** Whether `progress(1)` was called */
  readonly finished: boolean;
  /** Whether `kill()` was called */
  readonly killed: boolean;
}

/** One call of the fake `Flip.from` */
export interface IFakeFlipRun {
  /** The state passed in, as `getState` returned it */
  readonly state: IFakeFlipState;
  /** The vars passed in */
  readonly vars: Record<string, unknown>;
  /**
   * The elements that would animate, as they were at the call: `vars.targets`
   * when given, else the elements of the state (as GSAP does, which then
   * animates the nodes of the old picture)
   */
  readonly targets: readonly IFakeFlipElement[];
  /** The animation that was returned */
  readonly animation: IFakeFlipAnimation;
}

/** A stand-in for GSAP's Flip plugin, see {@link createFakeFlip} */
export interface IFakeFlip {
  getState: ReturnType<
    typeof vi.fn<(targets: Element[], vars?: unknown) => IFakeFlipState>
  >;
  from: ReturnType<
    typeof vi.fn<
      (state: unknown, vars?: Record<string, unknown>) => IFakeFlipAnimation
    >
  >;
  /** Finishes and kills the unfinished runs that have one of the targets */
  killFlipsOf: ReturnType<typeof vi.fn<(targets: Element[]) => void>>;
  /** The states `getState` returned, in call order */
  readonly states: readonly IFakeFlipState[];
  /** The calls of `from`, in call order */
  readonly runs: readonly IFakeFlipRun[];
}

function snapshotElements(elements: Iterable<Element>): IFakeFlipElement[] {
  return Array.from(elements, element => ({
    element,
    flipId: element.getAttribute('data-flip-id'),
    className: element.getAttribute('class') ?? '',
    style: element.getAttribute('style') ?? '',
    text: element.textContent ?? '',
    parent: element.parentElement,
    connected: element.isConnected,
  }));
}

function createFakeFlipAnimation(length: number): IFakeFlipAnimation {
  const calls: string[] = [];
  const callbacks: Array<{position: number; callback: () => void}> = [];
  let finished = false;
  let killed = false;
  const animation: IFakeFlipAnimation = {
    calls,
    get finished() {
      return finished;
    },
    get killed() {
      return killed;
    },
    progress: vi.fn((value: number) => {
      calls.push(`progress(${value})`);
      const ends = value >= 1 && !finished;
      finished = value >= 1;
      if (ends) {
        [...callbacks]
          .sort((a, b) => a.position - b.position)
          .forEach(({callback}) => callback());
      }
      return animation;
    }),
    duration: vi.fn(() => length),
    call: vi.fn((callback, _params, position = length) => {
      callbacks.push({position, callback});
      return animation;
    }),
    kill: vi.fn(() => {
      calls.push('kill()');
      killed = true;
      return animation;
    }),
  };
  return animation;
}

/**
 * Creates a stand-in for GSAP's Flip plugin, which needs layout and so does
 * nothing useful under jsdom. It measures and animates nothing: `getState`
 * and `from` are `vi.fn()` mocks that record what the elements looked like at
 * the moment of each call (class, inline style, text, parent, connected), so
 * a spec can tell which DOM a caller measured.
 *
 * `from` returns a fake animation that records `progress` and `kill`. It
 * never completes by itself: it counts as running until the code under test
 * finishes it.
 *
 * To make a call fail, replace the implementation:
 * `flip.getState.mockImplementationOnce(() => { throw new Error('boom'); })`.
 * Such a call is not added to `states` or `runs`.
 *
 * It writes no styles either: `flip-inline-styles.spec.ts` runs the recipe with
 * the real Flip for those. Whether real flips look right is for the browser
 * checklist (`specs/010-gsap-integration/browser-checklist.md`).
 *
 * @returns The fake, with nothing recorded
 */
export function createFakeFlip(): IFakeFlip {
  const states: IFakeFlipState[] = [];
  const runs: IFakeFlipRun[] = [];
  return {
    states,
    runs,
    getState: vi.fn((targets: Element[], vars?: unknown) => {
      const state: IFakeFlipState = {elements: snapshotElements(targets), vars};
      states.push(state);
      return state;
    }),
    from: vi.fn((state: unknown, vars: Record<string, unknown> = {}) => {
      const fakeState = state as IFakeFlipState;
      const animation = createFakeFlipAnimation(
        typeof vars.duration === 'number' ? vars.duration : 0.5
      );
      const targets = Array.isArray(vars.targets)
        ? snapshotElements(vars.targets as Element[])
        : snapshotElements(fakeState.elements.map(entry => entry.element));
      runs.push({state: fakeState, vars, targets, animation});
      return animation;
    }),
    killFlipsOf: vi.fn((targets: Element[]) => {
      for (const {animation, targets: flipped} of runs) {
        if (
          !animation.finished &&
          flipped.some(({element}) => targets.includes(element))
        ) {
          animation.progress(1);
          animation.kill();
        }
      }
    }),
  };
}

/** An engine stand-in for the Flip recipe, see {@link createStubJumpEngine} */
export interface IStubJumpEngine {
  /** What the recipe's `connect` receives; `requestFrame` is a mock */
  readonly engine: IJumpEngineLike;
  /** Emits `jumpStart` (kind `'navigate'` by default) and returns the jump */
  start(kind?: IJumpLike['kind']): IJumpLike;
  /** Emits `jumpEnd`, with `completed` true by default */
  end(jump: IJumpLike, completed?: boolean): void;
  /** The jump of the last `start`, also when a listener threw */
  last(): IJumpLike | undefined;
  /** Emits `destroyed` */
  destroy(): void;
  /** Delivers one frame to the subscribed handlers */
  frame(): void;
  /** The number of event listeners still in place */
  listenerCount(): number;
  /** The number of frame handlers still in place */
  frameHandlerCount(): number;
}

/**
 * Creates the smallest engine the Flip recipe
 * (`src/recipes/gsap/flip-jumps.ts`) accepts, driven by the spec. It emits
 * what it is told to, in any order, and delivers frames also during a jump,
 * which a real engine does not do.
 *
 * @param roots - The elements of `engineRoot`
 * @returns The engine and the functions that drive it
 */
export function createStubJumpEngine(roots: Element[]): IStubJumpEngine {
  const handlers = {
    jumpStart: new Set<(jump: IJumpLike) => void>(),
    jumpEnd: new Set<(jump: IJumpLike, completed: boolean) => void>(),
    destroyed: new Set<() => void>(),
  };
  const frameHandlers = new Set<() => void>();
  let nextId = 1;
  let last: IJumpLike | undefined;
  return {
    engine: {
      on(event: keyof typeof handlers, handler: any) {
        handlers[event].add(handler);
        return () => {
          handlers[event].delete(handler);
        };
      },
      onFrame(handler) {
        frameHandlers.add(handler);
        return () => {
          frameHandlers.delete(handler);
        };
      },
      requestFrame: vi.fn(),
      engineRoot: roots,
    },
    start(kind = 'navigate') {
      const jump: IJumpLike = Object.freeze({id: nextId++, kind});
      last = jump;
      [...handlers.jumpStart].forEach(handler => handler(jump));
      return jump;
    },
    end(jump, completed = true) {
      [...handlers.jumpEnd].forEach(handler => handler(jump, completed));
    },
    last: () => last,
    destroy() {
      [...handlers.destroyed].forEach(handler => handler());
    },
    frame() {
      [...frameHandlers].forEach(handler => handler());
    },
    listenerCount: () =>
      handlers.jumpStart.size + handlers.jumpEnd.size + handlers.destroyed.size,
    frameHandlerCount: () => frameHandlers.size,
  };
}
