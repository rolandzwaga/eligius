import {getActionProgress} from '@action/action-progress.ts';
import type {ITimelineAction} from '@action/types.ts';
import type {
  IFrameInfo,
  IFrameSubscriptionOptions,
  IParameterBindingInput,
  IParameterRegistry,
  IParameterTarget,
  TFrameHandler,
  TParameterValue,
} from '@/types.ts';
import {easings, interpolateValue} from './easing.ts';
import {findClosestNames, formatDidYouMean} from './find-closest-names.ts';

/**
 * What a {@link ParameterRegistry} needs from its engine.
 */
export interface IParameterRegistryOptions {
  /**
   * Subscribes to the engine's display frames.
   *
   * @param handler - Called once per delivered frame
   * @param options - Phase and change filter
   * @returns A function that removes the handler
   */
  onFrame(
    handler: TFrameHandler,
    options?: IFrameSubscriptionOptions
  ): () => void;
  /**
   * Requests one frame while nothing plays. While playing, the next frame
   * comes anyway and is delivered to `onlyOnChange` subscribers also when
   * the position did not move.
   */
  requestFrame(): void;
  /**
   * The URI of the active timeline.
   */
  getTimelineUri(): string;
}

/**
 * The bindings of one (target, parameter) pair share a slot. Per frame only
 * the last-registered active binding of a slot writes; `stamp` records the
 * frame in which a binding claimed the slot, and `released` the frame in
 * which a later-registered binding of the slot was released, so the checks
 * allocate nothing.
 */
interface IBindingSlot {
  readonly key: string;
  count: number;
  stamp: number;
  released: number;
  /**
   * True after a `set()` on this parameter, until a frame moves the position
   * or a binding of the slot writes: the set value is kept meanwhile.
   */
  held: boolean;
}

interface IBinding {
  readonly target: string;
  readonly parameter: string;
  readonly from: number | readonly number[];
  readonly to: number | readonly number[];
  readonly ease: (t: number) => number;
  readonly action: ITimelineAction;
  readonly runId: number;
  /**
   * The URI of the timeline the binding belongs to: the action's own
   * timeline, else the timeline that was current when the binding was made.
   */
  readonly uri: string;
  readonly slot: IBindingSlot;
  /** Reused for every array value of this binding. */
  readonly buffer: number[] | undefined;
  /** True until the binding wrote its first value. */
  fresh: boolean;
  /**
   * True when a `set()` on the parameter came after the binding's run was
   * over: that value is the newer one, so the release writes nothing.
   */
  superseded: boolean;
  removed: boolean;
}

const noop = () => {};

/**
 * The per-engine registry of parameter targets and animated parameter
 * bindings; see {@link IParameterRegistry} for the contract.
 *
 * Internal: not exported from the package. It imports no DOM library.
 *
 * The registry subscribes to frames (phase `update`) only while it holds
 * bindings. Per frame:
 *
 * 1. A binding whose action is no longer active, has started another run
 *    (`action.runId !== binding.runId`), or whose timeline is not the
 *    frame's timeline, is released.
 * 2. Walking the active bindings from the last registered to the first, the
 *    first one of each (target, parameter) claims it. It is evaluated when
 *    the binding has not written yet, or, unless a `set()` holds the
 *    parameter (see below), when the frame is not a plain `frame`, its
 *    position changed, or a later binding of the same parameter was released
 *    in this frame: action progress, then easing, then interpolation into the
 *    binding's reused buffer. The others are skipped.
 * 3. Then each released binding is dropped. When its frame belongs to the
 *    binding's timeline, no active binding claimed its parameter, no
 *    `set()` holds it and no `set()` came after its run was over, it first
 *    writes the value for the frame's position once (the newest released
 *    binding of a parameter wins).
 *
 * A `set()` on an animated parameter holds it: the set value is kept until
 * a frame moves the position (`positionDelta` not 0, or a jump), or a new
 * binding of the parameter writes its first value. The frame that `set()`
 * itself requests therefore does not undo it, whether the engine is paused
 * or plays at rest.
 *
 * A `set()` that comes after the run of a binding is over, and before the
 * frame that releases it, wins for good: the `setParameter` of an action that
 * starts where a ramp ends, or in the ramp's own end operations. The engine
 * makes the ended actions inactive before it starts others, so the order of
 * the calls tells the two cases apart. The positions do not: a display frame
 * lies a little past the tick that dispatched the actions.
 *
 * 4. An active binding whose target is not registered waits (logged once per
 *    target name); a released one is dropped without a write. A parameter the target's `parameterNames` does not list, or a
 *    `setParameter` that throws, drops the binding with one `console.error`;
 *    the frame handler itself never throws.
 *
 * A steady frame allocates nothing.
 */
export class ParameterRegistry implements IParameterRegistry {
  private readonly _targets = new Map<string, IParameterTarget>();
  private readonly _slots = new Map<string, IBindingSlot>();
  /** Target names whose absence was logged since they were last registered. */
  private readonly _missingLogged = new Set<string>();
  private _bindings: IBinding[] = [];
  /** The bindings released in the current frame; reused every frame. */
  private readonly _released: IBinding[] = [];
  private _unsubscribe: (() => void) | undefined;
  /** Whether the last frame received was playing. */
  private _playing = false;
  private _stamp = 0;
  private _inFrame = false;
  private _pendingRemoval = false;
  private _disposed = false;
  private readonly _handleFrame = (frame: IFrameInfo): void =>
    this._runFrame(frame);

  /**
   * @param _options - The engine's frames and active timeline
   */
  constructor(private readonly _options: IParameterRegistryOptions) {}

  /**
   * The number of bindings the registry holds.
   */
  get bindingCount(): number {
    let count = 0;
    for (const binding of this._bindings) {
      if (!binding.removed) {
        count++;
      }
    }
    return count;
  }

  /**
   * {@inheritDoc IParameterRegistry.register}
   *
   * While the engine is paused, registering a target that a binding waits
   * for requests a frame, so the binding's value is applied.
   */
  register(name: string, target: IParameterTarget): () => void {
    if (this._disposed) {
      return noop;
    }
    if (typeof target?.setParameter !== 'function') {
      throw new Error(`Parameter target '${name}' has no setParameter method.`);
    }
    if (this._targets.has(name)) {
      throw new Error(
        `A parameter target named '${name}' is already registered. Use a unique target name.`
      );
    }
    this._targets.set(name, target);
    this._missingLogged.delete(name);
    if (
      this._unsubscribe !== undefined &&
      !this._playing &&
      this._bindings.some(
        binding => !binding.removed && binding.target === name
      )
    ) {
      this._options.requestFrame();
    }

    let registered = true;
    return () => {
      if (!registered) {
        return;
      }
      registered = false;
      if (this._targets.get(name) === target) {
        this._targets.delete(name);
      }
    };
  }

  /** {@inheritDoc IParameterRegistry.find} */
  find(name: string): IParameterTarget | undefined {
    return this._targets.get(name);
  }

  /**
   * {@inheritDoc IParameterRegistry.set}
   *
   * After the target accepted the value, a frame is requested so the change
   * is drawn also while nothing plays or the position does not move. A write
   * from inside the registry's own frame (a target that forwards a binding's
   * value to another target) requests none, so frames never loop.
   *
   * A write to a parameter that an active binding animates holds it: the
   * binding does not overwrite the value until the position next moves. A
   * binding whose run is already over never overwrites it.
   */
  set(target: string, parameter: string, value: TParameterValue): void {
    const found = this._targets.get(target);
    if (!found) {
      const suggestion = formatDidYouMean(
        findClosestNames(target, [...this._targets.keys()])
      );
      throw new Error(
        `Unknown parameter target '${target}'. ${
          suggestion ||
          'Check that a controller or the host registered a target under this name.'
        }`
      );
    }
    const problem = getParameterProblem(found, target, parameter);
    if (problem) {
      throw new Error(problem);
    }
    found.setParameter(parameter, value);
    if (!this._inFrame) {
      const slot = this._slots.get(`${target}\u0000${parameter}`);
      if (slot) {
        slot.held = true;
        for (const binding of this._bindings) {
          if (binding.slot === slot && isRunOver(binding)) {
            binding.superseded = true;
          }
        }
      }
      this._options.requestFrame();
    }
  }

  /**
   * {@inheritDoc IParameterRegistry.bind}
   *
   * The first binding subscribes to frames, which delivers a frame of its
   * own. Later bindings request a frame unless the frames are playing.
   */
  bind(binding: IParameterBindingInput): () => void {
    if (this._disposed) {
      return noop;
    }
    const {target, parameter, from, to, easing, action, runId} = binding;
    if (!Object.hasOwn(easings, easing)) {
      const suggestion = formatDidYouMean(
        findClosestNames(String(easing), Object.keys(easings))
      );
      throw new Error(
        `Unknown easing '${easing}' for parameter '${parameter}' of target '${target}'. ${
          suggestion || `Use one of ${Object.keys(easings).join(', ')}.`
        }`
      );
    }
    const isArray = checkRamp(from, to, target, parameter);

    const subscribing = this._unsubscribe === undefined;
    if (subscribing) {
      // first, so a throwing onFrame leaves no binding behind
      this._unsubscribe = this._options.onFrame(this._handleFrame, {
        phase: 'update',
      });
      this._playing = false;
    }

    const key = `${target}\u0000${parameter}`;
    let slot = this._slots.get(key);
    if (!slot) {
      slot = {key, count: 0, stamp: 0, released: 0, held: false};
      this._slots.set(key, slot);
    }
    slot.count++;

    const record: IBinding = {
      target,
      parameter,
      from: isArray ? [...(from as readonly number[])] : from,
      to: isArray ? [...(to as readonly number[])] : to,
      ease: easings[easing],
      action,
      runId,
      uri: action.timelineUri ?? this._options.getTimelineUri(),
      slot,
      buffer: isArray ? [] : undefined,
      fresh: true,
      superseded: false,
      removed: false,
    };
    this._bindings.push(record);

    if (!subscribing && !this._playing) {
      this._options.requestFrame();
    }
    return () => this._removeBinding(record);
  }

  /**
   * Drops every binding and target without writing and unsubscribes from
   * frames. Afterwards `register` and `bind` do nothing and return a remover
   * that does nothing.
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    for (const binding of this._bindings) {
      binding.removed = true;
    }
    this._bindings = [];
    this._slots.clear();
    this._targets.clear();
    this._missingLogged.clear();
    this._stopFrames();
  }

  private _runFrame(frame: IFrameInfo): void {
    if (this._disposed) {
      return;
    }
    this._playing = frame.playing;
    const stamp = ++this._stamp;
    const changed = frame.cause !== 'frame' || frame.positionDelta !== 0;
    const moved = frame.jump || frame.positionDelta !== 0;
    const bindings = this._bindings;
    const released = this._released;
    this._inFrame = true;
    try {
      // Last registered first. The first active binding of a slot claims it,
      // whether or not it writes, so no earlier or released binding
      // overwrites its value in this frame. Release writes wait until every
      // active binding has had its turn.
      for (let i = bindings.length - 1; i >= 0; i--) {
        const binding = bindings[i];
        if (binding.removed) {
          continue;
        }
        const slot = binding.slot;
        if (isReleased(binding, frame)) {
          // an earlier active binding of this slot takes over the parameter
          // from this one, so it has to write in this frame
          slot.released = stamp;
          released.push(binding);
          continue;
        }
        if (slot.stamp === stamp) {
          // a later binding of the same parameter claimed this frame
          binding.fresh = false;
          continue;
        }
        slot.stamp = stamp;
        if (moved) {
          slot.held = false;
        }
        if (
          binding.fresh ||
          (!slot.held && (changed || slot.released === stamp))
        ) {
          slot.held = false;
          this._write(binding, frame);
        }
      }
      // Released bindings, last registered first: write the value for this
      // frame's position when nothing active drives the parameter. A
      // released binding never waits for its target: when the target is
      // gone (unregistered before this frame) it is dropped without a write
      // and without the "registered yet" warning.
      for (let i = 0; i < released.length; i++) {
        const binding = released[i];
        if (
          !binding.removed &&
          !binding.superseded &&
          frame.timelineUri === binding.uri &&
          this._targets.has(binding.target) &&
          binding.slot.stamp !== stamp &&
          (moved || !binding.slot.held)
        ) {
          binding.slot.stamp = stamp;
          this._write(binding, frame);
        }
        this._removeBinding(binding);
      }
    } finally {
      released.length = 0;
      this._inFrame = false;
      if (this._pendingRemoval) {
        this._pendingRemoval = false;
        this._compact();
      }
    }
  }

  private _write(binding: IBinding, frame: IFrameInfo): void {
    const target = this._targets.get(binding.target);
    if (!target) {
      if (!this._missingLogged.has(binding.target)) {
        this._missingLogged.add(binding.target);
        console.warn(
          `ParameterRegistry: no parameter target named '${binding.target}' is registered yet; its animated parameters are applied once it is.`
        );
      }
      return;
    }
    const problem = getParameterProblem(
      target,
      binding.target,
      binding.parameter
    );
    if (problem) {
      console.error(
        `ParameterRegistry: ${problem} The animated parameter was removed.`
      );
      this._removeBinding(binding);
      return;
    }
    const progress = getActionProgress(
      binding.action.duration,
      frame.position,
      frame.duration
    );
    const value = interpolateValue(
      binding.from,
      binding.to,
      binding.ease(progress),
      binding.buffer
    );
    binding.fresh = false;
    try {
      target.setParameter(binding.parameter, value);
    } catch (error) {
      console.error(
        `ParameterRegistry: target '${binding.target}' threw while setting parameter '${binding.parameter}'. The animated parameter was removed.`,
        error
      );
      this._removeBinding(binding);
    }
  }

  private _removeBinding(binding: IBinding): void {
    if (binding.removed) {
      return;
    }
    binding.removed = true;
    const slot = binding.slot;
    slot.count--;
    if (slot.count === 0 && this._slots.get(slot.key) === slot) {
      this._slots.delete(slot.key);
    }
    if (this._inFrame) {
      this._pendingRemoval = true;
      return;
    }
    this._compact();
  }

  /**
   * Removes the dropped bindings in place, and stops the frames after the
   * last binding.
   */
  private _compact(): void {
    const bindings = this._bindings;
    let kept = 0;
    for (let i = 0; i < bindings.length; i++) {
      const binding = bindings[i];
      if (!binding.removed) {
        bindings[kept++] = binding;
      }
    }
    bindings.length = kept;
    if (kept === 0) {
      this._stopFrames();
    }
  }

  private _stopFrames(): void {
    const unsubscribe = this._unsubscribe;
    if (unsubscribe) {
      this._unsubscribe = undefined;
      this._playing = false;
      unsubscribe();
    }
  }
}

/**
 * @returns True when the binding's action ended or started another run
 */
function isRunOver({action, runId}: IBinding): boolean {
  return action.runId !== runId || !action.active;
}

/**
 * @returns True when the binding's run is over or the frame belongs to
 * another timeline than the binding
 */
function isReleased(binding: IBinding, frame: IFrameInfo): boolean {
  return isRunOver(binding) || frame.timelineUri !== binding.uri;
}

/**
 * @returns An error message when `target` lists its parameter names and
 * `parameter` is not one of them, else `undefined`
 */
function getParameterProblem(
  target: IParameterTarget,
  targetName: string,
  parameter: string
): string | undefined {
  const names = target.parameterNames;
  if (!names || names.includes(parameter)) {
    return undefined;
  }
  if (names.length === 0) {
    return `Parameter target '${targetName}' has no parameters.`;
  }
  const suggestion = formatDidYouMean(findClosestNames(parameter, names));
  return `Parameter target '${targetName}' has no parameter '${parameter}'. ${
    suggestion || `Its parameters are ${names.map(n => `'${n}'`).join(', ')}.`
  }`;
}

/**
 * Checks that `from` and `to` are both numbers or both number arrays of the
 * same length.
 *
 * @returns True for arrays
 * @throws Error naming the target and parameter otherwise
 */
function checkRamp(
  from: unknown,
  to: unknown,
  target: string,
  parameter: string
): boolean {
  if (typeof from === 'number' && typeof to === 'number') {
    return false;
  }
  if (isNumberArray(from) && isNumberArray(to)) {
    if (from.length !== to.length) {
      throw new Error(
        `The from and to values of parameter '${parameter}' of target '${target}' must have the same length (got ${from.length} and ${to.length}).`
      );
    }
    return true;
  }
  throw new Error(
    `The from and to values of parameter '${parameter}' of target '${target}' must both be numbers or number arrays of the same length.`
  );
}

function isNumberArray(value: unknown): value is readonly number[] {
  return (
    Array.isArray(value) && value.every(element => typeof element === 'number')
  );
}
