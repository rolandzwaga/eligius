import {internalResolve} from '@operation/helper/internal-resolve.ts';
import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import type {TOperation} from '@operation/types.ts';

export interface IAnimateOperationData {
  /**
   * @type=ParameterType:string
   * @erased
   */
  animationEasing?: string;
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * @required
   * @erased
   */
  animationProperties: Record<string, unknown>;
  /**
   * @type=ParameterType:number
   * @required
   * @erased
   * @unit=milliseconds
   * @atLeast=0
   * @otherwise=another value
   */
  animationDuration: JQuery.Duration;
}

/**
 * This operation animates the specified selected element with the given [jQuery animation](https://api.jquery.com/animate/) properties, duration and easing.
 * It resolves after the animation completes, or immediately when the selected element set is empty.
 *
 * For a visitor who asked for reduced motion (`services.prefersReducedMotion()`)
 * the elements get their end state at once.
 *
 * @param operationData
 * @returns
 *
 * @category Animation
 */
export const animate: TOperation<
  IAnimateOperationData,
  Omit<
    IAnimateOperationData,
    'animationEasing' | 'animationProperties' | 'animationDuration'
  >
> = function (operationData: IAnimateOperationData) {
  const {selectedElement, animationEasing, animationProperties} = operationData;
  const animationDuration = this.services.prefersReducedMotion()
    ? 0
    : operationData.animationDuration;

  removeProperties(
    operationData,
    'animationEasing',
    'animationProperties',
    'animationDuration'
  );

  const promise = new Promise<IAnimateOperationData>((resolve, reject) => {
    // jQuery never calls the complete callback for an empty set
    if (selectedElement.length === 0) {
      internalResolve(resolve, {}, operationData);
      return;
    }
    try {
      if (animationEasing) {
        selectedElement.animate(
          animationProperties,
          animationDuration,
          animationEasing,
          () => {
            internalResolve(resolve, {}, operationData);
          }
        );
      } else {
        selectedElement.animate(animationProperties, animationDuration, () => {
          internalResolve(resolve, {}, operationData);
        });
      }
    } catch (e) {
      reject(e);
    }
  });
  return promise;
};
