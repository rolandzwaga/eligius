import type {IController} from '@controllers/types.ts';
import {
  controllersDataName,
  getElementControllers,
} from '@operation/helper/get-element-data.ts';
import $ from 'jquery';

/** The elements that each controller is attached to, when it was attached to a selection */
const owners = new WeakMap<IController<any>, Set<HTMLElement>>();

/** Adds the controller to the list of every selected element. Each element has a list of its own. */
export function attachControllerToElement(
  element: JQuery,
  controller: IController<any>
): void {
  const elements = owners.get(controller) ?? new Set<HTMLElement>();
  owners.set(controller, elements);
  element.each((_index, node) => {
    const $node = $(node);
    const controllers = getElementControllers($node);
    if (controllers) {
      controllers.push(controller);
    } else {
      $node.data(controllersDataName, [controller]);
    }
    elements.add(node);
  });
}

/**
 * Takes the controller from one element.
 *
 * @returns Whether that was the last element it was attached to
 */
export function releaseController(
  element: HTMLElement,
  controller: IController<any>
): boolean {
  const controllers = getElementControllers($(element));
  const index = controllers?.indexOf(controller) ?? -1;
  if (index > -1) {
    controllers?.splice(index, 1);
  }
  const elements = owners.get(controller);
  elements?.delete(element);
  return !elements?.size;
}

/** Takes the controller from every element it was attached to. */
export function releaseControllerEverywhere(
  controller: IController<any>
): void {
  for (const element of [...(owners.get(controller) ?? [])]) {
    releaseController(element, controller);
  }
}
