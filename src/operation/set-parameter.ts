import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import type {TOperation} from '@operation/types.ts';
import type {TParameterValue} from '@/types.ts';

export interface ISetParameterOperationData {
  /**
   * The name the parameter target was registered under (by a controller
   * through `addParameterTarget`, or by the host with
   * `services.getParameterRegistry().register`).
   *
   * @required
   * @erased
   */
  target: string;
  /**
   * The name of the parameter to set on the target.
   *
   * @required
   * @erased
   */
  parameter: string;
  /**
   * The value to write: a number, an array of numbers, a string or a boolean.
   *
   * @required
   * @erased
   * @unit=none
   */
  value: TParameterValue;
}

/**
 * Sets a parameter of a parameter target once, through the engine's parameter
 * registry (`this.services.getParameterRegistry().set`).
 *
 * A parameter target is any object with `setParameter(name, value)`: a WebGL
 * scene, a 2D sketch, an SVG morph or a controller, registered under a name
 * by a controller (`BaseController.addParameterTarget`) or by the host. The
 * value is written immediately, also while the timeline is paused. To ramp a
 * number over a timeline action, use `animateParameter`.
 *
 * Booleans and strings are passed to the target unchanged; arrays are passed
 * as configured.
 *
 * @param operationData
 * @returns The operation data without `target`, `parameter` and `value`
 * @throws Error prefixed with `setParameter:` when no target is registered
 * under `target` (with a "did you mean" hint), when the target lists its
 * `parameterNames` and `parameter` is not one of them, when the target's
 * `setParameter` throws (that error becomes the `cause`), or when the
 * services have no parameter registry.
 *
 * @example
 * ```json
 * {
 *   "systemName": "setParameter",
 *   "operationData": {"target": "scene", "parameter": "speed", "value": 2}
 * }
 * ```
 *
 * @category Animation
 */
export const setParameter: TOperation<
  ISetParameterOperationData,
  Omit<ISetParameterOperationData, 'target' | 'parameter' | 'value'>
> = function (operationData: ISetParameterOperationData) {
  const {target, parameter, value} = operationData;

  const result = removeProperties(
    operationData,
    'target',
    'parameter',
    'value'
  );

  try {
    this.services.getParameterRegistry().set(target, parameter, value);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`setParameter: ${reason}`, {cause: error});
  }

  return result;
};
