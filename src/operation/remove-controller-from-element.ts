import type {IController} from '@controllers/types.ts';
import {
  releaseController,
  releaseControllerEverywhere,
} from '@operation/helper/attach-controller-to-element.ts';
import {getElementControllers} from '@operation/helper/get-element-data.ts';
import type {TOperation} from '@operation/types.ts';
import $ from 'jquery';

export interface IRemoveControllerFromElementOperationData {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * @type=ParameterType:controllerName
   * @required
   * @erased
   */
  controllerName: string;
}

/**
 * This operation removes the controller with the specified name from the given selected element.
 * A controller that was added to several elements at once is removed from all of them.
 *
 * @param operationData
 * @returns
 *
 * @category Controller
 */
export const removeControllerFromElement: TOperation<
  IRemoveControllerFromElementOperationData,
  Omit<IRemoveControllerFromElementOperationData, 'controllerName'>
> = function (operationData: IRemoveControllerFromElementOperationData) {
  const {selectedElement, controllerName} = operationData;

  delete (operationData as any).controllerName;

  const found = new Set<IController<any>>();
  selectedElement.each((_index, element) => {
    const controller = getElementControllers($(element))?.find(
      ctrl => ctrl.name === controllerName
    );
    if (controller) {
      releaseController(element, controller);
      found.add(controller);
    }
  });

  if (found.size > 0) {
    for (const controller of found) {
      // It cannot be detached from one of its elements only
      releaseControllerEverywhere(controller);
      controller.detach(this.eventbus);
    }
  } else {
    console.warn(
      `controller for name '${controllerName}' was not found on the given element`
    );
  }

  return operationData;
};
