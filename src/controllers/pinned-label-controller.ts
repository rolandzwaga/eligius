import {BaseController} from '@controllers/base-controller.ts';
import {LabelController} from '@controllers/label-controller.ts';
import type {
  IProjectedPoint,
  IProjectionTarget,
  TProjectionAnchor,
} from '@controllers/types.ts';
import type {IEventbus} from '@eventbus/types.ts';
import {describeKind} from '@importer/registration-shape.ts';
import {isProjectionTarget} from '@util/guards/is-projection-target.ts';
import type {IEngineServices} from '@/engine-services.ts';

export interface IPinnedLabelControllerOperationData {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * The `target` name of the CanvasController whose renderer projects the
   * anchor.
   * @required
   */
  target: string;
  /**
   * A world point passed unchanged to the renderer's `project`, for example
   * `[x, y, z]`, or the name of an anchor the renderer resolves, for example
   * `'ISS'`.
   * @required
   * @type=ParameterType:array|ParameterType:string
   */
  anchor: number[] | string;
  /**
   * Translation key of the label text. The text is translated, rendered
   * again after a `language-change` and sanitised, as `LabelController`
   * does it. Without it the element's content is left alone.
   * @type=ParameterType:labelId
   */
  translationKey?: string;
}

/** The inline styles the controller writes, restored on detach. */
const MANAGED_STYLES = [
  'position',
  'left',
  'top',
  'transform',
  'visibility',
] as const;

type TManagedStyle = (typeof MANAGED_STYLES)[number];

/**
 * Describes a rejected value without ever printing configured data, except
 * numbers, which say what is wrong with them.
 */
function describeValue(value: unknown): string {
  if (value === '') {
    return 'an empty string';
  }
  return typeof value === 'number' ? String(value) : describeKind(value);
}

/**
 * Returns why an anchor is invalid, or `null` when it is a non-empty array of
 * finite numbers or a non-empty string.
 */
function getAnchorProblem(anchor: unknown): string | null {
  if (typeof anchor === 'string') {
    return anchor.length > 0 ? null : 'an empty string';
  }
  if (!Array.isArray(anchor)) {
    return describeValue(anchor);
  }
  if (anchor.length === 0) {
    return 'an empty array';
  }
  const index = anchor.findIndex(item => !Number.isFinite(item));
  return index === -1
    ? null
    : `an array whose item ${index} is ${describeValue(anchor[index])}`;
}

/** Formats an anchor for a message: `ISS` or `[1, 2, 3]`. */
function formatAnchor(anchor: TProjectionAnchor): string {
  return typeof anchor === 'string' ? anchor : `[${anchor.join(', ')}]`;
}

/**
 * This controller pins the selected element, a DOM label, to a point of a
 * scene drawn by a `CanvasController`. The `target` property names the
 * CanvasController's `target`, whose renderer projects the anchor to a
 * position on the canvas; the label is moved there in every frame that
 * changed the projection, and hidden while the anchor is behind the camera,
 * off the canvas, or not known to the renderer.
 *
 * **Anchors.** `anchor` is either a world point, such as `[x, y, z]`, passed
 * unchanged to the renderer's `project`, or the name of an anchor the
 * renderer resolves itself, such as `'ISS'`. A named anchor may move: the
 * renderer projects its current position after every render, and the label
 * follows it.
 *
 * **Frames.** The label is placed in the `overlay` phase of the engine's
 * frames, after every render handler of the same frame. The target is looked
 * up by name in every frame, so a CanvasController attached again later is
 * picked up. The anchor is projected again only when the target or its
 * `projectionVersion` changed; CanvasController bumps that version after
 * every render, resize, visibility change, context loss and restore. A
 * missing target hides the label. A registered parameter target that cannot
 * project (not a CanvasController) hides it and warns once. An anchor the
 * renderer does not know hides the label and is reported once per attachment
 * through the eventbus's `reportError` (`console.warn` when there is none);
 * it is projected again on later versions, so an anchor the renderer learns
 * later shows the label. A `project` that throws hides the label and is
 * reported once per attachment (`console.error` when there is no
 * `reportError`). Positions are rounded to device pixels, and only
 * `transform` and `visibility` are written, each only when it changed;
 * nothing is read from the layout.
 *
 * **Placement.** While attached the label is `position: absolute` at
 * `left: 0` and `top: 0`, and is placed with a `transform` only, centred on
 * the projected point. Offsets from the anchor go in CSS margins. The label
 * must be a descendant of the CanvasController's element with no other
 * positioned element in between, because the label's `left`/`top` 0 and the
 * canvas share the padding box of that element. The label is hidden
 * (`visibility: hidden`) until a projection places it. Detaching restores
 * the element's inline `position`, `left`, `top`, `transform` and
 * `visibility`.
 *
 * **Text.** With `translationKey`, the label text is translated, rendered
 * again after a `language-change` and sanitised before insertion, exactly as
 * `LabelController` does it (which this controller uses internally, so it
 * needs no registration of its own). Without it the element's content is
 * left alone.
 *
 * @example
 * ```json
 * {
 *   "systemName": "selectElement",
 *   "operationData": {"selector": "#globe .iss-label"}
 * },
 * {
 *   "systemName": "getControllerInstance",
 *   "operationData": {"systemName": "PinnedLabelController"}
 * },
 * {
 *   "systemName": "addControllerToElement",
 *   "operationData": {"target": "globe", "anchor": "ISS", "translationKey": "labels.iss"}
 * }
 * ```
 */
export class PinnedLabelController extends BaseController<IPinnedLabelControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys = [
    'target',
    'anchor',
    'translationKey',
  ] as const satisfies readonly (keyof IPinnedLabelControllerOperationData)[];

  name = 'PinnedLabelController';

  /** The label element whose inline styles were changed, `null` when none were. */
  private _element: HTMLElement | null = null;
  private _previousStyles: Record<TManagedStyle, string> | null = null;
  /** Renders the translated text when `translationKey` is given. */
  private _label: LabelController | null = null;
  private _services: IEngineServices | null = null;
  private _eventbus: IEventbus | null = null;
  /** The projection target of the last projection, `null` when there is none. */
  private _lastTarget: IProjectionTarget | null = null;
  /** The `projectionVersion` of the last projection. */
  private _lastVersion = Number.NaN;
  /** Receives every projection; reused. */
  private readonly _point: IProjectedPoint = {x: 0, y: 0, visible: false};
  /** The visibility last written: `false` is hidden. */
  private _visible = false;
  /** The position last written to the transform, `NaN` before the first. */
  private _x = Number.NaN;
  private _y = Number.NaN;
  /** Once-per-attachment flags of the warnings and reports. */
  private _notProjectionWarned = false;
  private _outsideWarned = false;
  private _unknownAnchorReported = false;
  private _projectErrorReported = false;

  /**
   * Validates the operation data and stores a copy. An array anchor is
   * copied and frozen.
   *
   * @param operationData - The selected label element, the target name, the
   * anchor and the optional translation key
   * @throws Error when `target` is not a non-empty string, or `anchor` is
   * neither a non-empty array of finite numbers nor a non-empty string
   */
  init(operationData: IPinnedLabelControllerOperationData): void {
    const {target, anchor} = operationData;

    if (typeof target !== 'string' || target.length === 0) {
      throw new Error(
        `PinnedLabelController: target must be the non-empty target name of a CanvasController, got ${describeValue(target)}.`
      );
    }
    const anchorProblem = getAnchorProblem(anchor);
    if (anchorProblem !== null) {
      throw new Error(
        `PinnedLabelController: anchor must be a non-empty array of finite numbers, such as [x, y, z], or the non-empty name of an anchor the renderer resolves, got ${anchorProblem}.`
      );
    }

    this.operationData = {
      ...operationData,
      anchor: Array.isArray(anchor)
        ? (Object.freeze([...anchor]) as number[])
        : anchor,
    };
  }

  /**
   * Makes the label `position: absolute` at `left`/`top` 0 and hidden until
   * a projection places it, remembering the inline styles it replaces,
   * subscribes to the `overlay` phase of the engine's frames, and renders the
   * translated text when a `translationKey` is given.
   *
   * @param eventbus - The engine's eventbus, used for the translation and to
   * report projection problems
   * @param services - The engine's services: the frames, and the parameter
   * registry the target is looked up in
   * @throws Error when called before `init`, when no element is selected,
   * when the engine's frames are not available, or when the translation
   * request throws
   */
  attach(eventbus: IEventbus, services: IEngineServices): void {
    this.beginAttach(eventbus);

    const data = this.operationData;
    if (!data) {
      throw new Error('PinnedLabelController: attach called before init');
    }
    const element = data.selectedElement?.[0];
    if (!element) {
      throw new Error('PinnedLabelController: no element selected');
    }

    const {style} = element;
    this._element = element;
    this._previousStyles = {
      position: style.position,
      left: style.left,
      top: style.top,
      transform: style.transform,
      visibility: style.visibility,
    };
    style.position = 'absolute';
    style.left = '0px';
    style.top = '0px';
    style.visibility = 'hidden';

    this._services = services;
    this._eventbus = eventbus;
    this._lastTarget = null;
    this._lastVersion = Number.NaN;
    this._visible = false;
    this._x = Number.NaN;
    this._y = Number.NaN;
    this._notProjectionWarned = false;
    this._outsideWarned = false;
    this._unknownAnchorReported = false;
    this._projectErrorReported = false;
    this.addFrameListener(services, this._place, {phase: 'overlay'});

    const {selectedElement, translationKey} = data;
    if (translationKey !== undefined) {
      const label = new LabelController();
      this._label = label;
      label.init({selectedElement, translationKey});
      label.attach(eventbus);
    }
  }

  /**
   * Removes the listeners, detaches the translated text and restores the
   * label's inline styles. Idempotent, and safe after a partial attach:
   * every step runs, and the first error is rethrown.
   *
   * @param eventbus - The engine's eventbus
   * @throws The first error a step threw
   */
  detach(eventbus: IEventbus): void {
    const errors: unknown[] = [];

    try {
      super.detach(eventbus);
    } catch (error) {
      errors.push(error);
    }

    const label = this._label;
    this._label = null;
    if (label) {
      try {
        label.detach(eventbus);
      } catch (error) {
        errors.push(error);
      }
    }

    this._services = null;
    this._eventbus = null;
    this._lastTarget = null;

    const element = this._element;
    const previousStyles = this._previousStyles;
    this._element = null;
    this._previousStyles = null;
    if (element && previousStyles) {
      for (const name of MANAGED_STYLES) {
        element.style[name] = previousStyles[name];
      }
    }

    if (errors.length > 0) {
      throw errors[0];
    }
  }

  /**
   * Places the label in the `overlay` phase of a frame: looks the target up,
   * projects the anchor when the target or its `projectionVersion` changed,
   * and writes `transform` and `visibility` only when they changed.
   */
  private _place(): void {
    const element = this._element;
    const services = this._services;
    const data = this.operationData;
    if (!element || !services || !data) {
      return;
    }

    const target = services.getParameterRegistry().find(data.target);
    if (!isProjectionTarget(target)) {
      this._lastTarget = null;
      if (target !== undefined && !this._notProjectionWarned) {
        this._notProjectionWarned = true;
        console.warn(
          `PinnedLabelController: target '${data.target}' cannot project anchors; name the target of a CanvasController.`
        );
      }
      this._setVisible(element, false);
      return;
    }

    const version = target.projectionVersion;
    if (target === this._lastTarget && version === this._lastVersion) {
      return;
    }
    if (target !== this._lastTarget) {
      this._checkContainment(target, element, data.target);
    }
    this._lastTarget = target;
    this._lastVersion = version;

    const point = this._point;
    let projected: boolean;
    try {
      projected = target.project(data.anchor, point);
    } catch (error) {
      this._setVisible(element, false);
      this._reportProjectError(data, error);
      return;
    }
    if (!projected) {
      this._setVisible(element, false);
      this._reportUnknownAnchor(data);
      return;
    }
    if (!point.visible) {
      this._setVisible(element, false);
      return;
    }

    const ratio = element.ownerDocument.defaultView?.devicePixelRatio || 1;
    const x = Math.round(point.x * ratio) / ratio;
    const y = Math.round(point.y * ratio) / ratio;
    if (x !== this._x || y !== this._y) {
      this._x = x;
      this._y = y;
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
    this._setVisible(element, true);
  }

  /** Writes `visibility` when it differs from the value last written. */
  private _setVisible(element: HTMLElement, visible: boolean): void {
    if (visible !== this._visible) {
      this._visible = visible;
      element.style.visibility = visible ? 'visible' : 'hidden';
    }
  }

  /**
   * Warns once per attachment when the label is not inside the target's
   * element. A DOM walk, not a layout read.
   */
  private _checkContainment(
    target: IProjectionTarget,
    element: HTMLElement,
    name: string
  ): void {
    if (this._outsideWarned || target.element.contains(element)) {
      return;
    }
    this._outsideWarned = true;
    console.warn(
      `PinnedLabelController: the label is not inside the CanvasController element of target '${name}'; its position will be offset.`
    );
  }

  /** Reports once per attachment that the renderer cannot project the anchor. */
  private _reportUnknownAnchor(
    data: IPinnedLabelControllerOperationData
  ): void {
    if (this._unknownAnchorReported) {
      return;
    }
    this._unknownAnchorReported = true;
    const message = `PinnedLabelController: target '${data.target}' cannot project anchor '${formatAnchor(data.anchor)}': its renderer has no project method or does not know this anchor.`;
    const eventbus = this._eventbus;
    if (eventbus?.reportError) {
      eventbus.reportError(new Error(message), {
        source: 'PinnedLabelController',
      });
    } else {
      console.warn(message);
    }
  }

  /** Reports once per attachment that the target's `project` threw. */
  private _reportProjectError(
    data: IPinnedLabelControllerOperationData,
    error: unknown
  ): void {
    if (this._projectErrorReported) {
      return;
    }
    this._projectErrorReported = true;
    const wrapped = new Error(
      `PinnedLabelController: target '${data.target}' threw while projecting anchor '${formatAnchor(data.anchor)}'`,
      {cause: error}
    );
    const eventbus = this._eventbus;
    if (eventbus?.reportError) {
      eventbus.reportError(wrapped, {source: 'PinnedLabelController'});
    } else {
      console.error(wrapped);
    }
  }
}
