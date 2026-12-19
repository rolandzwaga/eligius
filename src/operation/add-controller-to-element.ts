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
 * The keys of the controller class's static `configurationKeys` that the
 * configuration set, so the operation may erase them after a successful
 * attach. A class without such an array has none.
 *
 * When the scope runs an operation list (an action), a key counts only when
 * the configured operation data of an operation at or before the current one
 * has it. A key that an earlier operation produced (`json` from
 * `loadJson`) is data flow, not configuration, and stays for the next
 * operation, so several controllers can share one loaded value. Outside an
 * operation list (`applyOperation`) the caller supplied all the data, so
 * every listed key counts.
 */
function getErasableKeys(
  controller: IController<any>,
  scope: IOperationScope
): string[] {
  const keys = (controller.constructor as {configurationKeys?: unknown})
    .configurationKeys;
  if (!Array.isArray(keys)) {
    return [];
  }
  const names = keys.filter((key): key is string => typeof key === 'string');
  const {operations, currentIndex} = scope;
  if (!Array.isArray(operations) || operations[currentIndex] === undefined) {
    return names;
  }
  return names.filter(key => {
    for (let i = 0; i <= currentIndex; i++) {
      const configured = operations[i]?.operationData;
      if (configured && Object.hasOwn(configured, key)) {
        return true;
      }
    }
    return false;
  });
}

function eraseKeys(keys: string[], operationData: TOperationData): void {
  for (const key of keys) {
    delete operationData[key];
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
 * After a successful attach (a synchronous return, or the promise returned by
 * `attach` resolving), the keys the controller's class lists in its static
 * `configurationKeys` are deleted from the operation data, before a value the
 * attach promise resolved with is merged in. A controller's configuration
 * therefore does not reach later operations in the same list, such as the
 * next controller. Every built-in controller declares the list; a host
 * controller class without it erases nothing. When `init` or `attach` fails,
 * nothing is erased.
 *
 * Only keys the configuration set are erased: a key is erased when the
 * configured operation data of this operation or of an earlier one in the
 * same list has it. A key that an earlier operation produced stays, so
 * `loadJson` followed by a `NavigationController` and a `RoutingController`
 * hands the loaded `json` to both. Run on its own (`applyOperation`), every
 * listed key is erased.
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

    const erasableKeys = getErasableKeys(controllerInstance, this);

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
            eraseKeys(erasableKeys, operationData);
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
      eraseKeys(erasableKeys, operationData);
      return operationData;
    }
  };
