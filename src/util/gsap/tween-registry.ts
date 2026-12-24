import type {ITimelineAction} from '@action/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {IFrameInfo} from '@/types.ts';

// Type imports only: this module knows nothing about gsap. What a layer does
// with its time is up to whoever builds it (`tween-layer.ts`).

/**
 * Something that shows a tween at a given time, such as a paused GSAP
 * timeline inside a context.
 */
export interface ITweenLayer {
  /**
   * Shows the state at `time`, whatever was shown before: forwards, backwards
   * and twice in a row with the same time.
   *
   * @param time - Seconds since the start of the action, never below 0 and
   * never past the action's length
   */
  render(time: number): void;
  /**
   * Gives the elements the styles they had before the layer was built and
   * releases everything the layer holds. `render` is not called afterwards.
   */
  revert(): void;
}

/**
 * The properties of one element that a binding writes. The registry builds
 * only one of two bindings whose claims meet, see {@link TweenRegistry}.
 */
export interface ITweenClaim {
  /** The element whose properties are written */
  element: Element;
  /** True when elements inside `element` are written as well */
  subtree: boolean;
  /**
   * The property groups (see `getTweenPropertyGroups` in `tween-vars.ts`), or
   * `'all'` when they are not known
   */
  properties: ReadonlySet<string> | 'all';
}

/** The operations that bind layers */
export type TGsapOperationName = 'tween' | 'runChoreography';

/**
 * A tween or choreography that belongs to one run of a timeline action.
 */
export interface ITweenBinding {
  /** The operation that binds the layer, for messages */
  operationName: TGsapOperationName;
  /** The action whose position range the tween follows */
  action: ITimelineAction;
  /** The run of `action` the tween belongs to: `runId` of the operation scope */
  runId: number;
  /**
   * What the tween writes. Read once, when the binding is bound, to find the
   * bindings it conflicts with.
   */
  claims: readonly ITweenClaim[];
  /**
   * Creates the layer. Called only while the run is current, and again after
   * the layer was reverted to let a conflicting binding go first or because
   * the language changed, so it has no side effects besides the layer.
   *
   * @returns The layer, in its state at time 0
   * @throws When the layer cannot be built; the error goes to {@link onError}
   */
  build(): ITweenLayer;
  /**
   * Receives what `build`, `render` or `revert` threw, and one error for
   * every binding that goes before this one because both write the same
   * property of an element. Nothing is thrown into the caller of `bind`, the
   * frame clock or the ending action.
   *
   * @param error - The thrown error; a thrown value that is not an `Error` is
   * wrapped in one, with the value as its `cause`
   */
  onError(error: Error): void;
}

/**
 * What a {@link TweenRegistry} needs from the services of its engine.
 */
export type TTweenRegistryServices = Pick<
  IEngineServices,
  'getPosition' | 'onFrame' | 'requestFrame'
>;

interface ITweenRecord {
  readonly binding: ITweenBinding;
  /** The number of binds before this one: the last word on the priority */
  readonly order: number;
  /** The layer while the binding is built, undefined while it waits */
  layer: ITweenLayer | undefined;
  /** The number of builds before the one of `layer` */
  builtAt: number;
  /** The time `layer` shows: the last one it rendered; NaN without a layer */
  time: number;
  /** The held bindings this one conflicts with; undefined without any */
  conflicts: Set<ITweenRecord> | undefined;
  /** Removes the registry's cleanup from the run of the action */
  removeRunCleanup: () => void;
  removed: boolean;
}

/** What two bindings both write, see {@link findConflict} */
interface ITweenConflict {
  /** The shared property groups, as text for a message */
  properties: string;
  /** True when the two elements are not the same: one is inside the other */
  nested: boolean;
  /** True when one of the two writes everything inside its element */
  subtree: boolean;
}

/** A conflict that still has to be reported, see {@link report} */
interface IConflictReport {
  binding: ITweenBinding;
  error: Error;
}

const noop = () => {};

/**
 * Keeps the tweens of one engine in step with its position.
 *
 * Internal: not exported from the package. Use {@link getTweenRegistry}.
 *
 * A bound layer is rendered at `clamp(position - start, 0, length)`, where
 * `start` is the start of its action and `length` the action's length
 * (unlimited for an open-ended action):
 *
 * - once when it is built, at `services.getPosition()`, so the tween is right
 *   before any frame, also while the engine holds its frames. After a natural
 *   end that position is 0 while the frames rest at the end, so the registry
 *   asks for a frame, which an engine that does not play would not send;
 * - in the `update` phase of every frame that belongs to the action's
 *   timeline (an action without a `timelineUri` follows every timeline). A
 *   plain `'frame'` without a position delta is skipped by a layer that shows
 *   the frame's position already. The first frame after the registry
 *   subscribed can be such a frame, with a position past the source update
 *   the layer was built for, and that one is rendered.
 *
 * A layer is never reverted in a frame. A binding lives exactly as long as
 * the run of its action: the remover is a run cleanup, so `action.end()`
 * reverts the layer synchronously, before the end operations and without a
 * frame.
 *
 * **One writer per property.** Two bindings conflict when a claim of one and
 * a claim of the other meet on an element (the same element, or an element
 * inside the element of a claim with `subtree`) and share a property group
 * (`'all'` shares every group; a claim without groups shares none). Whether
 * two bindings conflict is decided once, when the second of them is bound,
 * and reported once, to the `onError` of the one with the lower priority.
 * Conflicting bindings are never built at the same time: the one with the
 * higher priority is built and the other waits without a layer. The priority
 * is the lower `action.duration.start`, then the action name, then the action
 * id (both compared as strings), then the earlier bind. So what is built
 * depends on which actions are active and never on the order in which they
 * were bound: playing into a position and seeking to it show the same. When a
 * binding is removed, the waiting ones that are free now are built and
 * rendered at `services.getPosition()`. A binding that conflicts with nothing
 * is never reverted or built again.
 *
 * The registry subscribes to frames only while it holds bindings. A steady
 * frame allocates nothing, and the frame handler never throws.
 */
export class TweenRegistry {
  private _records: ITweenRecord[] = [];
  private _unsubscribe: (() => void) | undefined;
  private _inFrame = false;
  private _pendingRemoval = false;
  private _disposed = false;
  private _bindCount = 0;
  private _buildCount = 0;
  private _settling = false;
  private _settleAgain = false;
  /** Set by {@link rebuild}, for the next frame */
  private _rebuildNeeded = false;
  private _unfollowLanguage: (() => void) | undefined;
  private readonly _handleFrame = (frame: IFrameInfo): void =>
    this._runFrame(frame);

  /**
   * @param _services - The position and the frames of the engine
   */
  constructor(private readonly _services: TTweenRegistryServices) {}

  /**
   * The number of bindings the registry holds, built or waiting.
   */
  get bindingCount(): number {
    let count = 0;
    for (const record of this._records) {
      if (!record.removed) {
        count++;
      }
    }
    return count;
  }

  /**
   * Builds the layer of `binding`, renders it for the current position and
   * keeps it in step with the frames until the run of its action ends.
   *
   * Nothing is built when the run is over (the action is not active, or it
   * has started another run) or the registry was disposed. A `build` or a
   * first `render` that throws is reported to `binding.onError` and nothing
   * is kept.
   *
   * When `binding` conflicts with a binding the registry holds (see the class
   * description), the conflict is reported and only the one with the higher
   * priority has a layer when `bind` returns: either `binding` waits, or the
   * layers it conflicts with were reverted first and wait.
   *
   * @param binding - The action, its run and how to build the layer
   * @returns A function that reverts the layer and forgets the binding;
   * calling it again does nothing. It runs by itself when the run ends
   * @throws What `services.getPosition()` throws, before anything is built,
   * and what `services.onFrame()` throws, after the layer was reverted
   */
  bind(binding: ITweenBinding): () => void {
    const {action, runId} = binding;
    if (this._disposed || !action.active || action.runId !== runId) {
      return noop;
    }
    // read before building, so a failure here leaves no layer behind
    const position = this._services.getPosition();

    const record: ITweenRecord = {
      binding,
      order: this._bindCount++,
      layer: undefined,
      builtAt: -1,
      time: Number.NaN,
      conflicts: undefined,
      removeRunCleanup: noop,
      removed: false,
    };
    const reports = this._connect(record);
    this._records.push(record);
    const remove = () => this._remove(record);
    if (reports !== undefined) {
      for (let i = 0; i < reports.length; i++) {
        report(reports[i].binding, reports[i].error);
      }
    }
    this._settle(position);
    if (record.removed) {
      // it could not be built, which was reported
      return remove;
    }

    record.removeRunCleanup = action.addRunCleanup(runId, remove);
    if (record.removed) {
      // building or rendering ended the run, so the cleanup ran at once
      return remove;
    }

    if (this._unsubscribe === undefined) {
      try {
        this._unsubscribe = this._services.onFrame(this._handleFrame, {
          phase: 'update',
        });
      } catch (error) {
        remove();
        throw error;
      }
    }
    return remove;
  }

  /**
   * Builds every layer again in the next frame, for when something that a
   * build measured has changed. All layers are reverted first, so each build
   * reads the authored styles, and nothing in between is painted. Asking again
   * before that frame changes nothing.
   */
  rebuild(): void {
    if (this._disposed || this._unsubscribe === undefined) {
      return;
    }
    this._rebuildNeeded = true;
    this._services.requestFrame();
  }

  /**
   * Rebuilds after every `language-change` on the eventbus, until this
   * registry is disposed. The labels listen to the same event, some of them
   * after this registry; by the next frame they all have their new text.
   *
   * @param eventbus - The eventbus of the engine; only the first call counts
   */
  followLanguage(eventbus: Pick<IEventbus, 'on'>): void {
    if (this._disposed || this._unfollowLanguage !== undefined) {
      return;
    }
    this._unfollowLanguage = eventbus.on('language-change', () =>
      this.rebuild()
    );
  }

  /**
   * Reverts every layer, the last built first, and unsubscribes from frames.
   * Afterwards `bind` builds nothing and returns a remover that does nothing.
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    const records = this._records;
    this._records = [];
    this._stopFrames();
    this._unfollowLanguage?.();
    this._unfollowLanguage = undefined;
    // In reverse: layers on one element recorded its styles one after another
    records.sort(compareLastBuiltFirst);
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      if (record.removed) {
        continue;
      }
      const layer = record.layer;
      this._detach(record);
      if (layer !== undefined) {
        revertLayer(record.binding, layer);
      }
    }
  }

  private _runFrame(frame: IFrameInfo): void {
    if (this._disposed) {
      return;
    }
    // A plain frame without a delta is only skipped by a layer that shows its
    // position: a layer is built for the position of the last source update,
    // and the first frame after a time without subscribers has no delta
    // whatever its position is
    const unchanged = frame.cause === 'frame' && frame.positionDelta === 0;
    const records = this._records;
    const position = frame.position;
    const uri = frame.timelineUri;
    this._inFrame = true;
    try {
      if (this._rebuildNeeded) {
        this._rebuildNeeded = false;
        this._rebuildLayers(position);
      }
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        const layer = record.layer;
        if (record.removed || layer === undefined) {
          continue;
        }
        const action = record.binding.action;
        const actionUri = action.timelineUri;
        if (actionUri !== undefined && actionUri !== uri) {
          continue;
        }
        const time = getLayerTime(action, position);
        if (unchanged && time === record.time) {
          continue;
        }
        record.time = time;
        try {
          layer.render(time);
        } catch (error) {
          this._drop(record, error);
        }
      }
    } finally {
      this._inFrame = false;
      if (this._pendingRemoval) {
        this._pendingRemoval = false;
        this._compact();
      }
    }
  }

  /**
   * Finds the held bindings that `record` conflicts with and links them both
   * ways.
   *
   * @returns One report per conflict, for the binding with the lower
   * priority; undefined without a conflict
   */
  private _connect(record: ITweenRecord): IConflictReport[] | undefined {
    const claims = record.binding.claims;
    if (claims.length === 0) {
      return undefined;
    }
    let reports: IConflictReport[] | undefined;
    const records = this._records;
    for (let i = 0; i < records.length; i++) {
      const other = records[i];
      if (other.removed) {
        continue;
      }
      const conflict = findConflict(claims, other.binding.claims);
      if (conflict === undefined) {
        continue;
      }
      (record.conflicts ??= new Set()).add(other);
      (other.conflicts ??= new Set()).add(record);
      const [winner, loser] =
        comparePriority(other, record) < 0 ? [other, record] : [record, other];
      (reports ??= []).push({
        binding: loser.binding,
        error: createConflictError(winner.binding, loser.binding, conflict),
      });
    }
    return reports;
  }

  /**
   * Takes `record` out of the conflicts of the other bindings.
   *
   * @returns Whether it conflicted with a held binding
   */
  private _disconnect(record: ITweenRecord): boolean {
    const conflicts = record.conflicts;
    if (conflicts === undefined) {
      return false;
    }
    record.conflicts = undefined;
    for (const other of conflicts) {
      const others = other.conflicts;
      if (others !== undefined) {
        others.delete(record);
        if (others.size === 0) {
          other.conflicts = undefined;
        }
      }
    }
    return true;
  }

  /**
   * Makes the built bindings those that the priorities ask for: reverts the
   * layers that have to give way, then builds the bindings that wait for
   * nothing. This is the only place where a layer is built.
   *
   * A call from inside a `build`, `render`, `revert` or `onError` that it
   * runs is not nested: the running call starts over once that returns.
   *
   * @param position - The engine position when the caller has read it
   */
  private _settle(position?: number): void {
    if (this._settling) {
      this._settleAgain = true;
      return;
    }
    this._settling = true;
    try {
      let known = position;
      do {
        this._settleAgain = false;
        this._settleOnce(known);
        // whatever asked for another round may have moved the engine
        known = undefined;
      } while (this._settleAgain && !this._disposed);
    } finally {
      this._settling = false;
      this._settleAgain = false;
    }
  }

  /**
   * One round of {@link _settle}. Returns early when something it called
   * changed the bindings, because its choice is out of date then.
   */
  private _settleOnce(position: number | undefined): void {
    // Only a binding that waits or has a conflict can change
    let open: ITweenRecord[] | undefined;
    const records = this._records;
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      if (
        !record.removed &&
        (record.layer === undefined || record.conflicts !== undefined)
      ) {
        (open ??= []).push(record);
      }
    }
    if (open === undefined) {
      return;
    }
    if (open.length === 1 && open[0].conflicts === undefined) {
      this._build(open[0], position);
      return;
    }

    // Highest priority first: a binding is chosen unless one that was chosen
    // before it conflicts with it
    open.sort(comparePriority);
    const chosen = new Set<ITweenRecord>();
    let losers: ITweenRecord[] | undefined;
    for (let i = 0; i < open.length; i++) {
      const record = open[i];
      if (!conflictsWithAny(record, chosen)) {
        chosen.add(record);
      } else if (record.layer !== undefined) {
        (losers ??= []).push(record);
      }
    }

    // Revert before building: two conflicting layers never exist together
    if (losers !== undefined) {
      losers.sort(compareLastBuiltFirst);
      for (let i = 0; i < losers.length; i++) {
        if (this._settleAgain || this._disposed) {
          return;
        }
        this._unbuild(losers[i]);
      }
    }
    for (let i = 0; i < open.length; i++) {
      if (this._settleAgain || this._disposed) {
        return;
      }
      const record = open[i];
      if (!record.removed && record.layer === undefined && chosen.has(record)) {
        this._build(record, position);
      }
    }
  }

  /**
   * Builds the layer of a waiting binding and renders it for the engine
   * position. A binding that cannot be built or rendered is dropped and
   * reported.
   *
   * @param known - The engine position when the caller has read it
   */
  private _build(record: ITweenRecord, known: number | undefined): void {
    const binding = record.binding;
    let position: number;
    let layer: ITweenLayer;
    try {
      position = known ?? this._services.getPosition();
      layer = binding.build();
    } catch (error) {
      this._drop(record, error);
      return;
    }
    if (record.removed) {
      // building ended the run or disposed the registry
      revertLayer(binding, layer);
      return;
    }
    record.layer = layer;
    record.builtAt = this._buildCount++;
    record.time = getLayerTime(binding.action, position);
    try {
      layer.render(record.time);
    } catch (error) {
      this._drop(record, error);
      return;
    }
    // Without a subscription, subscribing requests the frame
    if (this._unsubscribe !== undefined) {
      this._services.requestFrame();
    }
  }

  /**
   * Reverts the layer of a binding that has to give way. The binding stays,
   * and is built again when its turn comes.
   */
  private _unbuild(record: ITweenRecord): void {
    const layer = record.layer;
    if (record.removed || layer === undefined) {
      return;
    }
    record.layer = undefined;
    record.time = Number.NaN;
    revertLayer(record.binding, layer);
  }

  /**
   * Reverts the layer and forgets the binding. A throwing `revert` is
   * reported to the binding. The bindings that waited for this one are built.
   */
  private _rebuildLayers(position: number): void {
    const built = this._records.filter(({layer}) => layer !== undefined);
    // In reverse: layers on one element recorded its styles one after another
    built.sort(compareLastBuiltFirst);
    for (const record of built) {
      this._unbuild(record);
    }
    this._settle(position);
  }

  private _remove(record: ITweenRecord): void {
    if (record.removed) {
      return;
    }
    const layer = record.layer;
    const contested = this._detach(record);
    if (layer !== undefined) {
      revertLayer(record.binding, layer);
    }
    this._forget();
    // A binding that waited held nothing up, unless a round is choosing now
    if (contested && (layer !== undefined || this._settling)) {
      this._settle();
    }
  }

  /**
   * Forgets a binding that failed to build or render: its layer is reverted
   * and only the given error is reported. The bindings that waited for this
   * one are built.
   */
  private _drop(record: ITweenRecord, error: unknown): void {
    if (record.removed) {
      return;
    }
    const layer = record.layer;
    const contested = this._detach(record);
    if (layer !== undefined) {
      revertQuietly(layer);
    }
    this._forget();
    report(record.binding, error);
    if (contested) {
      this._settle();
    }
  }

  /**
   * Marks the record as removed, takes its cleanup off the action and takes
   * it out of the conflicts. Its layer is left to the caller, and the record
   * stays in the list until {@link _forget}.
   *
   * @returns Whether it conflicted with a held binding
   */
  private _detach(record: ITweenRecord): boolean {
    record.removed = true;
    record.layer = undefined;
    record.removeRunCleanup();
    return this._disconnect(record);
  }

  /**
   * Takes the removed records out of the list, after the current frame when
   * one is running.
   */
  private _forget(): void {
    if (this._inFrame) {
      this._pendingRemoval = true;
      return;
    }
    this._compact();
  }

  /**
   * Removes the dropped records in place, and stops the frames after the
   * last binding.
   */
  private _compact(): void {
    const records = this._records;
    let kept = 0;
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      if (!record.removed) {
        records[kept++] = record;
      }
    }
    records.length = kept;
    if (kept === 0) {
      this._stopFrames();
    }
  }

  private _stopFrames(): void {
    const unsubscribe = this._unsubscribe;
    if (unsubscribe) {
      this._unsubscribe = undefined;
      this._rebuildNeeded = false;
      unsubscribe();
    }
  }
}

const registries = new WeakMap<IEngineServices, TweenRegistry>();

/**
 * Returns the tween registry of an engine, creating it on the first call. The
 * registry is disposed together with the services (`services.onDispose`).
 *
 * Ask for the registry before waiting for anything: once the engine is
 * destroyed, its services refuse a new registration, while a registry that
 * already exists just ignores `bind`.
 *
 * @param services - The services of the engine: `this.services` in an
 * operation
 * @returns The one registry of these services
 * @throws When the services are disposed or unavailable and have no registry
 * yet (what `services.onDispose` throws)
 *
 * @example
 * ```ts
 * // in a start operation of a timeline action
 * getTweenRegistry(this.services).bind({
 *   operationName: 'tween',
 *   action,
 *   runId: this.runId ?? action.runId,
 *   claims: [{element, subtree: false, properties: new Set(['opacity'])}],
 *   build: () => createTweenLayer(gsap, settings),
 *   onError: error => console.error(error),
 * });
 * ```
 */
export function getTweenRegistry(services: IEngineServices): TweenRegistry {
  let registry = registries.get(services);
  if (!registry) {
    const created = new TweenRegistry(services);
    // first, so services that refuse it get no registry
    services.onDispose(() => created.dispose());
    registries.set(services, created);
    registry = created;
  }
  return registry;
}

/**
 * @returns The time a layer of `action` shows at `position`: the seconds
 * since the action start, at least 0 and at most the action's length. An
 * open-ended action (`end` below 0) has no upper limit.
 */
function getLayerTime(action: ITimelineAction, position: number): number {
  const duration = action.duration;
  const start = duration.start;
  const end = duration.end;
  const time = Math.max(position - start, 0);
  return end < 0 ? time : Math.min(time, end - start);
}

/**
 * Orders bindings by priority, the highest first: the lower action start,
 * then the action name, then the action id, then the earlier bind.
 */
function comparePriority(first: ITweenRecord, second: ITweenRecord): number {
  const one = first.binding.action;
  const other = second.binding.action;
  return (
    one.duration.start - other.duration.start ||
    compareText(one.name, other.name) ||
    compareText(one.id, other.id) ||
    first.order - second.order
  );
}

/**
 * Compares code units, so the order is the same in every locale.
 */
function compareText(first: string, second: string): number {
  return first < second ? -1 : first > second ? 1 : 0;
}

function compareLastBuiltFirst(
  first: ITweenRecord,
  second: ITweenRecord
): number {
  return second.builtAt - first.builtAt;
}

function conflictsWithAny(
  record: ITweenRecord,
  chosen: ReadonlySet<ITweenRecord>
): boolean {
  const conflicts = record.conflicts;
  if (conflicts !== undefined) {
    for (const other of conflicts) {
      if (chosen.has(other)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * @returns What the first pair of claims that meet on an element both write,
 * or undefined when no claim of `first` conflicts with a claim of `second`
 */
function findConflict(
  first: readonly ITweenClaim[],
  second: readonly ITweenClaim[]
): ITweenConflict | undefined {
  for (let i = 0; i < first.length; i++) {
    const one = first[i];
    for (let j = 0; j < second.length; j++) {
      const other = second[j];
      const nested = one.element !== other.element;
      if (
        nested &&
        !(one.subtree && one.element.contains(other.element)) &&
        !(other.subtree && other.element.contains(one.element))
      ) {
        continue;
      }
      const properties = describeSharedProperties(
        one.properties,
        other.properties
      );
      if (properties !== undefined) {
        return {properties, nested, subtree: one.subtree || other.subtree};
      }
    }
  }
  return undefined;
}

/**
 * @returns The property groups both claims write, quoted for a message, or
 * undefined when they share none. `'all'` shares every group of the other
 * claim, so nothing with a claim that has no groups.
 */
function describeSharedProperties(
  first: ITweenClaim['properties'],
  second: ITweenClaim['properties']
): string | undefined {
  if (first === 'all' && second === 'all') {
    return 'every property';
  }
  let shared = '';
  const listed = first === 'all' ? second : first;
  const other = first === 'all' ? first : second;
  if (listed !== 'all') {
    for (const property of listed) {
      if (other === 'all' || other.has(property)) {
        shared += `${shared === '' ? '' : ', '}'${property}'`;
      }
    }
  }
  return shared === '' ? undefined : shared;
}

/** What the author of an operation calls the thing it shows */
const LAYER_NAMES: Record<TGsapOperationName, [one: string, more: string]> = {
  tween: ['tween', 'tweens'],
  runChoreography: ['choreography', 'choreographies'],
};

/**
 * @returns The error that tells the author of `loser` why it waits and how to
 * show both
 */
function createConflictError(
  winner: ITweenBinding,
  loser: ITweenBinding,
  conflict: ITweenConflict
): Error {
  const where = conflict.nested
    ? 'two elements, one inside the other'
    : 'the same element';
  const what = `both write ${conflict.properties} of ${where}`;
  const first = winner.action.name;
  const second = loser.action.name;
  const alike = winner.operationName === loser.operationName;
  const [one, more] = LAYER_NAMES[winner.operationName];
  const [other] = LAYER_NAMES[loser.operationName];
  let who: string;
  if (winner.action === loser.action) {
    const pair = alike ? `two ${more}` : `the ${one} and the ${other}`;
    who = `${pair} of action '${first}' ${what}. The one that comes first is shown and the other one never is`;
  } else {
    const pair = alike
      ? `the ${more} of actions '${first}' and '${second}'`
      : `the ${one} of action '${first}' and the ${other} of action '${second}'`;
    who = `${pair} ${what}. The ${one} of '${first}' goes first (the earlier action start, then the name, then the id) and the ${other} of '${second}' is not shown while that one is`;
  }
  const advice = conflict.subtree
    ? 'animate everything inside the choreography, or select elements that are not inside one another'
    : 'make them one tween with keyframes, or give one of them a wrapper element';
  return new Error(
    `${loser.operationName}: ${who}, because only one ${alike ? one : 'tween or choreography'} at a time writes a property of an element. To show both: ${advice}.`
  );
}

/**
 * Passes `error` to the binding's `onError`. A handler that throws is logged,
 * so nothing is thrown into a frame or into an ending action.
 */
function report(binding: ITweenBinding, error: unknown): void {
  const reported =
    error instanceof Error ? error : new Error(String(error), {cause: error});
  try {
    binding.onError(reported);
  } catch (failure) {
    console.error(
      `TweenRegistry: the error handler of ${binding.operationName} in action '${binding.action.name}' threw an error`,
      failure,
      reported
    );
  }
}

/**
 * Reverts a layer that already failed; a second failure adds nothing.
 */
function revertQuietly(layer: ITweenLayer): void {
  try {
    layer.revert();
  } catch {
    // the failure that led here is the one that is reported
  }
}

/**
 * Reverts a layer; a failure goes to the binding's `onError`.
 */
function revertLayer(binding: ITweenBinding, layer: ITweenLayer): void {
  try {
    layer.revert();
  } catch (error) {
    report(binding, error);
  }
}
