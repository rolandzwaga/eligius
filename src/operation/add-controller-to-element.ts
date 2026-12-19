import type {IController} from '@controllers/types.ts';
import {attachControllerToElement} from '@operation/helper/attach-controller-to-element.ts';
import {getElementControllers} from '@operation/helper/get-element-data.ts';
import {internalResolve} from '@operation/helper/internal-resolve.ts';
import type {
  IOperationScope,
  TOperation,
  TOperationData,
} from '@operation/types.ts';

export type IAddControllerToElementOperationData<
  T extends TOperationData = TOperationData,
> = {
  /**
   * @dependency
   */
  selectedElement: JQuery;
  /**
   * @dependency
   */
  controllerInstance: IController<T>;
} & T;

function unregisterController(
  element: JQuery,
  controller: IController<any>
): void {
  const controllers = getElementControllers(element);
  const index = controllers?.indexOf(controller) ?? -1;
  if (index > -1) {
    controllers?.splice(index, 1);
  }
}

/**
 * Detaches a controller whose `attach` failed, so listeners, frame
 * subscriptions, parameter targets and DOM it set up before failing are
 * released. A `detach` that throws as well is logged, so the caller still
 * sees the original attach error.
 */
function detachFailedController(
  controller: IController<any>,
  eventbus: IOperationScope['eventbus']
): void {
  try {
    controller.detach(eventbus);
  } catch (detachError) {
    console.error(
      `addControllerToElement: detaching ${controller.name} after its attach failed threw as well`,
      detachError
    );
  }
}

/**
 * This operation adds the specified controller instance to the given selected element.
 *
 * The controller is registered on the element only once `init` and a synchronous `attach`
 * have succeeded. When `attach` returns a promise, the controller is registered before
 * that promise settles (so detaching the element can still reach it) and is removed from
 * the element again when the promise rejects.
 *
 * When `attach` throws or its promise rejects, the controller is detached before the
 * error is passed on, so whatever it registered before failing is released. This holds
 * for every controller, built in or host provided; `detach` must therefore be safe to
 * call after a partial `attach`.
 *
 * @throws When the controller's `init` or `attach` throws, or the promise returned by `attach` rejects.
 *
 * @category Controller
 */
export const addControllerToElement: TOperation<IAddControllerToElementOperationData> =
  function <T extends TOperationData = TOperationData>(
    this: IOperationScope,
    operationData: IAddControllerToElementOperationData<T>
  ) {
    const {selectedElement, controllerInstance} = operationData;

    controllerInstance.init(operationData);

    const {eventbus} = this;
    let promise: ReturnType<typeof controllerInstance.attach>;
    try {
      promise = controllerInstance.attach(eventbus, this.services);
    } catch (error) {
      detachFailedController(controllerInstance, eventbus);
      throw error;
    }

    attachControllerToElement(selectedElement, controllerInstance);

    if (promise) {
      return new Promise((resolve, reject) => {
        promise.then(
          (newOperationData: TOperationData) => {
            internalResolve(resolve, operationData, newOperationData);
          },
          (error: unknown) => {
            unregisterController(selectedElement, controllerInstance);
            detachFailedController(controllerInstance, eventbus);
            reject(error);
          }
        );
      });
    } else {
      return operationData;
    }
  };
