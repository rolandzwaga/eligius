import {detachControllersWithin} from '@operation/helper/detach-controllers-within.ts';
import {removeProperties} from '@operation/helper/remove-operation-properties.ts';
import type {TOperation} from '@operation/types.ts';

export interface ISetElementTextOperationData {
  /**
   * @dependency
   * @element=:not(area, base, br, col, embed, hr, img, input, link, meta, source, track, wbr)
   * @otherwise=nothing
   */
  selectedElement: JQuery;
  /**
   * The text. A number or boolean is written as text.
   *
   * @type=ParameterType:string|ParameterType:number|ParameterType:boolean
   * @unit=none
   * @required
   * @erased
   */
  text: string | number | boolean;
}

/**
 * Replaces the content of the selected element by a text. HTML in it is shown
 * as it is written and never parsed, so this is the operation for a text that
 * comes from outside: a form field, a server, a message of another
 * presentation. `setElementContent` is for HTML from the configuration.
 *
 * Controllers attached to elements inside the replaced content are detached
 * first. Controllers on the selected element itself stay attached.
 *
 * @throws Error when no element is selected or there is no `text`. Nothing is
 * changed.
 * @throws AggregateError When one or more controller `detach()` calls throw.
 * The content is replaced anyway.
 *
 * @example
 * ```json
 * [
 *   {"systemName": "selectElement", "operationData": {"selector": "#answer"}},
 *   {"systemName": "setElementText", "operationData": {"text": "1 < 2"}}
 * ]
 * ```
 *
 * @category DOM
 */
export const setElementText: TOperation<
  ISetElementTextOperationData,
  Omit<ISetElementTextOperationData, 'text'>
> = function (operationData: ISetElementTextOperationData) {
  const {selectedElement, text} = operationData;

  if (!selectedElement || selectedElement.length === 0) {
    throw new Error('setElementText: selectedElement is required');
  }
  if (text === undefined || text === null) {
    throw new Error('setElementText: text is required');
  }

  const detachErrors = detachControllersWithin(
    selectedElement.children(),
    this.eventbus
  );
  selectedElement.text(String(text));

  const result = removeProperties(operationData, 'text');

  if (detachErrors.length) {
    throw new AggregateError(
      detachErrors,
      'setElementText: detaching controllers of the replaced content failed'
    );
  }

  return result;
};
