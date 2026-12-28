import {BaseController} from '@controllers/base-controller.ts';
import {restoreStyleProperty} from '@controllers/helper/restore-element.ts';
import type {IEventbus} from '@eventbus/types.ts';
import type {IEngineServices} from '@/engine-services.ts';
import type {TParameterValue} from '@/types.ts';

export interface ICssParameterControllerOperationData {
  /**
   * The element that gets the CSS variables
   *
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * The name `setParameter` and `animateParameter` use for this element;
   * unique per engine.
   *
   * @required
   */
  target: string;
}

/**
 * Lets the timeline write CSS variables on the selected element. It registers
 * the element as the parameter target `target`, so `animateParameter` with
 * that target and the parameter `hare`, from 0 to 232, sets the variable
 * `--hare` in every frame, and the stylesheet turns it into the picture:
 * `translate: calc(var(--hare) * 1px)`.
 *
 * Any parameter name is accepted, and is used as it is: `noseLength` becomes
 * `--noseLength`. Numbers are written without a unit, the numbers of an array
 * with spaces between them (`rgb(var(--sky))`).
 *
 * The element and everything inside it can use the variables. Detach
 * unregisters the target and gives every variable the inline value it had.
 *
 * @example
 * ```json
 * {
 *   "systemName": "addControllerToElement",
 *   "operationData": {"target": "race"}
 * }
 * ```
 * and in the start operations of a timeline action:
 * ```json
 * {
 *   "systemName": "animateParameter",
 *   "operationData": {"target": "race", "parameter": "hare", "from": 0, "to": 232}
 * }
 * ```
 */
export class CssParameterController extends BaseController<ICssParameterControllerOperationData> {
  /**
   * The configuration keys `addControllerToElement` deletes from the
   * operation data after a successful attach (see `TControllerClass`)
   */
  static readonly configurationKeys = [
    'target',
  ] as const satisfies readonly (keyof ICssParameterControllerOperationData)[];

  name: string = 'CssParameterController';
  /** Undoes each variable, by its name */
  private _undo = new Map<string, () => void>();

  /**
   * @throws Error when `target` is not a name
   */
  init(operationData: ICssParameterControllerOperationData) {
    const target: unknown = operationData.target;
    if (typeof target !== 'string' || target === '') {
      throw new Error(
        `${this.name}: target must be the name setParameter and animateParameter use for the element`
      );
    }
    this.operationData = {...operationData};
  }

  /**
   * Registers the parameter target. Does nothing without a selected element.
   *
   * @param eventbus - The engine's eventbus
   * @param services - The engine's services: the parameter registry
   * @throws Error when another target is registered under the same name
   */
  attach(eventbus: IEventbus, services: IEngineServices) {
    const {selectedElement, target} = this.operationData ?? {};
    const elements = selectedElement?.toArray() ?? [];
    if (!elements.length || target === undefined) {
      return;
    }

    this.beginAttach(eventbus);
    this.addParameterTarget(services, target, {
      setParameter: (name, value) => this._write(elements, name, value),
    });
  }

  /**
   * Unregisters the parameter target and restores the variables. Safe to call
   * more than once.
   *
   * @param eventbus - The engine's eventbus
   */
  detach(eventbus: IEventbus) {
    super.detach(eventbus);
    for (const restore of this._undo.values()) {
      restore();
    }
    this._undo.clear();
  }

  private _write(
    elements: readonly HTMLElement[],
    name: string,
    value: TParameterValue
  ) {
    const property = `--${name}`;
    if (!this._undo.has(property)) {
      const undo = elements.map(element =>
        restoreStyleProperty(element, property)
      );
      this._undo.set(property, () => undo.forEach(restore => restore()));
    }
    const text = Array.isArray(value) ? value.join(' ') : String(value);
    for (const element of elements) {
      element.style.setProperty(property, text);
    }
  }
}
